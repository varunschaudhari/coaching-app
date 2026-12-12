import { buildApp } from './app';
import { loadConfig } from './config';
import { createDb } from './db/client';
import { createDrizzleRepositories } from './repositories/drizzle';
import { loadDotEnv } from './scripts/env';

async function main() {
  loadDotEnv();

  const config = loadConfig(process.env);
  const { db, pool } = createDb(config.databaseUrl);
  const app = await buildApp({ config, db, repos: createDrizzleRepositories(db) });

  const shutdown = async (signal: string) => {
    app.log.info(`${signal} received, shutting down`);
    await app.close();
    await pool.end();
    process.exit(0);
  };
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
  process.once('SIGINT', () => void shutdown('SIGINT'));

  // Under Passenger the port is ignored: Passenger takes over listen().
  await app.listen({ port: config.port, host: config.host });
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
