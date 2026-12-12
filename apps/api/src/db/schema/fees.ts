import {
  boolean,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  text,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import type { Receipt } from '@coaching/types';
import { courses } from './academics';
import { students } from './admissions';
import { users } from './auth';
import { createdAt, day, id, jsonText, paise, ref, ts, updatedAt } from './columns';

const MODES = ['cash', 'upi', 'card', 'cheque', 'bank_transfer', 'online'] as const;

/** A reusable fee structure, e.g. "JEE two-year, 4 instalments". Amounts exclude GST. */
export const feePlans = mysqlTable('fee_plans', {
  id: id(),
  name: varchar('name', { length: 120 }).notNull(),
  courseId: ref('course_id').references(() => courses.id, { onDelete: 'set null' }),
  description: varchar('description', { length: 500 }),
  isActive: boolean('is_active').notNull().default(true),
  instalments:
    jsonText<Array<{ label: string; dueOn: string; amount: number }>>('instalments').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** A plan given to one student, with any discount and the GST rate of the day. */
export const studentFees = mysqlTable(
  'student_fees',
  {
    id: id(),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'cascade' }),
    planId: ref('plan_id').references(() => feePlans.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 120 }).notNull(),
    gross: paise('gross').notNull(),
    discount: paise('discount').notNull().default(0),
    discountReason: varchar('discount_reason', { length: 200 }),
    gstRate: decimal('gst_rate', { precision: 5, scale: 2, mode: 'number' }).notNull(),
    interState: boolean('inter_state').notNull().default(false),
    status: mysqlEnum('status', ['active', 'cancelled']).notNull().default('active'),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('student_fees_student_idx').on(t.studentId)],
);

export const feeInstalments = mysqlTable(
  'fee_instalments',
  {
    id: id(),
    studentFeeId: ref('student_fee_id')
      .notNull()
      .references(() => studentFees.id, { onDelete: 'cascade' }),
    seq: int('seq').notNull(),
    label: varchar('label', { length: 60 }).notNull(),
    dueOn: day('due_on').notNull(),
    taxable: paise('taxable').notNull(),
    gst: paise('gst').notNull(),
    total: paise('total').notNull(),
    paid: paise('paid').notNull().default(0),
    waived: boolean('waived').notNull().default(false),
  },
  (t) => [
    uniqueIndex('fee_instalments_seq_uq').on(t.studentFeeId, t.seq),
    index('fee_instalments_due_idx').on(t.dueOn),
  ],
);

export const payments = mysqlTable(
  'payments',
  {
    id: id(),
    studentId: ref('student_id')
      .notNull()
      .references(() => students.id, { onDelete: 'restrict' }),
    studentFeeId: ref('student_fee_id')
      .notNull()
      .references(() => studentFees.id, { onDelete: 'restrict' }),
    amount: paise('amount').notNull(),
    mode: mysqlEnum('mode', MODES).notNull(),
    reference: varchar('reference', { length: 80 }),
    notes: varchar('notes', { length: 300 }),
    receivedOn: day('received_on').notNull(),
    status: mysqlEnum('status', ['pending', 'success', 'failed', 'void']).notNull(),
    voidReason: varchar('void_reason', { length: 200 }),
    receivedBy: ref('received_by').references(() => users.id, { onDelete: 'set null' }),
    gatewayOrderId: varchar('gateway_order_id', { length: 64 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 64 }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('payments_student_idx').on(t.studentId),
    index('payments_received_idx').on(t.receivedOn),
    uniqueIndex('payments_order_uq').on(t.gatewayOrderId),
  ],
);

/** Which instalments a payment paid. */
export const paymentAllocations = mysqlTable(
  'payment_allocations',
  {
    id: id(),
    paymentId: ref('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'cascade' }),
    instalmentId: ref('instalment_id')
      .notNull()
      .references(() => feeInstalments.id, { onDelete: 'cascade' }),
    amount: paise('amount').notNull(),
  },
  (t) => [index('payment_allocations_payment_idx').on(t.paymentId)],
);

/**
 * One tax receipt per successful payment. The printed content is frozen in `snapshot`, so
 * later changes to the institute's details or the student's name don't alter old receipts.
 */
export const receipts = mysqlTable(
  'receipts',
  {
    id: id(),
    receiptNo: varchar('receipt_no', { length: 40 }).notNull(),
    paymentId: ref('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    issuedOn: day('issued_on').notNull(),
    taxable: paise('taxable').notNull(),
    cgst: paise('cgst').notNull(),
    sgst: paise('sgst').notNull(),
    igst: paise('igst').notNull(),
    total: paise('total').notNull(),
    snapshot: jsonText<Omit<Receipt, 'id' | 'cancelled'>>('snapshot').notNull(),
    cancelledAt: ts('cancelled_at'),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('receipts_no_uq').on(t.receiptNo),
    uniqueIndex('receipts_payment_uq').on(t.paymentId),
    index('receipts_issued_idx').on(t.issuedOn),
  ],
);

export const refunds = mysqlTable(
  'refunds',
  {
    id: id(),
    paymentId: ref('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    amount: paise('amount').notNull(),
    reason: varchar('reason', { length: 300 }).notNull(),
    status: mysqlEnum('status', ['requested', 'approved', 'rejected'])
      .notNull()
      .default('requested'),
    creditNoteNo: varchar('credit_note_no', { length: 40 }),
    requestedBy: ref('requested_by').references(() => users.id, { onDelete: 'set null' }),
    decidedBy: ref('decided_by').references(() => users.id, { onDelete: 'set null' }),
    decidedAt: ts('decided_at'),
    mode: mysqlEnum('mode', MODES),
    reference: varchar('reference', { length: 80 }),
    note: text('note'),
    createdAt: createdAt(),
  },
  (t) => [
    index('refunds_payment_idx').on(t.paymentId),
    uniqueIndex('refunds_cn_uq').on(t.creditNoteNo),
  ],
);
