// Collects the built files into deploy/ for upload to cPanel:
//   deploy/api          -> the Node.js app root (app.js, dist/, drizzle/)
//   deploy/public_html  -> the web admin (static files + .htaccess)
// Run `pnpm build` first.
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const out = join(root, 'deploy');

async function mustExist(path, hint) {
  try {
    await stat(path);
  } catch {
    throw new Error(`${path} is missing. ${hint}`);
  }
}

await mustExist(join(root, 'apps/api/dist/server.cjs'), 'Run `pnpm build` first.');
await mustExist(join(root, 'apps/web-admin/dist/index.html'), 'Run `pnpm build` first.');

await rm(out, { recursive: true, force: true });
await mkdir(join(out, 'api'), { recursive: true });

const api = join(root, 'apps/api');
await cp(join(api, 'app.js'), join(out, 'api/app.js'));
await cp(join(api, '.env.example'), join(out, 'api/.env.example'));
await cp(join(api, 'drizzle'), join(out, 'api/drizzle'), { recursive: true });
await mkdir(join(out, 'api/dist'));
for (const file of await readdir(join(api, 'dist'))) {
  if (file.endsWith('.map')) continue; // keep the upload small
  await cp(join(api, 'dist', file), join(out, 'api/dist', file));
}

await cp(join(root, 'apps/web-admin/dist'), join(out, 'public_html'), { recursive: true });

console.log(`Deploy bundle ready in ${out}`);
