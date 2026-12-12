import { boolean, index, mysqlTable, primaryKey } from 'drizzle-orm/mysql-core';
import type { Answer } from '@coaching/types';
import { subjects } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, id, jsonText, ref, ts } from './columns';
import { questions } from './exams';

/** A practice set a student starts from the app, usually on a weak chapter. */
export const practiceSets = mysqlTable(
  'practice_sets',
  {
    id: id(),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    chapterIds: jsonText<number[]>('chapter_ids').notNull(),
    questionIds: jsonText<number[]>('question_ids').notNull(),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    completedAt: ts('completed_at'),
  },
  (t) => [index('practice_sets_student_idx').on(t.studentId, t.createdAt)],
);

/** One answer per question in a set, checked at once. */
export const practiceAnswers = mysqlTable(
  'practice_answers',
  {
    setId: ref('set_id')
      .notNull()
      .references(() => practiceSets.id, { onDelete: 'cascade' }),
    questionId: ref('question_id')
      .notNull()
      .references(() => questions.id),
    answer: jsonText<Answer>('answer').notNull(),
    correct: boolean('correct'),
    answeredAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.setId, t.questionId] })],
);
