import { z } from 'zod';
import { dateSchema, idSchema, optionalText, paiseSchema, trimmed } from './common';

// All amounts are integer paise. Plans and instalments are quoted excluding GST; GST is
// added per instalment when a plan is given to a student.

// ---------------- Fee plans ----------------

export const planInstalmentSchema = z.object({
  label: trimmed(60),
  dueOn: dateSchema,
  amount: paiseSchema.refine((v) => v > 0, 'Enter an amount'),
});

export const feePlanBodySchema = z.object({
  name: trimmed(120),
  courseId: idSchema.nullable().optional().default(null),
  description: optionalText(500),
  isActive: z.boolean().default(true),
  instalments: z
    .array(planInstalmentSchema)
    .min(1, 'Add at least one instalment')
    .max(24)
    .refine(
      (list) => list.every((x, i) => i === 0 || x.dueOn >= list[i - 1]!.dueOn),
      'Put instalments in date order',
    ),
});
export type FeePlanBody = z.input<typeof feePlanBodySchema>;

export interface FeePlan {
  id: number;
  name: string;
  courseId: number | null;
  courseName: string | null;
  description: string | null;
  isActive: boolean;
  /** Excluding GST. */
  total: number;
  instalments: Array<{ label: string; dueOn: string; amount: number }>;
  studentCount: number;
}

// ---------------- A student's fees ----------------

export const assignFeeBodySchema = z
  .object({
    planId: idSchema.nullable().optional().default(null),
    /** A one-off title when there is no plan, e.g. "Crash course". */
    title: optionalText(120),
    /** Used without a plan, or to override the plan's instalments for this student. */
    instalments: z.array(planInstalmentSchema).max(24).optional(),
    discount: paiseSchema.default(0),
    discountReason: optionalText(200),
    /** The student is billed from another state: IGST instead of CGST + SGST. */
    interState: z.boolean().default(false),
    notify: z.boolean().default(false),
    /** A scholarship test award this discount comes from; lifts the front desk's limit by it. */
    scholarshipCandidateId: idSchema.nullable().optional().default(null),
  })
  .refine((v) => v.planId || v.instalments?.length, {
    message: 'Pick a fee plan or enter instalments',
    path: ['planId'],
  })
  .refine((v) => !v.discount || v.discountReason, {
    message: 'Say why the discount was given',
    path: ['discountReason'],
  });
export type AssignFeeBody = z.input<typeof assignFeeBodySchema>;

export const INSTALMENT_STATUSES = ['due', 'partial', 'paid', 'waived'] as const;
export type InstalmentStatus = (typeof INSTALMENT_STATUSES)[number];

export interface FeeInstalment {
  id: number;
  seq: number;
  label: string;
  dueOn: string;
  /** Excluding GST, after the discount. */
  taxable: number;
  gst: number;
  total: number;
  paid: number;
  balance: number;
  status: InstalmentStatus;
  overdue: boolean;
}

export interface StudentFee {
  id: number;
  studentId: number;
  planId: number | null;
  title: string;
  gross: number;
  discount: number;
  discountReason: string | null;
  gstRatePercent: number;
  interState: boolean;
  status: 'active' | 'cancelled';
  total: number;
  paid: number;
  balance: number;
  createdAt: string;
  instalments: FeeInstalment[];
}

// ---------------- Payments and receipts ----------------

export const PAYMENT_MODES = ['cash', 'upi', 'card', 'cheque', 'bank_transfer', 'online'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const PAYMENT_MODE_LABELS: Record<PaymentMode, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  cheque: 'Cheque',
  bank_transfer: 'Bank transfer',
  online: 'Online (Razorpay)',
};

export const collectBodySchema = z.object({
  studentFeeId: idSchema,
  amount: paiseSchema.refine((v) => v > 0, 'Enter an amount'),
  mode: z.enum(PAYMENT_MODES).exclude(['online']),
  reference: optionalText(80),
  receivedOn: dateSchema,
  notes: optionalText(300),
  notify: z.boolean().default(true),
});
export type CollectBody = z.input<typeof collectBodySchema>;

export const PAYMENT_STATUSES = ['pending', 'success', 'failed', 'void'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export interface Payment {
  id: number;
  studentId: number;
  studentName: string;
  admissionNo: string;
  studentFeeId: number;
  feeTitle: string;
  amount: number;
  mode: PaymentMode;
  reference: string | null;
  receivedOn: string;
  status: PaymentStatus;
  receivedByName: string | null;
  receiptId: number | null;
  receiptNo: string | null;
  refunded: number;
  createdAt: string;
}

export interface Receipt {
  id: number;
  receiptNo: string;
  issuedOn: string;
  paymentId: number;
  mode: PaymentMode;
  reference: string | null;
  cancelled: boolean;
  student: { id: number; name: string; admissionNo: string; guardianName: string | null };
  feeTitle: string;
  lines: Array<{ label: string; amount: number }>;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  gstRatePercent: number;
  amountInWords: string;
  institute: {
    name: string;
    legalName: string;
    address: string;
    phone: string;
    email: string;
    gstin: string;
    pan: string;
    stateCode: string;
    state: string;
  };
  sacCode: string;
  footer: string;
}

export const voidPaymentBodySchema = z.object({ reason: trimmed(200) });

// ---------------- Refunds ----------------

export const refundRequestBodySchema = z.object({
  amount: paiseSchema.refine((v) => v > 0, 'Enter an amount'),
  reason: trimmed(300),
});
export const REFUND_STATUSES = ['requested', 'approved', 'rejected'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const refundDecisionBodySchema = z.object({
  approve: z.boolean(),
  mode: z.enum(PAYMENT_MODES).exclude(['online']).optional(),
  reference: optionalText(80),
  note: optionalText(300),
});

export interface Refund {
  id: number;
  paymentId: number;
  receiptNo: string | null;
  studentId: number;
  studentName: string;
  amount: number;
  reason: string;
  status: RefundStatus;
  creditNoteNo: string | null;
  requestedByName: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  mode: PaymentMode | null;
  reference: string | null;
  note: string | null;
  createdAt: string;
}

// ---------------- Dues and reports ----------------

export const duesQuerySchema = z.object({
  /** due = falls due within `days`; overdue = past due. */
  when: z.enum(['overdue', 'upcoming', 'all']).default('all'),
  days: z.coerce.number().int().min(1).max(120).default(30),
  batchId: idSchema.optional(),
  centreId: idSchema.optional(),
  q: z.string().trim().max(100).optional(),
});

export interface DueRow {
  instalmentId: number;
  studentFeeId: number;
  studentId: number;
  studentName: string;
  admissionNo: string;
  guardianName: string | null;
  guardianPhone: string | null;
  batches: string[];
  label: string;
  dueOn: string;
  balance: number;
  daysOverdue: number;
}

export const collectionQuerySchema = z.object({
  from: dateSchema,
  to: dateSchema,
});

export interface CollectionReport {
  from: string;
  to: string;
  collected: number;
  refunded: number;
  net: number;
  taxable: number;
  gst: number;
  byMode: Array<{ mode: PaymentMode; amount: number; count: number }>;
  byDay: Array<{ date: string; amount: number }>;
  outstanding: number;
  overdue: number;
  pendingRefunds: number;
}

export const remindBodySchema = z.object({
  instalmentIds: z.array(idSchema).min(1).max(500),
});

// ---------------- Online payments ----------------

export const onlineOrderBodySchema = z.object({
  studentFeeId: idSchema,
  /** Defaults to everything that is due now (overdue plus the next instalment). */
  amount: paiseSchema.optional(),
  /**
   * The app's own link to come back to after the hosted checkout, such as
   * coaching-parent://payment. The checkout adds ?status=paid|cancelled|failed.
   */
  returnUrl: z.string().max(200).optional(),
});

/** Links the apps may return to after paying: their own schemes, and Expo Go while developing. */
export function isAllowedReturnUrl(url: string, production: boolean): boolean {
  if (/^coaching-(student|parent|teacher):\/\/[\w\-./]*$/.test(url)) return true;
  return !production && /^exp(\+[\w-]+)?:\/\/[\w\-.:/~]*$/.test(url);
}

export interface OnlineOrder {
  paymentId: number;
  orderId: string;
  keyId: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  prefill: { name: string; contact: string };
  /** True when no Razorpay keys are set: the checkout is simulated. */
  testMode: boolean;
  /** A page on the API that runs the checkout in the phone's browser, when a returnUrl was given. */
  checkoutUrl: string | null;
}

export const onlineVerifyBodySchema = z.object({
  orderId: z.string().min(1).max(64),
  paymentId: z.string().min(1).max(64),
  signature: z.string().min(1).max(256),
});

/** What a parent or student sees. */
export interface MyFees {
  students: Array<{
    id: number;
    name: string;
    admissionNo: string;
    fees: StudentFee[];
    receipts: Array<{ id: number; receiptNo: string; issuedOn: string; total: number }>;
    dueNow: number;
  }>;
  onlineEnabled: boolean;
}

/** Splits a discount across instalments in proportion, so their sum is exact. */
export function spreadDiscount(amounts: number[], discount: number): number[] {
  const total = amounts.reduce((a, b) => a + b, 0);
  if (discount > total) throw new Error('Discount is more than the fee');
  if (!discount || !total) return [...amounts];
  let left = discount;
  const out = amounts.map((a) => {
    const take = Math.min(Math.round((a * discount) / total), left, a);
    left -= take;
    return a - take;
  });
  // Rounding can leave a few paise over; take them from the latest instalments first.
  for (let i = out.length - 1; i >= 0 && left > 0; i--) {
    const take = Math.min(out[i]!, left);
    out[i]! -= take;
    left -= take;
  }
  return out;
}
