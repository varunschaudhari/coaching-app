import {
  bigint,
  boolean,
  index,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { batches, centres, classSessions, courses } from './academics';
import { users } from './auth';
import { createdAt, day, id, ref, ts, updatedAt } from './columns';

/** Running numbers for admission numbers, receipts and so on. */
export const sequences = mysqlTable('sequences', {
  name: varchar('name', { length: 64 }).primaryKey(),
  value: bigint('value', { mode: 'number', unsigned: true }).notNull().default(0),
});

export const enquiries = mysqlTable(
  'enquiries',
  {
    id: id(),
    studentName: varchar('student_name', { length: 120 }).notNull(),
    parentName: varchar('parent_name', { length: 120 }),
    phone: varchar('phone', { length: 16 }).notNull(),
    altPhone: varchar('alt_phone', { length: 16 }),
    email: varchar('email', { length: 160 }),
    classLevel: varchar('class_level', { length: 20 }),
    school: varchar('school', { length: 120 }),
    courseId: ref('course_id').references(() => courses.id, { onDelete: 'set null' }),
    centreId: ref('centre_id').references(() => centres.id, { onDelete: 'set null' }),
    source: varchar('source', { length: 24 }).notNull().default('walk_in'),
    referredBy: varchar('referred_by', { length: 120 }),
    status: mysqlEnum('status', [
      'new',
      'contacted',
      'demo_booked',
      'demo_done',
      'negotiating',
      'converted',
      'lost',
    ])
      .notNull()
      .default('new'),
    lostReason: varchar('lost_reason', { length: 255 }),
    assignedTo: ref('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    nextFollowUpOn: day('next_follow_up_on'),
    lastContactAt: ts('last_contact_at'),
    notes: text('notes'),
    studentId: ref('student_id'),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('enquiries_phone_idx').on(t.phone),
    index('enquiries_status_idx').on(t.status, t.nextFollowUpOn),
    index('enquiries_assigned_idx').on(t.assignedTo, t.nextFollowUpOn),
    index('enquiries_created_idx').on(t.createdAt),
  ],
);

export const enquiryFollowUps = mysqlTable(
  'enquiry_follow_ups',
  {
    id: id(),
    enquiryId: ref('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    byUserId: ref('by_user_id').references(() => users.id, { onDelete: 'set null' }),
    channel: varchar('channel', { length: 16 }).notNull(),
    outcome: varchar('outcome', { length: 1000 }).notNull(),
    nextFollowUpOn: day('next_follow_up_on'),
    createdAt: createdAt(),
  },
  (t) => [index('follow_ups_enquiry_idx').on(t.enquiryId)],
);

export const demoBookings = mysqlTable(
  'demo_bookings',
  {
    id: id(),
    enquiryId: ref('enquiry_id')
      .notNull()
      .references(() => enquiries.id, { onDelete: 'cascade' }),
    sessionId: ref('session_id')
      .notNull()
      .references(() => classSessions.id),
    status: mysqlEnum('status', ['booked', 'attended', 'no_show', 'cancelled'])
      .notNull()
      .default('booked'),
    feedback: varchar('feedback', { length: 1000 }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('demo_enquiry_session_uq').on(t.enquiryId, t.sessionId),
    index('demo_session_idx').on(t.sessionId),
  ],
);

export const students = mysqlTable(
  'students',
  {
    id: id(),
    /** The student's own login; null when they use a parent's app. */
    userId: ref('user_id').references(() => users.id),
    admissionNo: varchar('admission_no', { length: 24 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    dob: day('dob'),
    gender: mysqlEnum('gender', ['male', 'female', 'other']),
    classLevel: varchar('class_level', { length: 20 }),
    school: varchar('school', { length: 120 }),
    board: varchar('board', { length: 40 }),
    address: varchar('address', { length: 255 }),
    city: varchar('city', { length: 60 }),
    pincode: varchar('pincode', { length: 6 }),
    bloodGroup: varchar('blood_group', { length: 5 }),
    medicalNotes: varchar('medical_notes', { length: 500 }),
    centreId: ref('centre_id').references(() => centres.id, { onDelete: 'set null' }),
    status: mysqlEnum('status', ['active', 'on_hold', 'left', 'alumni'])
      .notNull()
      .default('active'),
    joinedOn: day('joined_on').notNull(),
    leftOn: day('left_on'),
    enquiryId: ref('enquiry_id').references(() => enquiries.id, { onDelete: 'set null' }),
    consentWhatsapp: boolean('consent_whatsapp').notNull().default(false),
    consentPhoto: boolean('consent_photo').notNull().default(false),
    consentData: boolean('consent_data').notNull().default(false),
    consentRecordedAt: ts('consent_recorded_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('students_admission_no_uq').on(t.admissionNo),
    uniqueIndex('students_user_uq').on(t.userId),
    index('students_name_idx').on(t.name),
    index('students_status_idx').on(t.status),
  ],
);

export const guardians = mysqlTable(
  'guardians',
  {
    id: id(),
    userId: ref('user_id')
      .notNull()
      .references(() => users.id),
    email: varchar('email', { length: 160 }),
    occupation: varchar('occupation', { length: 80 }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('guardians_user_uq').on(t.userId)],
);

export const studentGuardians = mysqlTable(
  'student_guardians',
  {
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    guardianId: ref('guardian_id')
      .notNull()
      .references(() => guardians.id, { onDelete: 'cascade' }),
    relation: mysqlEnum('relation', ['father', 'mother', 'guardian']).notNull().default('guardian'),
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (t) => [
    primaryKey({ columns: [t.studentId, t.guardianId] }),
    index('student_guardians_guardian_idx').on(t.guardianId),
  ],
);

export const enrollments = mysqlTable(
  'enrollments',
  {
    id: id(),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    batchId: ref('batch_id')
      .notNull()
      .references(() => batches.id),
    startsOn: day('starts_on').notNull(),
    endsOn: day('ends_on'),
    status: mysqlEnum('status', ['active', 'completed', 'dropped']).notNull().default('active'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('enrollments_student_batch_uq').on(t.studentId, t.batchId),
    index('enrollments_batch_idx').on(t.batchId, t.status),
  ],
);
