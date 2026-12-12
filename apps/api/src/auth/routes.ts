import { changePasswordBodySchema, loginBodySchema } from '@coaching/types';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { AppConfig } from '../config';
import { parseOrThrow } from '../errors';
import { requireAuth, SESSION_COOKIE } from './guard';
import { toPublicUser, type AuthService } from './service';

export function registerAuthRoutes(app: FastifyInstance, auth: AuthService, config: AppConfig) {
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    secure: config.isProduction,
    sameSite: 'lax' as const,
    domain: config.cookieDomain,
  };

  const clearCookie = (reply: FastifyReply) => reply.clearCookie(SESSION_COOKIE, cookieOptions);

  app.post('/auth/login', async (request, reply) => {
    const body = parseOrThrow(loginBodySchema, request.body);
    const session = await auth.login(body, {
      userAgent: request.headers['user-agent'] ?? null,
      ip: request.ip ?? null,
    });
    reply.setCookie(SESSION_COOKIE, session.token, {
      ...cookieOptions,
      expires: session.expiresAt,
    });
    return { ...session, expiresAt: session.expiresAt.toISOString() };
  });

  app.get('/auth/me', { preHandler: requireAuth }, async (request) => {
    const { user, permissions } = request.auth!;
    return { user: toPublicUser(user), permissions };
  });

  app.post('/auth/password', { preHandler: requireAuth }, async (request) => {
    const body = parseOrThrow(changePasswordBodySchema, request.body);
    return auth.changePassword(request.auth!, body);
  });

  app.post('/auth/logout', async (request, reply) => {
    if (request.auth) await auth.logout(request.auth.token);
    clearCookie(reply);
    return reply.status(204).send();
  });
}
