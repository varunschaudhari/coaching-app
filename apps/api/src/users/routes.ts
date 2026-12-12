import { createUserBodySchema, isStaffRole } from '@coaching/types';
import type { FastifyInstance } from 'fastify';
import { requirePermission } from '../auth/guard';
import { hashPassword } from '../auth/crypto';
import { toPublicUser } from '../auth/service';
import { AppError, parseOrThrow } from '../errors';
import { PhoneTakenError, type Repositories } from '../repositories/types';
import type { Services } from '../core/services';

export function registerUserRoutes(
  app: FastifyInstance,
  repos: Repositories,
  services: Services | null,
) {
  app.get('/users', { preHandler: requirePermission('users.read') }, async () => {
    const users = await repos.users.list();
    return { users: users.map(toPublicUser) };
  });

  app.post('/users', { preHandler: requirePermission('users.manage') }, async (request, reply) => {
    const body = parseOrThrow(createUserBodySchema, request.body);
    const staff = isStaffRole(body.role);

    if (staff && !request.auth!.permissions.includes('staff.manage')) {
      throw new AppError(403, 'forbidden', 'Only the owner can add staff accounts.');
    }
    if (staff && !body.password) {
      throw new AppError(400, 'validation_error', 'Staff accounts need a password.', [
        { path: 'password', message: 'Required for staff accounts' },
      ]);
    }
    if (!staff && body.password) {
      throw new AppError(400, 'validation_error', 'Students and parents sign in with OTP only.', [
        { path: 'password', message: 'Leave empty for students and parents' },
      ]);
    }

    try {
      const user = await repos.users.create({
        name: body.name,
        phone: body.phone,
        role: body.role,
        passwordHash: body.password ? await hashPassword(body.password) : null,
      });
      request.log.info(
        { userId: user.id, role: user.role, by: request.auth!.user.id },
        'User created',
      );
      await services?.audit.log({
        actorId: request.auth!.user.id,
        ip: request.ip,
        action: staff ? 'staff.create' : 'user.create',
        entity: 'user',
        entityId: user.id,
        summary: `Added ${user.name} as ${user.role}`,
      });
      return reply.status(201).send(toPublicUser(user));
    } catch (error) {
      if (error instanceof PhoneTakenError) {
        throw new AppError(409, 'conflict', 'This phone number already has an account.');
      }
      throw error;
    }
  });
}
