import {
  canManageRole,
  createUserBodySchema,
  formatIndianMobile,
  idParamSchema,
  isStaffRole,
  ROLE_LABELS,
  updateUserBodySchema,
  type Role,
} from '@coaching/types';
import { eq, inArray } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { hashSessionToken } from '../auth/crypto';
import { requirePermission } from '../auth/guard';
import { toPublicUser } from '../auth/service';
import type { Services } from '../core/services';
import { centres, userCentres } from '../db/schema';
import { AppError, parseOrThrow } from '../errors';
import { PhoneTakenError, type Repositories, type UserRecord } from '../repositories/types';
import { issueOneTimePassword } from './accounts';

const forbidden = (message: string): never => {
  throw new AppError(403, 'forbidden', message);
};
const badRequest = (message: string, path?: string): never => {
  throw new AppError(400, 'validation_error', message, path ? [{ path, message }] : undefined);
};
const phoneTaken = () =>
  new AppError(409, 'conflict', 'This mobile number already has an account.', [
    { path: 'phone', message: 'Already used by another account' },
  ]);

/**
 * Accounts. Only the super admin adds them by default (users.manage and staff.manage); nobody
 * signs up on their own. Staff are added here, students and parents through the admission form.
 */
export function registerUserRoutes(
  app: FastifyInstance,
  repos: Repositories,
  services: Services | null,
) {
  const me = (request: FastifyRequest) => request.auth!;

  /** Checks the actor may act on an account with this role. */
  function checkCanManage(request: FastifyRequest, role: Role) {
    const actor = me(request);
    if (isStaffRole(role) && !actor.permissions.includes('staff.manage')) {
      forbidden('Only the super admin can manage staff accounts.');
    }
    if (!canManageRole(actor.user.role, role)) {
      forbidden('Only a super admin can manage another super admin.');
    }
  }

  async function loadUser(id: number): Promise<UserRecord> {
    const user = await repos.users.findById(id);
    if (!user) throw new AppError(404, 'not_found', 'Account not found.');
    return user;
  }

  async function activeSuperAdmins(): Promise<number> {
    return (await repos.users.list()).filter((u) => u.role === 'super_admin' && u.isActive).length;
  }

  const audit = (request: FastifyRequest, action: string, user: { id: number }, summary: string) =>
    services?.audit.log({
      actorId: me(request).user.id,
      ip: request.ip,
      action,
      entity: 'user',
      entityId: user.id,
      summary,
    });

  app.get('/users', { preHandler: requirePermission('users.read') }, async () => {
    const list = await repos.users.list();
    return { users: list.map(toPublicUser) };
  });

  app.get('/users/:id', { preHandler: requirePermission('users.read') }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return toPublicUser(await loadUser(id));
  });

  app.post('/users', { preHandler: requirePermission('users.manage') }, async (request, reply) => {
    const body = parseOrThrow(createUserBodySchema, request.body);
    if (!isStaffRole(body.role)) {
      badRequest(
        'Add students and their parents with the admission form, so the two are linked.',
        'role',
      );
    }
    checkCanManage(request, body.role);
    const centreIds = [...new Set(body.centreIds ?? [])];
    if (centreIds.length && body.role !== 'front_desk' && body.role !== 'teacher') {
      badRequest('Only front desk and teacher accounts can be tied to centres.', 'centreIds');
    }
    if (centreIds.length && services) {
      const found = await services.db
        .select({ id: centres.id })
        .from(centres)
        .where(inArray(centres.id, centreIds));
      if (found.length !== centreIds.length) badRequest('One of those centres does not exist.');
    }

    const { oneTimePassword, passwordHash } = await issueOneTimePassword();
    let user: UserRecord;
    try {
      user = await repos.users.create({
        name: body.name,
        phone: body.phone,
        role: body.role,
        passwordHash,
        mustChangePassword: true,
      });
    } catch (error) {
      if (error instanceof PhoneTakenError) throw phoneTaken();
      throw error;
    }
    if (centreIds.length && services) {
      await services.db
        .insert(userCentres)
        .values(centreIds.map((centreId) => ({ userId: user.id, centreId })));
    }
    request.log.info({ userId: user.id, role: user.role, by: me(request).user.id }, 'User created');
    await audit(request, 'staff.create', user, `Added ${user.name} as ${ROLE_LABELS[user.role]}`);
    return reply.status(201).send({ user: toPublicUser(user), oneTimePassword });
  });

  app.patch('/users/:id', { preHandler: requirePermission('users.manage') }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(updateUserBodySchema, request.body);
    const user = await loadUser(id);
    const self = me(request).user.id === user.id;
    checkCanManage(request, user.role);

    if (body.role && body.role !== user.role) {
      if (self) forbidden('You cannot change your own role.');
      if (!isStaffRole(user.role) || !isStaffRole(body.role)) {
        badRequest(
          'Only staff roles can be switched. Students and parents keep their role.',
          'role',
        );
      }
      checkCanManage(request, body.role);
      if (user.role === 'super_admin' && user.isActive && (await activeSuperAdmins()) <= 1) {
        badRequest('Keep at least one active super admin.', 'role');
      }
    }
    if (body.isActive === false && user.isActive) {
      if (self) forbidden('You cannot deactivate your own account.');
      if (user.role === 'super_admin' && (await activeSuperAdmins()) <= 1) {
        badRequest('Keep at least one active super admin.', 'isActive');
      }
    }

    try {
      await repos.users.update(id, {
        name: body.name,
        phone: body.phone,
        role: body.role,
        isActive: body.isActive,
      });
    } catch (error) {
      if (error instanceof PhoneTakenError) throw phoneTaken();
      throw error;
    }
    // A role switch away from front desk or teacher drops their centre ties; a deactivated
    // account is signed out everywhere at once.
    if (body.role && body.role !== user.role && services) {
      if (body.role !== 'front_desk' && body.role !== 'teacher') {
        await services.db.delete(userCentres).where(eq(userCentres.userId, id));
      }
    }
    if (body.isActive === false) await repos.sessions.deleteForUser(id);

    const fresh = await loadUser(id);
    const changes: string[] = [];
    if (body.name && body.name !== user.name) changes.push(`name to ${fresh.name}`);
    if (body.phone && body.phone !== user.phone)
      changes.push(`mobile to ${formatIndianMobile(fresh.phone)}`);
    if (body.role && body.role !== user.role) changes.push(`role to ${ROLE_LABELS[fresh.role]}`);
    if (body.isActive !== undefined && body.isActive !== user.isActive) {
      changes.push(body.isActive ? 'reactivated' : 'deactivated');
    }
    if (changes.length) {
      await audit(request, 'user.update', fresh, `${fresh.name}: ${changes.join(', ')}`);
    }
    return toPublicUser(fresh);
  });

  app.post(
    '/users/:id/reset-password',
    { preHandler: requirePermission('users.manage') },
    async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params);
      const user = await loadUser(id);
      if (me(request).user.id === user.id) {
        badRequest('Change your own password from your profile instead.');
      }
      checkCanManage(request, user.role);
      if (!user.isActive) badRequest('Reactivate the account before you reset its password.');

      const { oneTimePassword, passwordHash } = await issueOneTimePassword();
      await repos.users.update(id, { passwordHash, mustChangePassword: true });
      await repos.sessions.deleteForUser(id);
      await repos.loginAttempts.clearFailures('app', user.phone);
      await audit(request, 'user.password_reset', user, `Reset the password of ${user.name}`);
      const fresh = await loadUser(id);
      return { user: toPublicUser(fresh), oneTimePassword };
    },
  );

  /** Signs an account out of every phone and browser, without changing its password. */
  app.post(
    '/users/:id/sign-out',
    { preHandler: requirePermission('users.manage') },
    async (request, reply) => {
      const { id } = parseOrThrow(idParamSchema, request.params);
      const user = await loadUser(id);
      checkCanManage(request, user.role);
      const keep = me(request).user.id === id ? hashSessionToken(me(request).token) : undefined;
      await repos.sessions.deleteForUser(id, keep);
      await audit(request, 'user.sign_out', user, `Signed ${user.name} out everywhere`);
      return reply.status(204).send();
    },
  );
}
