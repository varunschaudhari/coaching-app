import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import cors from '@fastify/cors';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import { readSessionToken } from './auth/guard';
import { PermissionService } from './auth/permissions';
import { registerAuthRoutes } from './auth/routes';
import { AuthService } from './auth/service';
import type { AppConfig } from './config';
import { AppError } from './errors';
import type { Repositories } from './repositories/types';
import { createServices, type Services } from './core/services';
import type { Database } from './db/client';
import { registerModuleJobs, registerModuleRoutes } from './modules';
import { createProviders, type NotificationProviders } from './notify';
import { registerUserRoutes } from './users/routes';

/** What a person may still reach while they have to replace a one-time password. */
const PASSWORD_CHANGE_ROUTES = new Set([
  '/auth/me',
  '/auth/logout',
  '/auth/password',
  '/me/preferences',
  '/health',
]);
const openWhileChanging = (route: string) =>
  PASSWORD_CHANGE_ROUTES.has(route) || route.startsWith('/public/');

export interface AppDeps {
  config: AppConfig;
  repos: Repositories;
  /** Feature modules need the database; the auth-only tests leave it out. */
  db?: Database;
  /** Defaults to the providers named in the config (console stubs in development). */
  providers?: NotificationProviders;
  now?: () => Date;
  logger?: FastifyServerOptions['logger'];
}

declare module 'fastify' {
  interface FastifyInstance {
    services: Services | null;
  }
}

export async function buildApp(deps: AppDeps) {
  const { config, repos } = deps;
  const now = deps.now ?? (() => new Date());

  const app = Fastify({
    logger: deps.logger ?? { level: config.logLevel },
    // Passenger (and Cloudflare) sit in front of the app.
    trustProxy: true,
    bodyLimit: 1024 * 1024,
  });

  const providers = deps.providers ?? createProviders(config, app.log);
  const permissions = new PermissionService(repos.permissions, now);
  const auth = new AuthService({
    repos,
    permissions,
    login: config.login,
    sessionTtlMs: config.sessionTtlMs,
    now,
    log: app.log,
  });

  await app.register(cors, { origin: config.corsOrigins, credentials: true });
  await app.register(cookie);
  // Uploads (homework, submissions, notices); the files route sets the size limit.
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 5 } });

  app.decorateRequest('auth', null);
  app.addHook('preHandler', async (request) => {
    const token = readSessionToken(request);
    if (!token) return;
    const ctx = await auth.authenticate(token);
    if (!ctx) return;
    request.auth = { ...ctx, token };
    // Someone signed in with a one-time password must pick their own before doing anything else.
    const route = request.routeOptions.url ?? '';
    if (ctx.user.mustChangePassword && !openWhileChanging(route)) {
      throw new AppError(
        403,
        'password_change_required',
        'Please set a new password before you continue.',
      );
    }
  });

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      if (error.retryAfterSeconds) reply.header('retry-after', String(error.retryAfterSeconds));
      return reply.status(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details },
      });
    }
    const status = error.statusCode ?? 500;
    if (status < 500) {
      return reply.status(status).send({
        error: {
          code: status === 404 ? 'not_found' : 'validation_error',
          message: error.message,
        },
      });
    }
    request.log.error({ err: error }, 'Unhandled error');
    return reply.status(500).send({
      error: { code: 'internal_error', message: 'Something went wrong. Please try again.' },
    });
  });

  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: { code: 'not_found', message: 'Not found' } }),
  );

  app.get('/health', async () => ({ status: 'ok' }));
  registerAuthRoutes(app, auth, config);
  let services: Services | null = null;
  if (deps.db) {
    services = createServices({ db: deps.db, config, providers, now, log: app.log });
    registerModuleJobs(services);
  }
  registerUserRoutes(app, repos, services);
  if (services) registerModuleRoutes(app, services);

  app.decorate('services', services);
  return app;
}
