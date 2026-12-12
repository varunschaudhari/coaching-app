import { normalizeIndianMobile, type Role } from '@coaching/types';
import { createDb } from '../db/client';
import { seedRolePermissions } from '../db/seed-permissions';
import { createDrizzleRepositories } from '../repositories/drizzle';
import { issueOneTimePassword } from '../users/accounts';
import { loadDotEnv } from './env';

/**
 * Adds any missing default role permissions (never removes ones you added) and creates the
 * first accounts:
 *   SUPER_ADMIN_NAME / SUPER_ADMIN_PHONE  the super admin, who adds everyone else (required once)
 *   OWNER_NAME / OWNER_PHONE              optional owner account
 * Each new account gets a one-time password, printed here once. Sign in with it and the app
 * asks for a new password of your own. No password is ever read from the environment.
 */
async function main() {
  loadDotEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const { db, pool } = createDb(url);
  const repos = createDrizzleRepositories(db);
  try {
    const count = await seedRolePermissions(db);
    console.log(`Role permissions checked (${count} defaults).`);

    const accounts: Array<[Role, string, string | undefined, string | undefined]> = [
      ['super_admin', 'SUPER_ADMIN', process.env.SUPER_ADMIN_NAME, process.env.SUPER_ADMIN_PHONE],
      ['owner', 'OWNER', process.env.OWNER_NAME, process.env.OWNER_PHONE],
    ];
    for (const [role, prefix, name, rawPhone] of accounts) {
      if (!rawPhone) {
        console.log(`${prefix}_PHONE not set, skipping the ${role.replace('_', ' ')} account.`);
        continue;
      }
      const phone = normalizeIndianMobile(rawPhone);
      if (!phone) throw new Error(`${prefix}_PHONE is not a valid Indian mobile number`);
      if (!name?.trim()) throw new Error(`Set ${prefix}_NAME to create this account`);
      const existing = await repos.users.findByPhone(phone);
      if (existing) {
        console.log(
          `A user with ${phone} already exists (id ${existing.id}); not changed. ` +
            'Use dist/reset-password.cjs to give it a new one-time password.',
        );
        continue;
      }
      const { oneTimePassword, passwordHash } = await issueOneTimePassword();
      await repos.users.create({
        name: name.trim(),
        phone,
        role,
        passwordHash,
        mustChangePassword: true,
      });
      console.log(
        `${role === 'super_admin' ? 'Super admin' : 'Owner'} account created for ${phone}.\n` +
          `  One-time password: ${oneTimePassword}\n` +
          '  Sign in with it; the app then asks you to choose your own password.',
      );
    }
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
