import { PAY_TYPES, PAYROLL_STATUSES, type Adjustment, type PayLine } from '@coaching/types';
import {
  char,
  decimal,
  index,
  int,
  mysqlEnum,
  mysqlTable,
  primaryKey,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core';
import { users } from './auth';
import { createdAt, day, id, jsonText, paise, ref, ts, updatedAt } from './columns';

const percent = (name: string) => decimal(name, { precision: 5, scale: 2, mode: 'number' });

/** How each teacher is paid. One rule per teacher; a run copies it onto the payslip. */
export const payRules = mysqlTable('pay_rules', {
  teacherId: ref('teacher_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  type: mysqlEnum('type', PAY_TYPES).notNull(),
  monthly: paise('monthly').notNull().default(0),
  offlineRate: paise('offline_rate').notNull().default(0),
  onlineRate: paise('online_rate').notNull().default(0),
  tdsPercent: percent('tds_percent').notNull().default(10),
  notes: varchar('notes', { length: 500 }),
  updatedBy: ref('updated_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Money paid to a teacher ahead of pay, taken back from payslips. */
export const payAdvances = mysqlTable(
  'pay_advances',
  {
    id: id(),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    amount: paise('amount').notNull(),
    givenOn: day('given_on').notNull(),
    recoverPerMonth: paise('recover_per_month'),
    recovered: paise('recovered').notNull().default(0),
    note: varchar('note', { length: 255 }),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
  },
  (t) => [index('pay_advances_teacher_idx').on(t.teacherId, t.givenOn)],
);

export const payrollRuns = mysqlTable(
  'payroll_runs',
  {
    id: id(),
    month: char('month', { length: 7 }).notNull(),
    status: mysqlEnum('status', PAYROLL_STATUSES).notNull().default('draft'),
    approvedBy: ref('approved_by').references(() => users.id, { onDelete: 'set null' }),
    approvedAt: ts('approved_at'),
    paidOn: day('paid_on'),
    createdBy: ref('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('payroll_runs_month_uq').on(t.month)],
);

export const payslips = mysqlTable(
  'payslips',
  {
    id: id(),
    runId: ref('run_id')
      .notNull()
      .references(() => payrollRuns.id, { onDelete: 'cascade' }),
    teacherId: ref('teacher_id')
      .notNull()
      .references(() => users.id),
    payType: mysqlEnum('pay_type', PAY_TYPES).notNull(),
    monthly: paise('monthly').notNull(),
    offlineRate: paise('offline_rate').notNull(),
    onlineRate: paise('online_rate').notNull(),
    tdsPercent: percent('tds_percent').notNull(),
    offlineLectures: int('offline_lectures').notNull().default(0),
    onlineLectures: int('online_lectures').notNull().default(0),
    offlineMinutes: int('offline_minutes').notNull().default(0),
    onlineMinutes: int('online_minutes').notNull().default(0),
    substituteLectures: int('substitute_lectures').notNull().default(0),
    cancelledLectures: int('cancelled_lectures').notNull().default(0),
    unmarkedLectures: int('unmarked_lectures').notNull().default(0),
    adjustments: jsonText<Adjustment[]>('adjustments').notNull(),
    lines: jsonText<PayLine[]>('lines').notNull(),
    gross: paise('gross').notNull(),
    taxable: paise('taxable').notNull(),
    tds: paise('tds').notNull(),
    advanceOverride: paise('advance_override'),
    advanceRecovery: paise('advance_recovery').notNull().default(0),
    net: paise('net').notNull(),
    note: varchar('note', { length: 500 }),
    paymentMode: varchar('payment_mode', { length: 20 }),
    reference: varchar('reference', { length: 80 }),
    paidOn: day('paid_on'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('payslips_run_teacher_uq').on(t.runId, t.teacherId),
    index('payslips_teacher_idx').on(t.teacherId),
  ],
);

/** Which advances an approved payslip took money back from. */
export const payslipRecoveries = mysqlTable(
  'payslip_recoveries',
  {
    payslipId: ref('payslip_id')
      .notNull()
      .references(() => payslips.id, { onDelete: 'cascade' }),
    advanceId: ref('advance_id')
      .notNull()
      .references(() => payAdvances.id, { onDelete: 'cascade' }),
    amount: paise('amount').notNull(),
  },
  (t) => [primaryKey({ columns: [t.payslipId, t.advanceId] })],
);
