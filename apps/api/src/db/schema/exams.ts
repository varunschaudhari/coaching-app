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
import {
  DIFFICULTIES,
  QUESTION_TYPES,
  TEST_KINDS,
  TEST_MODES,
  TEST_STATUSES,
  type Answer,
  type OptionKey,
} from '@coaching/types';
import { batches, chapters, subjects, topics } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, day, id, jsonText, ref, ts, updatedAt } from './columns';

const marks = (name: string) => decimal(name, { precision: 8, scale: 2, mode: 'number' });

/** The question bank. Text may hold LaTeX between $…$. */
export const questions = mysqlTable(
  'questions',
  {
    id: id(),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    chapterId: ref('chapter_id').references(() => chapters.id, { onDelete: 'set null' }),
    topicId: ref('topic_id').references(() => topics.id, { onDelete: 'set null' }),
    type: mysqlEnum('type', QUESTION_TYPES).notNull(),
    difficulty: mysqlEnum('difficulty', DIFFICULTIES).notNull().default('medium'),
    text: text('text').notNull(),
    options: jsonText<Array<{ key: OptionKey; text: string }>>('options').notNull(),
    correct: jsonText<OptionKey[]>('correct').notNull(),
    numericAnswer: decimal('numeric_answer', { precision: 16, scale: 4, mode: 'number' }),
    tolerance: decimal('tolerance', { precision: 12, scale: 4, mode: 'number' })
      .notNull()
      .default(0),
    solution: text('solution'),
    marks: marks('marks').notNull().default(4),
    negative: marks('negative').notNull().default(1),
    tags: jsonText<string[]>('tags').notNull(),
    source: varchar('source', { length: 120 }),
    active: boolean('active').notNull().default(true),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('questions_subject_idx').on(t.subjectId, t.chapterId),
    index('questions_topic_idx').on(t.topicId),
  ],
);

export const tests = mysqlTable(
  'tests',
  {
    id: id(),
    name: varchar('name', { length: 160 }).notNull(),
    kind: mysqlEnum('kind', TEST_KINDS).notNull().default('weekly'),
    mode: mysqlEnum('mode', TEST_MODES).notNull().default('offline'),
    status: mysqlEnum('status', TEST_STATUSES).notNull().default('draft'),
    date: day('date').notNull(),
    startTime: varchar('start_time', { length: 5 }),
    durationMinutes: int('duration_minutes').notNull().default(180),
    instructions: text('instructions'),
    shuffle: boolean('shuffle').notNull().default(false),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    publishedAt: ts('published_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('tests_date_idx').on(t.date)],
);

export const testBatches = mysqlTable(
  'test_batches',
  {
    testId: ref('test_id')
      .notNull()
      .references(() => tests.id, { onDelete: 'cascade' }),
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id),
  },
  (t) => [
    primaryKey({ columns: [t.testId, t.batchId] }),
    index('test_batches_batch_idx').on(t.batchId),
  ],
);

export const testSubjects = mysqlTable(
  'test_subjects',
  {
    testId: ref('test_id')
      .notNull()
      .references(() => tests.id, { onDelete: 'cascade' }),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    maxMarks: marks('max_marks').notNull(),
    sortOrder: int('sort_order').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.testId, t.subjectId] })],
);

export const testQuestions = mysqlTable(
  'test_questions',
  {
    testId: ref('test_id')
      .notNull()
      .references(() => tests.id, { onDelete: 'cascade' }),
    questionId: ref('question_id')
      .notNull()
      .references(() => questions.id),
    sortOrder: int('sort_order').notNull(),
    marks: marks('marks').notNull(),
    negative: marks('negative').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.testId, t.questionId] }),
    index('test_questions_q_idx').on(t.questionId),
  ],
);

/** A student's online attempt. Answers are saved as they go. */
export const testAttempts = mysqlTable(
  'test_attempts',
  {
    id: id(),
    testId: ref('test_id')
      .notNull()
      .references(() => tests.id, { onDelete: 'cascade' }),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    startedAt: ts('started_at').notNull(),
    endsAt: ts('ends_at').notNull(),
    submittedAt: ts('submitted_at'),
    answers: jsonText<Record<string, Answer>>('answers').notNull(),
    review: jsonText<number[]>('review').notNull(),
    /** The question order this student sees, when the test shuffles. */
    questionOrder: jsonText<number[]>('question_order').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('test_attempts_uq').on(t.testId, t.studentId)],
);

/** One row per student per test: marks by subject, the total and the rank once published. */
export const testResults = mysqlTable(
  'test_results',
  {
    id: id(),
    testId: ref('test_id')
      .notNull()
      .references(() => tests.id, { onDelete: 'cascade' }),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    absent: boolean('absent').notNull().default(false),
    scores: jsonText<Record<string, number | null>>('scores').notNull(),
    total: marks('total'),
    percent: decimal('percent', { precision: 6, scale: 2, mode: 'number' }),
    rank: int('rank'),
    subjectRanks: jsonText<Record<string, number | null>>('subject_ranks').notNull(),
    enteredBy: ref('entered_by').references(() => users.id, { onDelete: 'set null' }),
    /** When the family was told the result, so they are told once. */
    notifiedAt: ts('notified_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('test_results_uq').on(t.testId, t.studentId),
    index('test_results_student_idx').on(t.studentId),
  ],
);
