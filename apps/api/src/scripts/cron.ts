import { sql } from 'drizzle-orm';
import { loadConfig } from '../config';
import { createServices } from '../core/services';
import { createDb } from '../db/client';
import { registerModuleJobs } from '../modules';
import { createProviders } from '../notify';
import { loadDotEnv } from './env';

/**
 * Runs background work. On cPanel add a cron job every 2 minutes:
 *   cd ~/api && /path/to/nodevenv/bin/node dist/cron.cjs >> logs/cron.log 2>&1
 * Each run handles at most JOB_BATCH jobs so it finishes well inside the host's limits.
 */
const JOB_BATCH = Number(process.env.JOB_BATCH ?? 200);

const log = {
  info: (...args: unknown[]) => console.log(new Date().toISOString(), ...args),
  warn: (...args: unknown[]) => console.warn(new Date().toISOString(), ...args),
  error: (obj: unknown, msg: string) => console.error(new Date().toISOString(), msg, obj),
};

async function main() {
  loadDotEnv();
  const config = loadConfig(process.env);
  const { db, pool } = createDb(config.databaseUrl);
  try {
    // Two overlapping cron runs would send messages twice; the second one just exits.
    const [rows] = (await db.execute(
      sql`SELECT GET_LOCK('coaching_cron', 0) AS got`,
    )) as unknown as [Array<{ got: number }>];
    if (Number(rows[0]?.got) !== 1) {
      log.info('Another cron run is still working; skipping.');
      return;
    }
    const services = createServices({
      db,
      config,
      providers: createProviders(config, log),
      log,
    });
    registerModuleJobs(services);
    const schedules = await services.jobs.runSchedules();
    const result = await services.jobs.runDue(JOB_BATCH);
    log.info(
      `cron: ${schedules.ran} schedules (${schedules.failed.length} failed), jobs done ${result.done}, retried ${result.retried}, failed ${result.failed}`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
