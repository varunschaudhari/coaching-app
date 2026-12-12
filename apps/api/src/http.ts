import type { Permission } from '@coaching/types';
import type { FastifyRequest } from 'fastify';
import type { UserRecord } from './repositories/types';
import { AppError } from './errors';

/** The signed-in user; route guards make sure there is one. */
export function actor(request: FastifyRequest): UserRecord {
  if (!request.auth) throw new AppError(401, 'unauthorized', 'Please sign in.');
  return request.auth.user;
}

export function can(request: FastifyRequest, permission: Permission): boolean {
  return !!request.auth?.permissions.includes(permission);
}

/** Actor and IP for audit entries. */
export function who(request: FastifyRequest) {
  return { actorId: request.auth?.user.id ?? null, ip: request.ip };
}

export function notFound(what: string): never {
  throw new AppError(404, 'not_found', `${what} not found.`);
}

export function conflict(message: string): never {
  throw new AppError(409, 'conflict', message);
}

export function badRequest(message: string, details?: unknown): never {
  throw new AppError(400, 'validation_error', message, details);
}

export function forbidden(message = 'You do not have access to this.'): never {
  throw new AppError(403, 'forbidden', message);
}

/** MySQL duplicate-key errors, for turning them into 409s. */
export function isDuplicateKey(error: unknown): boolean {
  let e: unknown = error;
  for (let i = 0; i < 3 && e; i++) {
    if (
      typeof e === 'object' &&
      e &&
      'code' in e &&
      (e as { code: unknown }).code === 'ER_DUP_ENTRY'
    )
      return true;
    e = typeof e === 'object' && e && 'cause' in e ? (e as { cause: unknown }).cause : undefined;
  }
  return false;
}
