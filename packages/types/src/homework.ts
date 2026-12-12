import { z } from 'zod';
import { dateSchema, idSchema, optionalText, trimmed } from './common';

// ---------------- Files ----------------

/** What a file was uploaded for; decides who may download it. */
export const FILE_PURPOSES = [
  'homework',
  'submission',
  'notice',
  'material',
  'doubt_message',
] as const;
export type FilePurpose = (typeof FILE_PURPOSES)[number];

/** Types accepted for upload: documents, pictures, common office files and voice notes. */
export const UPLOAD_MIME_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  // Voice notes from the apps
  'audio/mp4',
  'audio/m4a',
  'audio/x-m4a',
  'audio/aac',
  'audio/mpeg',
  'audio/webm',
  'audio/ogg',
] as const;

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface FileRef {
  id: number;
  name: string;
  mime: string;
  size: number;
}

export const fileIdsSchema = z.array(idSchema).max(10).default([]);

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 102.4) / 10} KB`;
  return `${Math.round(n / (1024 * 102.4)) / 10} MB`;
}

// ---------------- Homework ----------------

export const GRADES = ['A+', 'A', 'B', 'C', 'D', 'E'] as const;
export type Grade = (typeof GRADES)[number];

export const homeworkBodySchema = z
  .object({
    batchIds: z.array(idSchema).min(1, 'Pick at least one batch').max(20),
    subjectId: idSchema,
    title: trimmed(160),
    description: optionalText(5000),
    dueDate: dateSchema,
    /** Null means it is graded A+ to E rather than marked out of a number. */
    maxMarks: z.coerce.number().min(1).max(1000).nullable().optional(),
    /** Whether students may still submit after the due date (shown as late). */
    allowLate: z.boolean().default(true),
    fileIds: fileIdsSchema,
    /** Tell students and parents now. */
    notify: z.boolean().default(true),
  })
  .transform((h) => ({ ...h, maxMarks: h.maxMarks ?? null, batchIds: [...new Set(h.batchIds)] }));
export type HomeworkBody = z.input<typeof homeworkBodySchema>;
export type HomeworkInput = z.output<typeof homeworkBodySchema>;

export const homeworkQuerySchema = z.object({
  batchId: idSchema.optional(),
  subjectId: idSchema.optional(),
  /** open: due today or later; past: due before today. */
  when: z.enum(['open', 'past']).optional(),
});

export interface Homework {
  id: number;
  title: string;
  description: string | null;
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  batches: Array<{ id: number; name: string }>;
  dueDate: string;
  assignedOn: string;
  maxMarks: number | null;
  allowLate: boolean;
  files: FileRef[];
  createdById: number | null;
  createdByName: string | null;
  counts: { students: number; submitted: number; late: number; checked: number };
}

export const SUBMISSION_STATUSES = ['pending', 'submitted', 'late', 'checked', 'returned'] as const;
export type SubmissionStatus = (typeof SUBMISSION_STATUSES)[number];
export const SUBMISSION_STATUS_LABELS: Record<SubmissionStatus, string> = {
  pending: 'Not submitted',
  submitted: 'Submitted',
  late: 'Submitted late',
  checked: 'Checked',
  returned: 'Sent back to redo',
};

export interface Submission {
  studentId: number;
  studentName: string;
  admissionNo: string;
  batchName: string;
  status: SubmissionStatus;
  text: string | null;
  files: FileRef[];
  submittedAt: string | null;
  grade: Grade | null;
  marks: number | null;
  remark: string | null;
  checkedAt: string | null;
  checkedByName: string | null;
}

export interface HomeworkDetail extends Homework {
  submissions: Submission[];
}

export const submitHomeworkBodySchema = z
  .object({
    studentId: idSchema.optional(),
    text: optionalText(5000),
    fileIds: fileIdsSchema,
  })
  .refine((v) => v.text || v.fileIds.length, {
    message: 'Write an answer or attach a file',
    path: ['text'],
  });
export type SubmitHomeworkBody = z.input<typeof submitHomeworkBodySchema>;

export const checkHomeworkBodySchema = z.object({
  entries: z
    .array(
      z.object({
        studentId: idSchema,
        grade: z.enum(GRADES).nullable().optional(),
        marks: z.coerce.number().min(0).max(1000).nullable().optional(),
        remark: optionalText(500),
        /** Send it back to redo instead of marking it checked. */
        returned: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(500),
  /** Tell students and parents the grade. */
  notify: z.boolean().default(true),
});
export type CheckHomeworkBody = z.input<typeof checkHomeworkBodySchema>;

/** Homework for each of a family's children, newest due first. */
export interface MyHomework {
  students: Array<{
    id: number;
    name: string;
    items: Array<Homework & { submission: Submission }>;
  }>;
}

// ---------------- Syllabus progress ----------------

export const syllabusMarkBodySchema = z.object({
  batchId: idSchema,
  topicIds: z.array(idSchema).min(1).max(200),
  covered: z.boolean(),
  date: dateSchema.optional(),
});
export type SyllabusMarkBody = z.input<typeof syllabusMarkBodySchema>;

export interface SyllabusTopic {
  id: number;
  name: string;
  /** First day it was taught or marked covered; null if not yet. */
  coveredOn: string | null;
  /** Classes in which it was taught. */
  classes: number;
  /** Marked by hand rather than from a class. */
  manual: boolean;
}

export interface SyllabusSubject {
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  teacherName: string | null;
  topicsCovered: number;
  topicsTotal: number;
  percent: number;
  hoursTaken: number;
  hoursPlanned: number;
  lastTaught: string | null;
  chapters: Array<{
    id: number;
    name: string;
    plannedHours: number;
    covered: number;
    total: number;
    topics: SyllabusTopic[];
  }>;
}

export interface SyllabusProgress {
  batch: { id: number; name: string; courseName: string; startsOn: string; endsOn: string };
  /** How far through the batch's dates today is, to compare with the syllabus. */
  timePercent: number | null;
  subjects: SyllabusSubject[];
}

export interface SyllabusOverviewRow {
  batchId: number;
  batchName: string;
  timePercent: number | null;
  subjects: Array<{
    subjectId: number;
    subjectName: string;
    subjectColor: string | null;
    percent: number;
  }>;
  percent: number;
}
