import {
  FEE_STATUSES,
  SCHOLARSHIP_MODES,
  SCHOLARSHIP_STATUSES,
  SLAB_BASES,
  type Answer,
} from '@coaching/types';
import {
  boolean,
  char,
  datetime,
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
import { centres } from './academics';
import { enquiries, students } from './admissions';
import { users } from './auth';
import { createdAt, day, id, jsonText, paise, ref, ts, updatedAt } from './columns';
import { questions } from './exams';

const marks = (name: string) => decimal(name, { precision: 8, scale: 2, mode: 'number' });

export const scholarshipTests = mysqlTable(
  'scholarship_tests',
  {
    id: id(),
    name: varchar('name', { length: 160 }).notNull(),
    slug: varchar('slug', { length: 60 }).notNull(),
    description: text('description'),
    mode: mysqlEnum('mode', SCHOLARSHIP_MODES).notNull().default('online'),
    status: mysqlEnum('status', SCHOLARSHIP_STATUSES).notNull().default('draft'),
    classLevels: jsonText<string[]>('class_levels').notNull(),
    courseIds: jsonText<number[]>('course_ids').notNull(),
    centreIds: jsonText<number[]>('centre_ids').notNull(),
    testDate: day('test_date').notNull(),
    startTime: varchar('start_time', { length: 5 }).notNull(),
    endTime: varchar('end_time', { length: 5 }).notNull(),
    durationMinutes: int('duration_minutes').notNull(),
    registrationCloses: day('registration_closes').notNull(),
    feePaise: paise('fee_paise').notNull().default(0),
    instructions: text('instructions'),
    maxMarks: marks('max_marks').notNull().default(0),
    discountValidUntil: day('discount_valid_until'),
    resultsAt: ts('results_at'),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('scholarship_tests_slug_uq').on(t.slug)],
);

export const scholarshipQuestions = mysqlTable(
  'scholarship_questions',
  {
    scholarshipId: ref('scholarship_id')
      .notNull()
      .references(() => scholarshipTests.id, { onDelete: 'cascade' }),
    questionId: ref('question_id')
      .notNull()
      .references(() => questions.id),
    sortOrder: int('sort_order').notNull(),
    marks: marks('marks').notNull(),
    negative: marks('negative').notNull(),
  },
  (t) => [primaryKey({ columns: [t.scholarshipId, t.questionId] })],
);

export const scholarshipSlabs = mysqlTable(
  'scholarship_slabs',
  {
    id: id(),
    scholarshipId: ref('scholarship_id')
      .notNull()
      .references(() => scholarshipTests.id, { onDelete: 'cascade' }),
    basis: mysqlEnum('basis', SLAB_BASES).notNull(),
    threshold: decimal('threshold', { precision: 10, scale: 2, mode: 'number' }).notNull(),
    percentOff: int('percent_off').notNull(),
    sortOrder: int('sort_order').notNull().default(0),
  },
  (t) => [index('scholarship_slabs_test_idx').on(t.scholarshipId)],
);

export const scholarshipCandidates = mysqlTable(
  'scholarship_candidates',
  {
    id: id(),
    scholarshipId: ref('scholarship_id')
      .notNull()
      .references(() => scholarshipTests.id, { onDelete: 'cascade' }),
    rollNo: varchar('roll_no', { length: 24 }).notNull(),
    enquiryId: ref('enquiry_id').references(() => enquiries.id, { onDelete: 'set null' }),
    studentId: ref('student_id').references(() => students.id, { onDelete: 'set null' }),
    studentName: varchar('student_name', { length: 120 }).notNull(),
    nameKey: varchar('name_key', { length: 120 }).notNull(),
    parentName: varchar('parent_name', { length: 120 }),
    phone: varchar('phone', { length: 16 }).notNull(),
    email: varchar('email', { length: 160 }),
    classLevel: varchar('class_level', { length: 20 }),
    school: varchar('school', { length: 120 }),
    centreId: ref('centre_id').references(() => centres.id, { onDelete: 'set null' }),
    feeStatus: mysqlEnum('fee_status', FEE_STATUSES).notNull().default('not_needed'),
    feePaid: paise('fee_paid').notNull().default(0),
    feeReceiptNo: varchar('fee_receipt_no', { length: 24 }),
    feeMode: varchar('fee_mode', { length: 16 }),
    feeReference: varchar('fee_reference', { length: 80 }),
    gatewayOrderId: varchar('gateway_order_id', { length: 64 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 64 }),
    paidAt: ts('paid_at'),
    startedAt: ts('started_at'),
    endsAt: ts('ends_at'),
    submittedAt: ts('submitted_at'),
    answers: jsonText<Record<string, Answer>>('answers'),
    absent: boolean('absent').notNull().default(false),
    score: marks('score'),
    rank: int('rank'),
    percentile: decimal('percentile', { precision: 5, scale: 2, mode: 'number' }),
    slabId: ref('slab_id'),
    percentOff: int('percent_off'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('scholarship_candidates_roll_uq').on(t.scholarshipId, t.rollNo),
    uniqueIndex('scholarship_candidates_person_uq').on(t.scholarshipId, t.phone, t.nameKey),
    index('scholarship_candidates_phone_idx').on(t.phone),
    index('scholarship_candidates_enquiry_idx').on(t.enquiryId),
    index('scholarship_candidates_order_idx').on(t.gatewayOrderId),
  ],
);

/** Codes for the public registration page; kept apart from sign-in codes. */
export const scholarshipOtps = mysqlTable(
  'scholarship_otps',
  {
    id: id(),
    phone: varchar('phone', { length: 16 }).notNull(),
    codeHash: char('code_hash', { length: 64 }).notNull(),
    expiresAt: datetime('expires_at', { mode: 'date', fsp: 3 }).notNull(),
    attempts: int('attempts').notNull().default(0),
    consumedAt: datetime('consumed_at', { mode: 'date', fsp: 3 }),
    requestIp: varchar('request_ip', { length: 45 }),
    createdAt: createdAt(),
  },
  (t) => [index('scholarship_otps_phone_idx').on(t.phone, t.createdAt)],
);
