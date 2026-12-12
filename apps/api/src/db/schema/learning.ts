import {
  boolean,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { FILE_PURPOSES } from '@coaching/types';
import { batches, classSessions, subjects, topics } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, day, id, jsonText, ref, ts, updatedAt } from './columns';

/**
 * Uploaded files. A file belongs to its uploader until it is attached to homework, a
 * submission, a notice, study material or a doubt; from then on whoever may see that thing may download it.
 */
export const files = mysqlTable(
  'files',
  {
    id: id(),
    /** Path under UPLOAD_DIR; never shown to users. */
    storageKey: varchar('storage_key', { length: 200 }).notNull(),
    name: varchar('name', { length: 200 }).notNull(),
    mime: varchar('mime', { length: 120 }).notNull(),
    size: int('size').notNull(),
    sha256: varchar('sha256', { length: 64 }).notNull(),
    uploadedBy: ref('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    purpose: mysqlEnum('purpose', FILE_PURPOSES),
    /** The id of what it is attached to. */
    refId: ref('ref_id'),
    createdAt: createdAt(),
  },
  (t) => [
    index('files_ref_idx').on(t.purpose, t.refId),
    uniqueIndex('files_key_uq').on(t.storageKey),
  ],
);

export const homework = mysqlTable(
  'homework',
  {
    id: id(),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    title: varchar('title', { length: 160 }).notNull(),
    description: text('description'),
    assignedOn: day('assigned_on').notNull(),
    dueDate: day('due_date').notNull(),
    maxMarks: decimal('max_marks', { precision: 7, scale: 2, mode: 'number' }),
    allowLate: boolean('allow_late').notNull().default(true),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('homework_due_idx').on(t.dueDate)],
);

export const homeworkBatches = mysqlTable(
  'homework_batches',
  {
    homeworkId: ref('homework_id')
      .notNull()
      .references(() => homework.id, { onDelete: 'cascade' }),
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id),
  },
  (t) => [
    primaryKey({ columns: [t.homeworkId, t.batchId] }),
    index('hw_batches_batch_idx').on(t.batchId),
  ],
);

export const homeworkSubmissions = mysqlTable(
  'homework_submissions',
  {
    id: id(),
    homeworkId: ref('homework_id')
      .notNull()
      .references(() => homework.id, { onDelete: 'cascade' }),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    status: mysqlEnum('status', ['submitted', 'late', 'checked', 'returned']).notNull(),
    text: text('text'),
    submittedAt: ts('submitted_at'),
    submittedBy: ref('submitted_by').references(() => users.id, { onDelete: 'set null' }),
    grade: varchar('grade', { length: 2 }),
    marks: decimal('marks', { precision: 7, scale: 2, mode: 'number' }),
    remark: varchar('remark', { length: 500 }),
    checkedAt: ts('checked_at'),
    checkedBy: ref('checked_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('hw_sub_uq').on(t.homeworkId, t.studentId),
    index('hw_sub_student_idx').on(t.studentId),
  ],
);

/** Topics marked as covered in a batch by hand (classes marked taken count too). */
export const syllabusCoverage = mysqlTable(
  'syllabus_coverage',
  {
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    topicId: ref('topic_id')
      .notNull()
      .references(() => topics.id, { onDelete: 'cascade' }),
    coveredOn: day('covered_on').notNull(),
    sessionId: ref('session_id').references(() => classSessions.id, { onDelete: 'set null' }),
    markedBy: ref('marked_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.batchId, t.topicId] })],
);

export const notices = mysqlTable(
  'notices',
  {
    id: id(),
    title: varchar('title', { length: 120 }).notNull(),
    body: text('body').notNull(),
    audience: mysqlEnum('audience', [
      'everyone',
      'families',
      'staff',
      'batches',
      'courses',
    ]).notNull(),
    batchIds: jsonText<number[]>('batch_ids').notNull(),
    courseIds: jsonText<number[]>('course_ids').notNull(),
    toStudents: boolean('to_students').notNull().default(true),
    toParents: boolean('to_parents').notNull().default(true),
    channels: jsonText<string[]>('channels').notNull(),
    pinned: boolean('pinned').notNull().default(false),
    expiresOn: day('expires_on'),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('notices_created_idx').on(t.createdAt)],
);

export const noticeRecipients = mysqlTable(
  'notice_recipients',
  {
    noticeId: ref('notice_id')
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: ts('read_at'),
  },
  (t) => [
    primaryKey({ columns: [t.noticeId, t.userId] }),
    index('notice_rcpt_user_idx').on(t.userId),
  ],
);
