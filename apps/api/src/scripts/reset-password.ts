import { normalizeIndianMobile } from '@coaching/types';
import { createDb } from '../db/client';
import { createDrizzleRepositories } from '../repositories/drizzle';
import { issueOneTimePassword } from '../users/accounts';
import { loadDotEnv } from './env';

/**
 * Gives any account a new one-time password, from the server's terminal. For when the only
 * super admin is locked out (in the app, a super admin resets everyone else's password).
 *   node dist/reset-password.cjs 98XXXXXXXX
 * The password is printed here once. Signing in with it asks for a new password; the account's
 * other sessions end and its wrong-try lock is lifted. A deactivated account is reactivated.
 */
async function main() {
  loadDotEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const raw = process.argv[2];
  const phone = raw ? normalizeIndianMobile(raw) : null;
  if (!phone) {
    throw new Error('Usage: node dist/reset-password.cjs <10-digit mobile number>');
  }

  const { db, pool } = createDb(url);
  const repos = createDrizzleRepositories(db);
  try {
    const user = await repos.users.findByPhone(phone);
    if (!user) throw new Error(`No account has the number ${phone}.`);
    const { oneTimePassword, passwordHash } = await issueOneTimePassword();
    await repos.users.update(user.id, { passwordHash, mustChangePassword: true, isActive: true });
    await repos.sessions.deleteForUser(user.id);
    await repos.loginAttempts.clearFailures('app', phone);
    console.log(
      `New one-time password for ${user.name} (${user.role}, ${phone}): ${oneTimePassword}\n` +
        'Sign in with it; the app then asks for a new password of your own.',
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
