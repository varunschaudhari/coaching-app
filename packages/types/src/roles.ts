/**
 * The roles. The super admin sits above the owner: it adds every account and
 * sees every centre. Access is role-based; what each role may do
 * lives in the role_permissions table (seeded from DEFAULT_ROLE_PERMISSIONS),
 * so new roles such as "counsellor" or "accountant" need no code changes
 * beyond adding the role name here.
 */
export const ROLES = [
  'super_admin',
  'owner',
  'front_desk',
  'teacher',
  'student',
  'parent',
] as const;
export type Role = (typeof ROLES)[number];

/** Staff use the web admin; students and parents use the mobile apps. */
export const STAFF_ROLES = [
  'super_admin',
  'owner',
  'front_desk',
  'teacher',
] as const satisfies readonly Role[];
export type StaffRole = (typeof STAFF_ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'Super admin',
  owner: 'Owner',
  front_desk: 'Front desk',
  teacher: 'Teacher',
  student: 'Student',
  parent: 'Parent',
};

export function isStaffRole(role: Role): role is StaffRole {
  return (STAFF_ROLES as readonly Role[]).includes(role);
}

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

/** Accounts that see every centre, whatever user_centres says. */
export const ALL_CENTRE_ROLES = ['super_admin', 'owner'] as const satisfies readonly Role[];

export function seesAllCentres(role: Role): boolean {
  return (ALL_CENTRE_ROLES as readonly Role[]).includes(role);
}

/** Only a super admin may add, edit or reset another super admin. */
export function canManageRole(actor: Role, target: Role): boolean {
  if (target === 'super_admin') return actor === 'super_admin';
  return true;
}
