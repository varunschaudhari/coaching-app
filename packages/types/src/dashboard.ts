import { z } from 'zod';
import { dateSchema, idSchema } from './common';

/** The home screen of the web admin. Each part is present only for roles that may see it. */
export interface DashboardSummary {
  today: string;
  people?: {
    activeStudents: number;
    admissionsThisMonth: number;
    admissionsLastMonth: number;
    openEnquiries: number;
    followUpsDue: number;
  };
  money?: {
    collectedToday: number;
    collectedThisMonth: number;
    collectedLastMonth: number;
    outstanding: number;
    overdue: number;
    overdueStudents: number;
    pendingRefunds: number;
    /** Net collections for the last six months, oldest first. */
    byMonth: Array<{ month: string; amount: number }>;
  };
  classes: {
    today: Array<{
      sessionId: number;
      startTime: string;
      endTime: string;
      batchName: string;
      subjectName: string;
      subjectColor: string | null;
      teacherName: string | null;
      roomName: string | null;
      status: string;
      marked: boolean;
    }>;
    /** Past classes still without attendance (last 7 days). */
    unmarked: number;
    /** Attendance across today's marked classes. */
    attendancePercent: number | null;
  };
  academics: {
    upcomingTests: Array<{ id: number; name: string; date: string; batches: string }>;
    /** Held tests that still need marks or publishing. */
    testsToFinish: number;
    homeworkToCheck: number;
    /** Doubts waiting for an answer from this teacher (all of them for the owner). */
    doubtsOpen: number;
    /** Students under the attendance threshold over the last 30 days. */
    lowAttendance: Array<{ studentId: number; name: string; batchName: string; percent: number }>;
  };
}

// ---------------- Excel reports ----------------

export const REPORT_KEYS = [
  'students',
  'collections',
  'dues',
  'attendance',
  'results',
  'homework',
  'enquiries',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export interface ReportInfo {
  key: ReportKey;
  title: string;
  description: string;
  /** Which filters the report takes. */
  filters: Array<'dates' | 'batch' | 'test'>;
}

export const REPORTS: ReportInfo[] = [
  {
    key: 'students',
    title: 'Students',
    description: 'Every active student with batches, parents, phone numbers and admission dates.',
    filters: ['batch'],
  },
  {
    key: 'collections',
    title: 'Fee collections',
    description: 'Each payment with receipt number, mode and GST split, for your accountant.',
    filters: ['dates'],
  },
  {
    key: 'dues',
    title: 'Fee dues',
    description: 'Unpaid instalments with how many days overdue and the parent to call.',
    filters: ['batch'],
  },
  {
    key: 'attendance',
    title: 'Attendance',
    description: 'Each student’s classes, absences and percentage in the period.',
    filters: ['dates', 'batch'],
  },
  {
    key: 'results',
    title: 'Test results',
    description: 'Marks by subject, totals and ranks for each published test.',
    filters: ['dates', 'batch'],
  },
  {
    key: 'homework',
    title: 'Homework',
    description: 'Which students submitted each piece of homework, and their grades.',
    filters: ['dates', 'batch'],
  },
  {
    key: 'enquiries',
    title: 'Enquiries',
    description: 'Enquiries in the period with source, status and who followed up.',
    filters: ['dates'],
  },
];

export const reportQuerySchema = z
  .object({
    from: dateSchema.optional(),
    to: dateSchema.optional(),
    batchId: idSchema.optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: '"to" must be on or after "from"',
    path: ['to'],
  });
export type ReportQuery = z.infer<typeof reportQuerySchema>;
