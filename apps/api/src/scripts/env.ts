import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/** Loads .env from the current directory if present (scripts run from apps/api or the cPanel app root). */
export function loadDotEnv() {
  const envFile = resolve(process.cwd(), '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}
