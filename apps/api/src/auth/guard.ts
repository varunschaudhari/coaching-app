import type { Permission } from '@coaching/types';
import type { FastifyReply, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { AppError } from '../errors';
import type { AuthContext } from './service';

export const SESSION_COOKIE = 'sid';

declare module 'fastify' {
  interface FastifyRequest {
    auth: (AuthContext & { token: string }) | null;
  }
}

/** Bearer header (mobile apps) first, then the httpOnly cookie (web admin). */
export function readSessionToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const token = header.slice('Bearer '.length).trim();
    if (token) return token;
  }
  return request.cookies[SESSION_COOKIE] ?? null;
}

export const requireAuth: preHandlerAsyncHookHandler = async function (request: FastifyRequest) {
  if (!request.auth) throw new AppError(401, 'unauthorized', 'Please sign in.');
};

export function requirePermission(permission: Permission): preHandlerAsyncHookHandler {
  return async function (request: FastifyRequest, _reply: FastifyReply) {
    if (!request.auth) throw new AppError(401, 'unauthorized', 'Please sign in.');
    if (!request.auth.permissions.includes(permission)) {
      throw new AppError(403, 'forbidden', 'You do not have access to this.');
    }
  };
}
