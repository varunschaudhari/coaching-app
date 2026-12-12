import type { Role } from './roles';

/**
 * Permission keys, grouped by module. Add keys as modules land; then grant
 * them to roles in DEFAULT_ROLE_PERMISSIONS and re-run the seed.
 */
export const PERMISSIONS = [
  // People and accounts
  'users.read', // list users and look up accounts
  'users.manage', // add, edit, deactivate accounts and reset passwords; admit students
  'staff.manage', // add and edit staff accounts (owner, front desk, teacher)
  // Modules that come next in the MVP (not used by any route yet)
  'enquiries.manage',
  'admissions.manage',
  'batches.manage',
  'timetable.read',
  'attendance.mark',
  'fees.collect',
  'fees.manage', // fee structures, discounts above the front-desk limit
  'refunds.approve',
  'tests.manage',
  'homework.manage',
  'materials.manage', // study material and recorded lectures
  'doubts.answer', // answer students' doubts
  'notices.send',
  'reports.view',
  'audit.read',
  'settings.manage',
  'payroll.manage', // teacher pay rules, advances and monthly payslips
  'ptm.manage', // set up parent-teacher meeting days and manage their slots
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Only the super admin adds accounts, so these stay off every other role by default. */
export const ACCOUNT_PERMISSIONS = [
  'users.manage',
  'staff.manage',
] as const satisfies readonly Permission[];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: PERMISSIONS,
  owner: PERMISSIONS.filter((p) => !(ACCOUNT_PERMISSIONS as readonly Permission[]).includes(p)),
  front_desk: [
    'users.read',
    'enquiries.manage',
    'admissions.manage',
    'batches.manage',
    'timetable.read',
    'attendance.mark',
    'fees.collect',
    'notices.send',
    'ptm.manage',
  ],
  teacher: [
    'timetable.read',
    'attendance.mark',
    'tests.manage',
    'homework.manage',
    'materials.manage',
    'doubts.answer',
  ],
  student: ['timetable.read'],
  parent: ['timetable.read'],
};

export function isPermission(value: unknown): value is Permission {
  return typeof value === 'string' && (PERMISSIONS as readonly string[]).includes(value);
}
