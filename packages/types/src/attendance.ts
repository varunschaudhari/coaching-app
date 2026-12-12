import { z } from 'zod';
import { dateSchema, idSchema, optionalText } from './common';
import type { ClassSession } from './academics';

export const ATTENDANCE_STATUSES = ['present', 'absent', 'late', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const ATTENDANCE_LABELS: Record<AttendanceStatus, string> = {
  present: 'Present',
  absent: 'Absent',
  late: 'Late',
  excused: 'On leave',
};

export const markAttendanceBodySchema = z.object({
  entries: z
    .array(
      z.object({
        studentId: idSchema,
        status: z.enum(ATTENDANCE_STATUSES),
        note: optionalText(200),
      }),
    )
    .min(1, 'Mark at least one student')
    .max(500),
});
export type MarkAttendanceBody = z.input<typeof markAttendanceBodySchema>;
export type MarkAttendanceInput = z.output<typeof markAttendanceBodySchema>;

export interface AttendanceCounts {
  present: number;
  absent: number;
  late: number;
  excused: number;
  /** Classes counted: late counts as attended; leave is left out. */
  total: number;
  /** Attended (present + late) out of total, rounded; null with no classes. */
  percent: number | null;
}

/** Turns status counts into a percentage the same way everywhere. */
export function attendanceCounts(c: Omit<AttendanceCounts, 'total' | 'percent'>): AttendanceCounts {
  const total = c.present + c.absent + c.late;
  return {
    ...c,
    total,
    percent: total ? Math.round(((c.present + c.late) / total) * 1000) / 10 : null,
  };
}

export interface SessionAttendance {
  session: ClassSession;
  /** When attendance was first saved, or null if not yet. */
  markedAt: string | null;
  markedByName: string | null;
  /** Whether this user can still change it (teachers have a few days). */
  editable: boolean;
  students: Array<{
    studentId: number;
    name: string;
    admissionNo: string;
    status: AttendanceStatus | null;
    note: string | null;
    /** Over the last 30 days, before this class. */
    percent30: number | null;
  }>;
  demos: Array<{ id: number; name: string; status: string }>;
  counts: AttendanceCounts;
}

export const attendanceOverviewQuerySchema = z.object({ date: dateSchema.optional() });

export interface AttendanceOverview {
  date: string;
  sessions: Array<{
    sessionId: number;
    batchId: number;
    batchName: string;
    subjectName: string;
    subjectColor: string | null;
    teacherName: string;
    startTime: string;
    endTime: string;
    status: ClassSession['status'];
    marked: boolean;
    present: number;
    absent: number;
    expected: number;
  }>;
  /** Past classes in the last 7 days still waiting for attendance. */
  unmarked: Array<{
    sessionId: number;
    date: string;
    batchName: string;
    subjectName: string;
    teacherName: string;
  }>;
  counts: AttendanceCounts;
}

export const attendanceReportQuerySchema = z
  .object({
    batchId: idSchema,
    from: dateSchema,
    to: dateSchema,
    subjectId: idSchema.optional(),
  })
  .refine((v) => v.from <= v.to, { message: '"to" must be on or after "from"', path: ['to'] });

export interface AttendanceReport {
  batchId: number;
  batchName: string;
  from: string;
  to: string;
  sessions: number;
  lowPercent: number;
  rows: Array<AttendanceCounts & { studentId: number; name: string; admissionNo: string }>;
  average: number | null;
}

export const studentAttendanceQuerySchema = z.object({
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

export interface StudentAttendance {
  studentId: number;
  from: string;
  to: string;
  counts: AttendanceCounts;
  bySubject: Array<AttendanceCounts & { subjectId: number; subjectName: string }>;
  recent: Array<{
    sessionId: number;
    date: string;
    startTime: string;
    subjectName: string;
    batchName: string;
    status: AttendanceStatus;
    note: string | null;
  }>;
}

export interface MyAttendance {
  students: Array<{ id: number; name: string } & StudentAttendance>;
}
