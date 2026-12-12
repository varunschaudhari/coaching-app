import {
  boolean,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  tinyint,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { users } from './auth';
import { createdAt, day, id, ref, updatedAt } from './columns';

/** A branch or campus. Most institutes start with one. */
export const centres = mysqlTable(
  'centres',
  {
    id: id(),
    name: varchar('name', { length: 120 }).notNull(),
    code: varchar('code', { length: 16 }).notNull(),
    address: varchar('address', { length: 255 }),
    phone: varchar('phone', { length: 20 }),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('centres_code_uq').on(t.code)],
);

/** The centres a staff member works at. Staff with no rows here work at every centre. */
export const userCentres = mysqlTable(
  'user_centres',
  {
    userId: ref('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    centreId: ref('centre_id')
      .notNull()
      .references(() => centres.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.centreId] })],
);

export const rooms = mysqlTable(
  'rooms',
  {
    id: id(),
    centreId: ref('centre_id')
      .notNull()
      .references(() => centres.id),
    name: varchar('name', { length: 60 }).notNull(),
    capacity: int('capacity').notNull().default(40),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('rooms_centre_name_uq').on(t.centreId, t.name)],
);

export const academicYears = mysqlTable(
  'academic_years',
  {
    id: id(),
    name: varchar('name', { length: 20 }).notNull(),
    startsOn: day('starts_on').notNull(),
    endsOn: day('ends_on').notNull(),
    isCurrent: boolean('is_current').notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('academic_years_name_uq').on(t.name)],
);

export const subjects = mysqlTable(
  'subjects',
  {
    id: id(),
    name: varchar('name', { length: 80 }).notNull(),
    code: varchar('code', { length: 16 }).notNull(),
    color: varchar('color', { length: 7 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('subjects_code_uq').on(t.code)],
);

export const courses = mysqlTable(
  'courses',
  {
    id: id(),
    name: varchar('name', { length: 120 }).notNull(),
    code: varchar('code', { length: 16 }).notNull(),
    target: varchar('target', { length: 80 }),
    description: text('description'),
    durationMonths: int('duration_months'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('courses_code_uq').on(t.code)],
);

export const courseSubjects = mysqlTable(
  'course_subjects',
  {
    courseId: ref('course_id')
      .notNull()
      .references(() => courses.id, { onDelete: 'cascade' }),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
  },
  (t) => [primaryKey({ columns: [t.courseId, t.subjectId] })],
);

export const chapters = mysqlTable(
  'chapters',
  {
    id: id(),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    name: varchar('name', { length: 160 }).notNull(),
    level: varchar('level', { length: 20 }),
    sortOrder: int('sort_order').notNull().default(0),
    plannedHours: decimal('planned_hours', { precision: 6, scale: 1, mode: 'number' })
      .notNull()
      .default(0),
    createdAt: createdAt(),
  },
  (t) => [index('chapters_subject_idx').on(t.subjectId, t.sortOrder)],
);

export const topics = mysqlTable(
  'topics',
  {
    id: id(),
    chapterId: ref('chapter_id')
      .notNull()
      .references(() => chapters.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 160 }).notNull(),
    sortOrder: int('sort_order').notNull().default(0),
  },
  (t) => [index('topics_chapter_idx').on(t.chapterId, t.sortOrder)],
);

export const batches = mysqlTable(
  'batches',
  {
    id: id(),
    name: varchar('name', { length: 80 }).notNull(),
    code: varchar('code', { length: 20 }).notNull(),
    courseId: ref('course_id')
      .notNull()
      .references(() => courses.id),
    centreId: ref('centre_id')
      .notNull()
      .references(() => centres.id),
    academicYearId: ref('academic_year_id')
      .notNull()
      .references(() => academicYears.id),
    defaultRoomId: ref('default_room_id').references(() => rooms.id, { onDelete: 'set null' }),
    mode: mysqlEnum('mode', ['offline', 'online', 'hybrid']).notNull().default('offline'),
    startsOn: day('starts_on').notNull(),
    endsOn: day('ends_on').notNull(),
    capacity: int('capacity').notNull().default(40),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('batches_code_uq').on(t.code), index('batches_course_idx').on(t.courseId)],
);

/** Which teacher takes which subject in a batch. */
export const batchTeachers = mysqlTable(
  'batch_teachers',
  {
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.batchId, t.subjectId] }),
    index('batch_teachers_teacher_idx').on(t.teacherId),
  ],
);

/** The weekly pattern. Times are 'HH:MM' in India time, so text comparison works. */
export const timetableSlots = mysqlTable(
  'timetable_slots',
  {
    id: id(),
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id),
    roomId: ref('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    weekday: tinyint('weekday').notNull(),
    startTime: varchar('start_time', { length: 5 }).notNull(),
    endTime: varchar('end_time', { length: 5 }).notNull(),
    effectiveFrom: day('effective_from').notNull(),
    effectiveTo: day('effective_to'),
    createdAt: createdAt(),
  },
  (t) => [
    index('slots_batch_idx').on(t.batchId, t.weekday),
    index('slots_teacher_idx').on(t.teacherId, t.weekday),
    index('slots_room_idx').on(t.roomId, t.weekday),
  ],
);

/**
 * Each actual class. Generated from the slots a few weeks ahead by the cron (one row per
 * slot and date), plus one-off extra classes. Attendance and syllabus progress hang off these.
 */
export const classSessions = mysqlTable(
  'class_sessions',
  {
    id: id(),
    slotId: ref('slot_id').references(() => timetableSlots.id, { onDelete: 'set null' }),
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id, { onDelete: 'cascade' }),
    subjectId: ref('subject_id')
      .notNull()
      .references(() => subjects.id),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id),
    roomId: ref('room_id').references(() => rooms.id, { onDelete: 'set null' }),
    date: day('date').notNull(),
    startTime: varchar('start_time', { length: 5 }).notNull(),
    endTime: varchar('end_time', { length: 5 }).notNull(),
    status: mysqlEnum('status', ['scheduled', 'completed', 'cancelled'])
      .notNull()
      .default('scheduled'),
    topicId: ref('topic_id').references(() => topics.id, { onDelete: 'set null' }),
    notes: varchar('notes', { length: 1000 }),
    cancelReason: varchar('cancel_reason', { length: 255 }),
    /** The slot date this row came from, kept when a class is rescheduled to another day. */
    originDate: day('origin_date'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sessions_slot_origin_uq').on(t.slotId, t.originDate),
    index('sessions_batch_date_idx').on(t.batchId, t.date),
    index('sessions_teacher_date_idx').on(t.teacherId, t.date),
    index('sessions_room_date_idx').on(t.roomId, t.date),
  ],
);
