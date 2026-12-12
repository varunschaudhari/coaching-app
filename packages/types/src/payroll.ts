import { z } from 'zod';
import { dateSchema, idSchema, optionalText, paiseSchema, trimmed } from './common';

/**
 * Teacher payroll. Each teacher has a pay rule; a monthly run counts the classes each one
 * actually held (completed or with attendance marked), splits them into online and offline,
 * and makes a payslip with TDS and advance recovery. The owner approves the month, and the
 * teacher sees their own payslip. Pay is shown to the owner and that teacher only.
 */

export const PAY_TYPES = ['fixed', 'per_lecture', 'per_hour', 'fixed_plus_lecture'] as const;
export type PayType = (typeof PAY_TYPES)[number];
export const PAY_TYPE_LABELS: Record<PayType, string> = {
  fixed: 'Fixed monthly',
  per_lecture: 'Per lecture',
  per_hour: 'Per hour',
  fixed_plus_lecture: 'Fixed plus per lecture',
};

/** Whether a pay type pays for each class, and by what unit. */
export const payUnit = (type: PayType): 'lecture' | 'hour' | null =>
  type === 'per_hour' ? 'hour' : type === 'fixed' ? null : 'lecture';

export const payRuleBodySchema = z
  .object({
    type: z.enum(PAY_TYPES),
    monthlyPaise: paiseSchema.default(0),
    /** Per lecture or per hour, by the pay type. */
    offlineRatePaise: paiseSchema.default(0),
    onlineRatePaise: paiseSchema.default(0),
    /** TDS on professional fees, 10% under section 194J by default. 0 for salaried staff. */
    tdsPercent: z.coerce.number().min(0).max(30).multipleOf(0.01).default(10),
    notes: optionalText(500),
  })
  .superRefine((v, ctx) => {
    if ((v.type === 'fixed' || v.type === 'fixed_plus_lecture') && !v.monthlyPaise)
      ctx.addIssue({ code: 'custom', path: ['monthlyPaise'], message: 'Enter the monthly pay' });
    if (v.type !== 'fixed' && !v.offlineRatePaise && !v.onlineRatePaise)
      ctx.addIssue({
        code: 'custom',
        path: ['offlineRatePaise'],
        message: 'Enter a rate for classes at the centre, online, or both',
      });
  });
export type PayRuleBody = z.input<typeof payRuleBodySchema>;
export type PayRuleInput = z.output<typeof payRuleBodySchema>;

export interface PayRule extends PayRuleInput {
  teacherId: number;
  updatedAt: string;
}

export interface TeacherPay {
  teacherId: number;
  name: string;
  phone: string;
  active: boolean;
  rule: PayRule | null;
  /** Advances not yet taken back from pay. */
  advanceOutstanding: number;
}

// ---------------- Advances ----------------

export const advanceBodySchema = z.object({
  teacherId: idSchema,
  amountPaise: paiseSchema.refine((n) => n > 0, 'Enter the amount'),
  givenOn: dateSchema,
  /** Taken back this much each month; empty takes it all from the next payslip. */
  recoverPerMonthPaise: paiseSchema.nullable().optional().default(null),
  note: optionalText(255),
});
export type AdvanceBody = z.input<typeof advanceBodySchema>;
export type AdvanceInput = z.output<typeof advanceBodySchema>;

export interface Advance {
  id: number;
  teacherId: number;
  teacherName: string;
  amountPaise: number;
  givenOn: string;
  recoverPerMonthPaise: number | null;
  recoveredPaise: number;
  outstandingPaise: number;
  note: string | null;
  createdAt: string;
}

// ---------------- Monthly runs ----------------

export const monthSchema = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

export const payrollRunBodySchema = z.object({ month: monthSchema });

export const PAYROLL_STATUSES = ['draft', 'approved', 'paid'] as const;
export type PayrollStatus = (typeof PAYROLL_STATUSES)[number];
export const PAYROLL_STATUS_LABELS: Record<PayrollStatus, string> = {
  draft: 'Draft',
  approved: 'Approved',
  paid: 'Paid',
};

export interface PayrollTotals {
  gross: number;
  tds: number;
  advances: number;
  net: number;
}

export interface PayrollRun extends PayrollTotals {
  id: number;
  month: string;
  status: PayrollStatus;
  teacherCount: number;
  approvedAt: string | null;
  approvedByName: string | null;
  paidOn: string | null;
  createdAt: string;
}

export const PAY_LINE_KINDS = ['basic', 'offline', 'online', 'bonus', 'deduction'] as const;
export type PayLineKind = (typeof PAY_LINE_KINDS)[number];

export interface PayLine {
  kind: PayLineKind;
  label: string;
  /** Lectures or hours, for lines paid by the class. */
  quantity: number | null;
  rate: number | null;
  /** Positive; deductions are taken off. */
  amount: number;
}

export const adjustmentSchema = z.object({
  kind: z.enum(['bonus', 'deduction']),
  label: trimmed(80),
  amountPaise: paiseSchema.refine((n) => n > 0, 'Enter the amount'),
});
export type Adjustment = z.output<typeof adjustmentSchema>;

export const payslipEditSchema = z.object({
  adjustments: z.array(adjustmentSchema).max(10).default([]),
  /** Advance to take back this month; empty uses each advance's monthly amount. */
  advanceRecoveryPaise: paiseSchema.nullable().optional().default(null),
  note: optionalText(500),
});
export type PayslipEditBody = z.input<typeof payslipEditSchema>;

export const markPaidBodySchema = z.object({
  paidOn: dateSchema,
  mode: z.enum(['bank_transfer', 'upi', 'cash', 'cheque']).default('bank_transfer'),
  reference: optionalText(80),
});
export type MarkPaidBody = z.input<typeof markPaidBodySchema>;
export type MarkPaidInput = z.output<typeof markPaidBodySchema>;

export interface LectureCounts {
  offline: number;
  online: number;
  offlineMinutes: number;
  onlineMinutes: number;
  /** Of those held, classes taken for another teacher. */
  substitute: number;
  /** Not paid: cancelled classes, and classes neither completed nor marked. */
  cancelled: number;
  unmarked: number;
}

export interface Payslip extends PayrollTotals {
  id: number;
  runId: number;
  month: string;
  status: PayrollStatus;
  teacherId: number;
  teacherName: string;
  teacherPhone: string;
  payType: PayType;
  rule: Pick<PayRuleInput, 'monthlyPaise' | 'offlineRatePaise' | 'onlineRatePaise' | 'tdsPercent'>;
  lectures: LectureCounts;
  lines: PayLine[];
  adjustments: Adjustment[];
  /** Bonuses minus deductions are already in gross. */
  taxable: number;
  advanceOutstanding: number;
  advanceOverride: number | null;
  note: string | null;
  paidOn: string | null;
  paymentMode: string | null;
  reference: string | null;
}

export interface PayslipClass {
  sessionId: number;
  date: string;
  startTime: string;
  endTime: string;
  minutes: number;
  batchName: string;
  subjectName: string;
  online: boolean;
  substituteFor: string | null;
  status: 'paid' | 'cancelled' | 'unmarked';
}

export interface PayslipDetail extends Payslip {
  classes: PayslipClass[];
  institute: { name: string; address: string | null; pan: string | null };
}

export interface PayrollRunDetail extends PayrollRun {
  payslips: Payslip[];
  /** Teachers who taught this month but have no pay rule, so are left out. */
  missingRules: Array<{ teacherId: number; name: string; lectures: number }>;
}

// ---------------- The sums ----------------

const rupee = (paise: number) => Math.round(paise / 100) * 100;

/**
 * Works out a payslip's lines, gross, TDS and the money left before advances.
 * Deductions come off before TDS; amounts round to the rupee.
 */
export function computePay(
  rule: Pick<
    PayRuleInput,
    'type' | 'monthlyPaise' | 'offlineRatePaise' | 'onlineRatePaise' | 'tdsPercent'
  >,
  counts: Pick<LectureCounts, 'offline' | 'online' | 'offlineMinutes' | 'onlineMinutes'>,
  adjustments: Adjustment[] = [],
): { lines: PayLine[]; gross: number; taxable: number; tds: number; available: number } {
  const lines: PayLine[] = [];
  if (rule.type === 'fixed' || rule.type === 'fixed_plus_lecture')
    lines.push({
      kind: 'basic',
      label: 'Monthly pay',
      quantity: null,
      rate: null,
      amount: rule.monthlyPaise,
    });
  if (rule.type === 'per_lecture' || rule.type === 'fixed_plus_lecture') {
    if (counts.offline)
      lines.push({
        kind: 'offline',
        label: 'Lectures at the centre',
        quantity: counts.offline,
        rate: rule.offlineRatePaise,
        amount: counts.offline * rule.offlineRatePaise,
      });
    if (counts.online)
      lines.push({
        kind: 'online',
        label: 'Online lectures',
        quantity: counts.online,
        rate: rule.onlineRatePaise,
        amount: counts.online * rule.onlineRatePaise,
      });
  }
  if (rule.type === 'per_hour') {
    const hours = (m: number) => Math.round((m / 60) * 100) / 100;
    if (counts.offlineMinutes)
      lines.push({
        kind: 'offline',
        label: 'Hours at the centre',
        quantity: hours(counts.offlineMinutes),
        rate: rule.offlineRatePaise,
        amount: rupee((counts.offlineMinutes * rule.offlineRatePaise) / 60),
      });
    if (counts.onlineMinutes)
      lines.push({
        kind: 'online',
        label: 'Online hours',
        quantity: hours(counts.onlineMinutes),
        rate: rule.onlineRatePaise,
        amount: rupee((counts.onlineMinutes * rule.onlineRatePaise) / 60),
      });
  }
  for (const a of adjustments)
    lines.push({ kind: a.kind, label: a.label, quantity: null, rate: null, amount: a.amountPaise });
  const gross = lines.filter((l) => l.kind !== 'deduction').reduce((sum, l) => sum + l.amount, 0);
  const deductions = lines
    .filter((l) => l.kind === 'deduction')
    .reduce((sum, l) => sum + l.amount, 0);
  const taxable = Math.max(0, gross - deductions);
  const tds = rupee((taxable * rule.tdsPercent) / 100);
  return { lines, gross, taxable, tds, available: taxable - tds };
}

/**
 * How much of each advance to take back this month, oldest first: each advance's monthly
 * amount (or all of it), capped by what is left to pay. With an override, that total instead.
 */
export function allocateRecovery(
  advances: Array<{ id: number; outstanding: number; perMonth: number | null }>,
  available: number,
  override: number | null = null,
): Array<{ advanceId: number; amount: number }> {
  let left = Math.max(0, available);
  if (override !== null) left = Math.min(left, override);
  const out: Array<{ advanceId: number; amount: number }> = [];
  for (const a of advances) {
    if (left <= 0) break;
    const want =
      override !== null ? a.outstanding : Math.min(a.outstanding, a.perMonth ?? a.outstanding);
    const take = Math.min(want, left);
    if (take > 0) {
      out.push({ advanceId: a.id, amount: take });
      left -= take;
    }
  }
  return out;
}

/** "December 2026" from "2026-12". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** First and last day of a month, as YYYY-MM-DD. */
export function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
