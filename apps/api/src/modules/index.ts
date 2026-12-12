import type { FastifyInstance } from 'fastify';
import type { Services } from '../core/services';
import { registerSystemRoutes } from './system/routes';

/**
 * Each feature module adds its routes here and its background jobs in registerJobs,
 * which both the API server and the cron script call.
 */
export function registerModuleRoutes(app: FastifyInstance, s: Services) {
  registerSystemRoutes(app, s);
}

export function registerModuleJobs(s: Services) {
  // Housekeeping: keep the jobs table small.
  s.jobs.schedule('jobs.prune', () => s.jobs.prune());
}
