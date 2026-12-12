import { z } from 'zod';
import { phoneSchema } from './auth';
import { dateSchema, idSchema, optionalText, paiseSchema, timeSchema, trimmed } from './common';
import { answerSchema, type Answer, type OptionKey, type QuestionType } from './exams';

/**
 * The scholarship entrance test. New students register on a public page with a parent's
 * phone, pay an optional test fee, and sit the test online (in a window) or at a centre
 * (marks entered by staff). Results map to discount slabs, every candidate becomes an
 * enquiry, and the discount carries into the fee on admission.
 */

export const SCHOLARSHIP_MODES = ['online', 'centre'] as const;
export type ScholarshipMode = (typeof SCHOLARSHIP_MODES)[number];
export const SCHOLARSHIP_MODE_LABELS: Record<ScholarshipMode, string> = {
  online: 'Online, from home',
  centre: 'At our centre, on paper',
};

/** draft → open (public page live) → results (published, locked). */
export const SCHOLARSHIP_STATUSES = ['draft', 'open', 'results'] as const;
export type ScholarshipStatus = (typeof SCHOLARSHIP_STATUSES)[number];
export const SCHOLARSHIP_STATUS_LABELS: Record<ScholarshipStatus, string> = {
  draft: 'Draft',
  open: 'Open',
  results: 'Results out',
};

/** How a slab is earned: a rank, a top share of candidates, or a minimum score. */
export const SLAB_BASES = ['rank', 'top_percent', 'score_percent'] as const;
export type SlabBasis = (typeof SLAB_BASES)[number];
export const SLAB_BASIS_LABELS: Record<SlabBasis, string> = {
  rank: 'Rank up to',
  top_percent: 'Top % of candidates',
  score_percent: 'Score % at least',
};

export const slabInputSchema = z.object({
  basis: z.enum(SLAB_BASES),
  threshold: z.coerce.number().positive('Enter a number above 0').max(100_000),
  percentOff: z.coerce.number().int().min(1).max(100),
});
export type SlabInput = z.infer<typeof slabInputSchema>;

export interface Slab extends SlabInput {
  id: number;
  label: string;
}

export function slabLabel(s: SlabInput): string {
  const n = Number.isInteger(s.threshold) ? String(s.threshold) : s.threshold.toFixed(1);
  if (s.basis === 'rank') return s.threshold === 1 ? 'Rank 1' : `Ranks 1 to ${n}`;
  if (s.basis === 'top_percent') return `Top ${n}%`;
  return `Score ${n}% or more`;
}

const slug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and dashes')
  .min(3)
  .max(60);

export function slugify(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60)
      .replace(/-+$/, '') || 'scholarship-test'
  );
}

const marks = z.coerce.number().min(0).max(1000).multipleOf(0.01);

export const scholarshipBodySchema = z
  .object({
    name: trimmed(160),
    slug: slug.optional(),
    description: optionalText(2000),
    mode: z.enum(SCHOLARSHIP_MODES).default('online'),
    /** Classes that may register, e.g. "Class 10". Empty means any. */
    classLevels: z.array(z.string().trim().min(1).max(20)).max(12).default([]),
    /** Courses the discount applies to. Empty means any course. */
    courseIds: z.array(idSchema).max(20).default([]),
    /** Centre tests: where candidates can sit it. */
    centreIds: z.array(idSchema).max(20).default([]),
    testDate: dateSchema,
    startTime: timeSchema,
    /** Online: the last moment to start. Defaults to the start time plus the duration. */
    endTime: timeSchema.nullable().optional(),
    durationMinutes: z.coerce.number().int().min(10).max(300).default(60),
    registrationCloses: dateSchema,
    /** Excluding GST. 0 means free. */
    feePaise: paiseSchema.default(0),
    instructions: optionalText(4000),
    /** Online tests: questions from the bank, in order. */
    questions: z
      .array(
        z.object({
          questionId: idSchema,
          marks: marks.nullable().optional(),
          negative: marks.nullable().optional(),
        }),
      )
      .max(200)
      .default([]),
    /** Centre tests without bank questions: the paper's maximum marks. */
    maxMarks: marks.nullable().optional(),
    slabs: z.array(slabInputSchema).max(10).default([]),
    /** The discount can be claimed at admission until this day. */
    discountValidUntil: dateSchema.nullable().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.mode === 'online' && !v.questions.length)
      ctx.addIssue({
        code: 'custom',
        path: ['questions'],
        message: 'Add questions from the bank',
      });
    if (v.mode === 'centre' && !v.questions.length && !v.maxMarks)
      ctx.addIssue({
        code: 'custom',
        path: ['maxMarks'],
        message: 'Enter the maximum marks, or add questions from the bank',
      });
    if (v.mode === 'centre' && !v.centreIds.length)
      ctx.addIssue({ code: 'custom', path: ['centreIds'], message: 'Pick at least one centre' });
    if (v.registrationCloses > v.testDate)
      ctx.addIssue({
        code: 'custom',
        path: ['registrationCloses'],
        message: 'Registration must close on or before the test day',
      });
    if (v.endTime && v.endTime <= v.startTime)
      ctx.addIssue({ code: 'custom', path: ['endTime'], message: 'Must be after the start time' });
    if (v.discountValidUntil && v.discountValidUntil < v.testDate)
      ctx.addIssue({
        code: 'custom',
        path: ['discountValidUntil'],
        message: 'Must be after the test day',
      });
    if (new Set(v.questions.map((q) => q.questionId)).size !== v.questions.length)
      ctx.addIssue({ code: 'custom', path: ['questions'], message: 'A question is there twice' });
  });
export type ScholarshipBody = z.input<typeof scholarshipBodySchema>;

export interface Scholarship {
  id: number;
  name: string;
  slug: string;
  description: string | null;
  mode: ScholarshipMode;
  status: ScholarshipStatus;
  classLevels: string[];
  courseIds: number[];
  courseNames: string[];
  centres: Array<{ id: number; name: string }>;
  testDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  registrationCloses: string;
  feePaise: number;
  /** The fee with GST, as the candidate pays it. */
  feeTotal: number;
  gstRatePercent: number;
  instructions: string | null;
  maxMarks: number;
  questionCount: number;
  slabs: Slab[];
  discountValidUntil: string | null;
  resultsAt: string | null;
  counts: {
    registered: number;
    paid: number;
    appeared: number;
    awarded: number;
    admitted: number;
  };
}

export interface ScholarshipDetail extends Scholarship {
  questions: Array<{
    questionId: number;
    subjectName: string;
    chapterName: string | null;
    type: QuestionType;
    difficulty: string;
    text: string;
    marks: number;
    negative: number;
  }>;
}

// ---------------- Candidates ----------------

export const FEE_STATUSES = ['not_needed', 'pending', 'paid'] as const;
export type CandidateFeeStatus = (typeof FEE_STATUSES)[number];

/** Where a candidate stands, in the order they move through. */
export type CandidateStage =
  'payment_due' | 'ready' | 'in_progress' | 'submitted' | 'absent' | 'result';

export interface Candidate {
  id: number;
  scholarshipId: number;
  rollNo: string;
  studentName: string;
  parentName: string | null;
  phone: string;
  email: string | null;
  classLevel: string | null;
  school: string | null;
  centreId: number | null;
  centreName: string | null;
  enquiryId: number | null;
  studentId: number | null;
  feeStatus: CandidateFeeStatus;
  feePaid: number;
  feeReceiptNo: string | null;
  stage: CandidateStage;
  startedAt: string | null;
  submittedAt: string | null;
  absent: boolean;
  score: number | null;
  scorePercent: number | null;
  rank: number | null;
  percentile: number | null;
  percentOff: number | null;
  slabLabel: string | null;
  createdAt: string;
}

export const candidateQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  stage: z
    .enum(['payment_due', 'ready', 'in_progress', 'submitted', 'absent', 'result'])
    .optional(),
  centreId: idSchema.optional(),
  awarded: z.enum(['true', 'false']).optional(),
});

export const candidateMarksBodySchema = z.object({
  marks: z
    .array(
      z.object({
        candidateId: idSchema,
        absent: z.boolean().default(false),
        score: z.coerce.number().min(-1000).max(1000).nullable().optional(),
      }),
    )
    .min(1)
    .max(2000),
});
export type CandidateMarksBody = z.input<typeof candidateMarksBodySchema>;

export const offlineFeeBodySchema = z.object({
  mode: z.enum(['cash', 'upi', 'card', 'cheque', 'bank_transfer']).default('cash'),
  reference: optionalText(80),
});

// ---------------- Adding candidates and the test page ----------------

/**
 * Staff add each candidate; families cannot register on their own. The app makes an access code
 * for the test page, shown to staff once, which the family uses with their mobile number.
 */
export const addCandidateBodySchema = z.object({
  studentName: trimmed(120),
  parentName: trimmed(120),
  phone: phoneSchema,
  email: z
    .string()
    .trim()
    .email('Enter a valid email')
    .max(160)
    .optional()
    .nullable()
    .or(z.literal('').transform(() => null)),
  classLevel: trimmed(20),
  school: optionalText(120),
  centreId: idSchema.nullable().optional(),
});
export type AddCandidateBody = z.input<typeof addCandidateBodySchema>;

/** The access code is in this response only; it is never stored or shown again. */
export interface AddedCandidate {
  candidateId: number;
  rollNo: string;
  studentName: string;
  phone: string;
  accessCode: string;
}

export const scholarshipLoginBodySchema = z.object({
  phone: phoneSchema,
  code: z.string().trim().min(1, 'Enter the access code').max(40),
});

/** What the public page shows before anyone signs in. */
export interface PublicScholarship {
  slug: string;
  name: string;
  description: string | null;
  mode: ScholarshipMode;
  status: ScholarshipStatus;
  institute: { name: string; phone: string | null; logoUrl: string | null };
  classLevels: string[];
  courseNames: string[];
  centres: Array<{ id: number; name: string; address: string | null }>;
  testDate: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  registrationCloses: string;
  registrationOpen: boolean;
  feePaise: number;
  feeTotal: number;
  gstRatePercent: number;
  instructions: string | null;
  questionCount: number;
  maxMarks: number;
  slabs: Array<{ label: string; percentOff: number }>;
  discountValidUntil: string | null;
}

export interface CandidateSession {
  token: string;
  expiresAt: string;
  candidates: PublicCandidate[];
}

export interface PublicCandidate {
  id: number;
  rollNo: string;
  studentName: string;
  classLevel: string | null;
  centreName: string | null;
  stage: CandidateStage;
  feeStatus: CandidateFeeStatus;
  feePaid: number;
  feeReceiptNo: string | null;
  /** Online tests: whether the window is open now. */
  canStart: boolean;
  startsAt: string;
  closesAt: string;
  result: {
    score: number;
    maxMarks: number;
    scorePercent: number;
    rank: number;
    outOf: number;
    percentile: number;
    percentOff: number | null;
    slabLabel: string | null;
  } | null;
}

export interface ScholarshipPaymentOrder {
  orderId: string;
  keyId: string;
  amount: number;
  currency: 'INR';
  name: string;
  description: string;
  prefill: { name: string; contact: string };
  testMode: boolean;
}

export const scholarshipPayVerifySchema = z.object({
  orderId: z.string().min(1).max(64),
  paymentId: z.string().min(1).max(64),
  signature: z.string().min(1).max(128),
});

export interface CandidatePaperQuestion {
  questionId: number;
  order: number;
  subjectName: string;
  type: QuestionType;
  text: string;
  options: Array<{ key: OptionKey; text: string }>;
  marks: number;
  negative: number;
}

export interface CandidateAttempt {
  candidateId: number;
  name: string;
  startedAt: string;
  endsAt: string;
  submittedAt: string | null;
  instructions: string | null;
  questions: CandidatePaperQuestion[];
  answers: Record<number, Answer>;
}

export const candidateAnswersBodySchema = z.object({
  answers: z.array(z.object({ questionId: idSchema, answer: answerSchema })).max(200),
});

// ---------------- Results ----------------

export interface RankedScore {
  id: number;
  score: number;
  rank: number;
  /** Share of candidates who scored the same or less, 0–100. */
  percentile: number;
  slabIndex: number | null;
  percentOff: number | null;
}

/**
 * Ranks scores (1, 2, 2, 4 for ties), works out percentiles and the best slab each earns.
 * A rank slab needs rank ≤ threshold; a top-percent slab needs rank ≤ ceil(n × threshold%);
 * a score slab needs score ≥ threshold% of the maximum marks.
 */
export function rankCandidates(
  scores: Array<{ id: number; score: number }>,
  slabs: SlabInput[],
  maxMarks: number,
): RankedScore[] {
  const n = scores.length;
  const sorted = [...scores].sort((a, b) => b.score - a.score || a.id - b.id);
  const out: RankedScore[] = [];
  sorted.forEach((s, i) => {
    const prev = out[i - 1];
    const rank = prev && sorted[i - 1]!.score === s.score ? prev.rank : i + 1;
    const atOrBelow = scores.filter((x) => x.score <= s.score).length;
    const percentile = Math.round((atOrBelow / n) * 10000) / 100;
    const pct = maxMarks > 0 ? (s.score / maxMarks) * 100 : 0;
    let best: { index: number; off: number } | null = null;
    slabs.forEach((slab, index) => {
      const ok =
        slab.basis === 'rank'
          ? rank <= slab.threshold
          : slab.basis === 'top_percent'
            ? rank <= Math.ceil((n * slab.threshold) / 100 - 1e-9)
            : pct + 1e-9 >= slab.threshold;
      if (ok && (!best || slab.percentOff > best.off)) best = { index, off: slab.percentOff };
    });
    const b = best as { index: number; off: number } | null;
    out.push({
      id: s.id,
      score: s.score,
      rank,
      percentile,
      slabIndex: b?.index ?? null,
      percentOff: b?.off ?? null,
    });
  });
  return out;
}

export interface ScholarshipAward {
  candidateId: number;
  scholarshipId: number;
  scholarshipName: string;
  rollNo: string;
  rank: number;
  percentOff: number;
  slabLabel: string;
  courseIds: number[];
  validUntil: string | null;
  /** False when the validity date has passed. */
  valid: boolean;
  /** Suggested discount reason for the fee. */
  reason: string;
}

/** The discount on a fee for an award, rounded to the rupee. */
export function scholarshipDiscount(gross: number, percentOff: number): number {
  return Math.min(gross, Math.round((gross * percentOff) / 100 / 100) * 100);
}
