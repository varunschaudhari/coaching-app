import { newPasswordSchema, normalizeIndianMobile } from '@coaching/types';
import { containsPhone } from '../auth/service';
import { hashPassword } from '../auth/crypto';
import { createDb } from '../db/client';
import { createDrizzleRepositories } from '../repositories/drizzle';
import { loadDotEnv } from './env';

/**
 * Sets a password you choose for an account, from the server's terminal or cPanel's
 * Run JS script button:
 *   node dist/set-password.cjs 98XXXXXXXX <new password>
 * The password is never printed. It must follow the app's password rules. The person is not
 * asked to change it at sign-in (they chose it), their other sessions end and the wrong-try
 * lock is lifted. A deactivated account is reactivated.
 */
async function main() {
  loadDotEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');
  const [rawPhone, ...rest] = process.argv.slice(2);
  const password = rest.join(' ');
  const phone = rawPhone ? normalizeIndianMobile(rawPhone) : null;
  if (!phone || !password) {
    throw new Error('Usage: node dist/set-password.cjs <10-digit mobile number> <new password>');
  }
  const check = newPasswordSchema.safeParse(password);
  if (!check.success) {
    throw new Error(`Password not set: ${check.error.issues.map((i) => i.message).join('; ')}`);
  }
  if (containsPhone(password, phone)) {
    throw new Error('Password not set: do not use the mobile number in the password.');
  }

  const { db, pool } = createDb(url);
  const repos = createDrizzleRepositories(db);
  try {
    const user = await repos.users.findByPhone(phone);
    if (!user) throw new Error(`No account has the number ${phone}.`);
    await repos.users.update(user.id, {
      passwordHash: await hashPassword(password),
      mustChangePassword: false,
      passwordChangedAt: new Date(),
      isActive: true,
    });
    await repos.sessions.deleteForUser(user.id);
    await repos.loginAttempts.clearFailures('app', phone);
    console.log(`Password set for ${user.name} (${user.role}, ${phone}). Sign in with it now.`);
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
