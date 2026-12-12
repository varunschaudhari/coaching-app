import { normalizeIndianMobile } from '@coaching/types';
import { eq } from 'drizzle-orm';
import { hashPassword } from '../auth/crypto';
import { createDb } from '../db/client';
import { users } from '../db/schema';
import { seedRolePermissions } from '../db/seed-permissions';
import { loadDotEnv } from './env';

// Adds any missing default role permissions (never removes ones you added)
// and creates the first owner account from OWNER_NAME / OWNER_PHONE / OWNER_PASSWORD.
async function main() {
  loadDotEnv();
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not set');

  const { db, pool } = createDb(url);
  try {
    const count = await seedRolePermissions(db);
    console.log(`Role permissions checked (${count} defaults).`);

    const { OWNER_NAME, OWNER_PHONE, OWNER_PASSWORD } = process.env;
    if (!OWNER_PHONE) {
      console.log('OWNER_PHONE not set, skipping the owner account.');
      return;
    }
    const phone = normalizeIndianMobile(OWNER_PHONE);
    if (!phone) throw new Error('OWNER_PHONE is not a valid Indian mobile number');
    if (!OWNER_NAME || !OWNER_PASSWORD || OWNER_PASSWORD.length < 10) {
      throw new Error(
        'Set OWNER_NAME and OWNER_PASSWORD (at least 10 characters) to create the owner',
      );
    }
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.phone, phone));
    if (existing) {
      console.log(`A user with ${phone} already exists (id ${existing.id}); not changed.`);
      return;
    }
    await db.insert(users).values({
      name: OWNER_NAME,
      phone,
      role: 'owner',
      passwordHash: await hashPassword(OWNER_PASSWORD),
    });
    console.log(
      `Owner account created for ${phone}. Remove OWNER_PASSWORD from the environment now.`,
    );
  } finally {
    await pool.end();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
