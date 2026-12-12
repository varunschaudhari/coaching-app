import { DEFAULT_ROLE_PERMISSIONS, ROLES } from '@coaching/types';
import type { Database } from './client';
import { rolePermissions } from './schema';

/** Adds any missing default role permissions; never removes ones the owner added. */
export async function seedRolePermissions(db: Database): Promise<number> {
  const rows = ROLES.flatMap((role) =>
    DEFAULT_ROLE_PERMISSIONS[role].map((permission) => ({ role, permission })),
  );
  await db.insert(rolePermissions).ignore().values(rows);
  return rows.length;
}
