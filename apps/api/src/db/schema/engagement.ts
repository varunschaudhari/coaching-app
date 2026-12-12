import { BADGES, POINT_REASONS } from '@coaching/types';
import {
  boolean,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, day, id, ref, updatedAt } from './columns';

/**
 * Every point a student earned and why. Rows are made from attendance, homework, practice and
 * test results; `source` (like "att:42") makes the sync safe to run again and again.
 */
export const pointsLedger = mysqlTable(
  'points_ledger',
  {
    id: id(),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    reason: mysqlEnum('reason', POINT_REASONS).notNull(),
    points: int('points').notNull(),
    day: day('day').notNull(),
    source: varchar('source', { length: 40 }).notNull(),
    detail: varchar('detail', { length: 160 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('points_source_uq').on(t.studentId, t.source),
    index('points_student_day_idx').on(t.studentId, t.day),
    index('points_day_idx').on(t.day),
  ],
);

export const studentBadges = mysqlTable(
  'student_badges',
  {
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    badge: mysqlEnum('badge', BADGES).notNull(),
    earnedOn: day('earned_on').notNull(),
    detail: varchar('detail', { length: 160 }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.studentId, t.badge] })],
);

/** A family's choice to keep their child's name off other students' leaderboards. */
export const leaderboardSettings = mysqlTable('leaderboard_settings', {
  studentId: ref('student_id')
    .primaryKey()
    .references(() => students.id, { onDelete: 'cascade' }),
  hideName: boolean('hide_name').notNull().default(false),
  updatedBy: ref('updated_by').references(() => users.id, { onDelete: 'set null' }),
  updatedAt: updatedAt(),
});
