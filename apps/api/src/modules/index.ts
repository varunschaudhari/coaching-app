import type { FastifyInstance } from 'fastify';
import { istDate, addDays } from '@coaching/types';
import type { Services } from '../core/services';
import { registerAcademicsRoutes } from './academics/routes';
import { AcademicsService, SESSION_HORIZON_DAYS } from './academics/service';
import { registerSystemRoutes } from './system/routes';

/** The feature modules' services, shared by routes and jobs and wired to each other here. */
export interface Modules {
  academics: AcademicsService;
}

const cache = new WeakMap<Services, Modules>();

export function modulesFor(s: Services): Modules {
  let m = cache.get(s);
  if (!m) {
    m = { academics: new AcademicsService(s) };
    cache.set(s, m);
  }
  return m;
}

/**
 * Each feature module adds its routes here and its background jobs in registerModuleJobs,
 * which both the API server and the cron script call.
 */
export function registerModuleRoutes(app: FastifyInstance, s: Services) {
  const m = modulesFor(s);
  registerSystemRoutes(app, s);
  registerAcademicsRoutes(app, s, m.academics);
}

export function registerModuleJobs(s: Services) {
  const m = modulesFor(s);
  // Housekeeping: keep the jobs table small.
  s.jobs.schedule('jobs.prune', () => s.jobs.prune());
  // Keep the next four weeks of classes in the table, for apps and attendance.
  s.jobs.schedule('academics.sessions', async () => {
    const today = istDate(s.now());
    await m.academics.ensureSessions(today, addDays(today, SESSION_HORIZON_DAYS));
  });
}
