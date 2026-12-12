// Bundles the API and its scripts into self-contained CommonJS files, so the
// cPanel server only needs app.js, dist/ and drizzle/ (no node_modules).
import { build } from 'esbuild';
import { rm } from 'node:fs/promises';

await rm(new URL('../dist', import.meta.url), { recursive: true, force: true });

await build({
  entryPoints: {
    server: 'src/server.ts',
    migrate: 'src/scripts/migrate.ts',
    seed: 'src/scripts/seed.ts',
    'reset-password': 'src/scripts/reset-password.ts',
    'set-password': 'src/scripts/set-password.ts',
    cron: 'src/scripts/cron.ts',
  },
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
  legalComments: 'linked',
});
