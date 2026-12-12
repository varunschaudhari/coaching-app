import { sql } from 'drizzle-orm';
import type { Database } from '../db/client';

/**
 * Next number in a named, gap-free-under-normal-use counter (admission numbers, receipts).
 * Uses MySQL's LAST_INSERT_ID(expr) trick so it is atomic without a transaction.
 */
export async function nextSequence(db: Database, name: string): Promise<number> {
  const [result] = (await db.execute(
    sql`INSERT INTO sequences (name, value) VALUES (${name}, LAST_INSERT_ID(1))
        ON DUPLICATE KEY UPDATE value = LAST_INSERT_ID(value + 1)`,
  )) as unknown as [{ insertId: number }];
  return Number(result.insertId);
}
