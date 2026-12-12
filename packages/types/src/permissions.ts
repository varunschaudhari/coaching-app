import type { Role } from './roles';

/**
 * Permission keys, grouped by module. Add keys as modules land; then grant
 * them to roles in DEFAULT_ROLE_PERMISSIONS and re-run the seed.
 */
export const PERMISSIONS = [
  // People and accounts
  'users.read', // list users and look up accounts
  'users.manage', // create student and parent accounts, deactivate them
  'staff.manage', // create owner, front desk and teacher accounts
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

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  front_desk: [
    'users.read',
    'users.manage',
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
