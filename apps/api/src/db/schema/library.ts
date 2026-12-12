import { DOUBT_STATUSES, MATERIAL_KINDS, VIDEO_PROVIDERS } from '@coaching/types';
import {
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  varchar,
} from 'drizzle-orm/mysql-core';
import { batches, chapters, subjects } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, id, ref, ts, updatedAt } from './columns';

/** Notes, practice sheets, reference PDFs, links and recorded lectures, shared with batches. */
export const materials = mysqlTable(
  'materials',
  {
    id: id(),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    chapterId: ref('chapter_id').references(() => chapters.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 160 }).notNull(),
    description: text('description'),
    kind: mysqlEnum('kind', MATERIAL_KINDS).notNull(),
    url: varchar('url', { length: 500 }),
    videoProvider: mysqlEnum('video_provider', VIDEO_PROVIDERS),
    videoRef: varchar('video_ref', { length: 200 }),
    durationSeconds: int('duration_seconds'),
    published: boolean('published').notNull().default(true),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('materials_subject_idx').on(t.subjectId, t.chapterId),
    index('materials_created_idx').on(t.createdAt),
  ],
);

export const materialBatches = mysqlTable(
  'material_batches',
  {
    materialId: ref('material_id')
      .notNull()
      .references(() => materials.id, { onDelete: 'cascade' }),
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ columns: [t.materialId, t.batchId] }),
    index('material_batches_batch_idx').on(t.batchId),
  ],
);

/** How much of each recorded lecture a student has watched, and where they stopped. */
export const videoProgress = mysqlTable(
  'video_progress',
  {
    materialId: ref('material_id')
      .notNull()
      .references(() => materials.id, { onDelete: 'cascade' }),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    positionSeconds: int('position_seconds').notNull().default(0),
    watchedSeconds: int('watched_seconds').notNull().default(0),
    completedAt: ts('completed_at'),
    lastWatchedAt: ts('last_watched_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.materialId, t.studentId] }),
    index('video_progress_student_idx').on(t.studentId),
  ],
);

export const doubts = mysqlTable(
  'doubts',
  {
    id: id(),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    batchId: ref('batch_id').references(() => batches.id, { onDelete: 'set null' }),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    chapterId: ref('chapter_id').references(() => chapters.id, { onDelete: 'set null' }),
    text: text('text').notNull(),
    /** Space-separated keywords, for finding similar doubts asked before. */
    keywords: varchar('keywords', { length: 1000 }).notNull().default(''),
    status: mysqlEnum('status', DOUBT_STATUSES).notNull().default('open'),
    assignedTo: ref('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    askedBy: ref('asked_by').references(() => users.id, { onDelete: 'set null' }),
    firstAnsweredAt: ts('first_answered_at'),
    firstAnsweredBy: ref('first_answered_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    resolvedAt: ts('resolved_at'),
    lastActivityAt: ts('last_activity_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index('doubts_status_idx').on(t.status, t.createdAt),
    index('doubts_assigned_idx').on(t.assignedTo, t.status),
    index('doubts_student_idx').on(t.studentId),
    index('doubts_subject_idx').on(t.subjectId, t.chapterId),
  ],
);

export const doubtMessages = mysqlTable(
  'doubt_messages',
  {
    id: id(),
    doubtId: ref('doubt_id')
      .notNull()
      .references(() => doubts.id, { onDelete: 'cascade' }),
    authorId: ref('author_id').references(() => users.id, { onDelete: 'set null' }),
    fromStaff: boolean('from_staff').notNull(),
    body: text('body'),
    createdAt: createdAt(),
  },
  (t) => [index('doubt_messages_doubt_idx').on(t.doubtId, t.createdAt)],
);
