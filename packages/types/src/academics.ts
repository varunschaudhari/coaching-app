import { z } from 'zod';
import { dateSchema, idSchema, optionalText, timeSchema, trimmed } from './common';
import type { LiveInfo } from './live';

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #4f46e5')
  .optional()
  .nullable()
  .transform((v) => v ?? null);

export const centreBodySchema = z.object({
  name: trimmed(120),
  code: trimmed(16).transform((v) => v.toUpperCase()),
  address: optionalText(255),
  phone: optionalText(20),
  isActive: z.boolean().default(true),
});
export type CentreBody = z.input<typeof centreBodySchema>;
export interface Centre {
  id: number;
  name: string;
  code: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
}

export const roomBodySchema = z.object({
  centreId: idSchema,
  name: trimmed(60),
  capacity: z.number().int().min(1).max(1000).default(40),
  isActive: z.boolean().default(true),
});
export type RoomBody = z.input<typeof roomBodySchema>;
export interface Room {
  id: number;
  centreId: number;
  centreName: string;
  name: string;
  capacity: number;
  isActive: boolean;
}

export const academicYearBodySchema = z
  .object({
    name: trimmed(20),
    startsOn: dateSchema,
    endsOn: dateSchema,
    isCurrent: z.boolean().default(false),
  })
  .refine((v) => v.endsOn > v.startsOn, {
    message: 'The year must end after it starts',
    path: ['endsOn'],
  });
export type AcademicYearBody = z.input<typeof academicYearBodySchema>;
export interface AcademicYear {
  id: number;
  name: string;
  startsOn: string;
  endsOn: string;
  isCurrent: boolean;
}

export const subjectBodySchema = z.object({
  name: trimmed(80),
  code: trimmed(16).transform((v) => v.toUpperCase()),
  color: hexColor,
});
export type SubjectBody = z.input<typeof subjectBodySchema>;
export interface Subject {
  id: number;
  name: string;
  code: string;
  color: string | null;
  chapterCount: number;
}

export const courseBodySchema = z.object({
  name: trimmed(120),
  code: trimmed(16).transform((v) => v.toUpperCase()),
  /** What the course prepares for, e.g. JEE Main, NEET, Class 10 Board. */
  target: optionalText(80),
  description: optionalText(2000),
  durationMonths: z.number().int().min(1).max(60).nullable().optional().default(null),
  subjectIds: z.array(idSchema).max(30).default([]),
  isActive: z.boolean().default(true),
});
export type CourseBody = z.input<typeof courseBodySchema>;
export interface Course {
  id: number;
  name: string;
  code: string;
  target: string | null;
  description: string | null;
  durationMonths: number | null;
  isActive: boolean;
  subjects: Array<{ id: number; name: string; code: string; color: string | null }>;
  batchCount: number;
}

export const chapterBodySchema = z.object({
  subjectId: idSchema,
  name: trimmed(160),
  /** Class or level the chapter belongs to, e.g. "11", "12", "Foundation". */
  level: optionalText(20),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
  /** Planned teaching hours, for syllabus progress. */
  plannedHours: z.number().min(0).max(500).default(0),
  topics: z.array(trimmed(160)).max(100).optional(),
});
export type ChapterBody = z.input<typeof chapterBodySchema>;
export interface Topic {
  id: number;
  chapterId: number;
  name: string;
  sortOrder: number;
}
export interface Chapter {
  id: number;
  subjectId: number;
  name: string;
  level: string | null;
  sortOrder: number;
  plannedHours: number;
  topics: Topic[];
}
export const topicBodySchema = z.object({
  chapterId: idSchema,
  name: trimmed(160),
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});

export const BATCH_MODES = ['offline', 'online', 'hybrid'] as const;
export type BatchMode = (typeof BATCH_MODES)[number];

export const batchBodySchema = z
  .object({
    name: trimmed(80),
    code: trimmed(20).transform((v) => v.toUpperCase()),
    courseId: idSchema,
    centreId: idSchema,
    academicYearId: idSchema,
    defaultRoomId: idSchema.nullable().optional().default(null),
    mode: z.enum(BATCH_MODES).default('offline'),
    startsOn: dateSchema,
    endsOn: dateSchema,
    capacity: z.number().int().min(1).max(2000).default(40),
    isActive: z.boolean().default(true),
    /** Teacher for each subject. */
    teachers: z
      .array(z.object({ subjectId: idSchema, teacherId: idSchema }))
      .max(40)
      .default([]),
  })
  .refine((v) => v.endsOn > v.startsOn, {
    message: 'The batch must end after it starts',
    path: ['endsOn'],
  });
export type BatchBody = z.input<typeof batchBodySchema>;
export interface BatchTeacher {
  subjectId: number;
  subjectName: string;
  teacherId: number;
  teacherName: string;
}
export interface Batch {
  id: number;
  name: string;
  code: string;
  courseId: number;
  courseName: string;
  centreId: number;
  centreName: string;
  academicYearId: number;
  academicYearName: string;
  defaultRoomId: number | null;
  mode: BatchMode;
  startsOn: string;
  endsOn: string;
  capacity: number;
  isActive: boolean;
  studentCount: number;
  teachers: BatchTeacher[];
}

export const slotBodySchema = z
  .object({
    batchId: idSchema,
    subjectId: idSchema,
    teacherId: idSchema,
    roomId: idSchema.nullable().optional().default(null),
    weekday: z.number().int().min(1).max(7),
    startTime: timeSchema,
    endTime: timeSchema,
    effectiveFrom: dateSchema,
    effectiveTo: dateSchema.nullable().optional().default(null),
  })
  .refine((v) => v.endTime > v.startTime, {
    message: 'The class must end after it starts',
    path: ['endTime'],
  })
  .refine((v) => !v.effectiveTo || v.effectiveTo >= v.effectiveFrom, {
    message: 'The end date must be on or after the start date',
    path: ['effectiveTo'],
  });
export type SlotBody = z.input<typeof slotBodySchema>;
export interface TimetableSlot {
  id: number;
  batchId: number;
  batchName: string;
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  teacherId: number;
  teacherName: string;
  roomId: number | null;
  roomName: string | null;
  weekday: number;
  startTime: string;
  endTime: string;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export type ClashKind = 'teacher' | 'room' | 'batch';
export interface Clash {
  kind: ClashKind;
  slotId?: number;
  sessionId?: number;
  description: string;
}

export const SESSION_STATUSES = ['scheduled', 'completed', 'cancelled'] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export interface ClassSession {
  id: number;
  slotId: number | null;
  batchId: number;
  batchName: string;
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  teacherId: number;
  teacherName: string;
  roomId: number | null;
  roomName: string | null;
  date: string;
  startTime: string;
  endTime: string;
  status: SessionStatus;
  topicId: number | null;
  topicName: string | null;
  notes: string | null;
  cancelReason: string | null;
  /** Set when the class is held online (Zoom, Meet, YouTube Live). */
  live: LiveInfo | null;
}

export const sessionQuerySchema = z
  .object({
    from: dateSchema,
    to: dateSchema,
    batchId: idSchema.optional(),
    teacherId: idSchema.optional(),
    roomId: idSchema.optional(),
  })
  .refine((v) => v.to >= v.from, { message: '"to" must be on or after "from"', path: ['to'] });

/** One-off extra or rescheduled class. */
export const extraSessionBodySchema = z
  .object({
    batchId: idSchema,
    subjectId: idSchema,
    teacherId: idSchema,
    roomId: idSchema.nullable().optional().default(null),
    date: dateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    notes: optionalText(500),
  })
  .refine((v) => v.endTime > v.startTime, {
    message: 'The class must end after it starts',
    path: ['endTime'],
  });
export type ExtraSessionBody = z.input<typeof extraSessionBodySchema>;

export const cancelSessionBodySchema = z.object({
  reason: trimmed(255),
  notify: z.boolean().default(true),
});
export const rescheduleSessionBodySchema = z
  .object({
    date: dateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    roomId: idSchema.nullable().optional(),
    teacherId: idSchema.optional(),
  })
  .refine((v) => v.endTime > v.startTime, {
    message: 'The class must end after it starts',
    path: ['endTime'],
  });
export const completeSessionBodySchema = z.object({
  topicId: idSchema.nullable().optional().default(null),
  notes: optionalText(1000),
});

export interface AcademicsLookups {
  centres: Centre[];
  rooms: Room[];
  years: AcademicYear[];
  courses: Array<{ id: number; name: string; code: string }>;
  subjects: Array<{ id: number; name: string; code: string; color: string | null }>;
  teachers: Array<{ id: number; name: string }>;
  batches: Array<{ id: number; name: string; code: string; courseId: number }>;
  /** Owners, front desk and teachers, for assigning work such as enquiries. */
  staff: Array<{ id: number; name: string; role: string }>;
}
