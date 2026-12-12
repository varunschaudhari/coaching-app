import { z } from 'zod';
import {
  dateSchema,
  idSchema,
  optionalText,
  paginationQuerySchema,
  timeSchema,
  trimmed,
} from './common';
import type { AttendanceCounts } from './attendance';

// ---------------- Question bank ----------------

export const QUESTION_TYPES = ['single', 'multiple', 'numeric', 'subjective'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];
export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  single: 'Single correct',
  multiple: 'More than one correct',
  numeric: 'Numerical answer',
  subjective: 'Written answer',
};

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};

export const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F'] as const;
export type OptionKey = (typeof OPTION_KEYS)[number];

/** Marks with up to two decimals (0.25, 0.5 and so on). */
const marksSchema = z.coerce.number().min(0).max(1000).multipleOf(0.01);

export const questionBodySchema = z
  .object({
    subjectId: idSchema,
    chapterId: idSchema.nullable().optional(),
    topicId: idSchema.nullable().optional(),
    type: z.enum(QUESTION_TYPES),
    difficulty: z.enum(DIFFICULTIES).default('medium'),
    /** Text with maths between $…$ (inline) or $$…$$ (on its own line). */
    text: trimmed(5000),
    options: z
      .array(z.object({ key: z.enum(OPTION_KEYS), text: trimmed(1000) }))
      .max(6)
      .default([]),
    correct: z.array(z.enum(OPTION_KEYS)).max(6).default([]),
    numericAnswer: z.coerce.number().nullable().optional(),
    tolerance: z.coerce.number().min(0).default(0),
    solution: optionalText(5000),
    marks: marksSchema.default(4),
    negative: marksSchema.default(1),
    tags: z.array(z.string().trim().min(1).max(30)).max(10).default([]),
    source: optionalText(120),
  })
  .superRefine((q, ctx) => {
    const choice = q.type === 'single' || q.type === 'multiple';
    if (choice) {
      if (q.options.length < 2) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Add at least two options' });
      }
      const keys = q.options.map((o) => o.key);
      if (new Set(keys).size !== keys.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['options'],
          message: 'Each option needs its own letter',
        });
      }
      if (q.correct.some((k) => !keys.includes(k))) {
        ctx.addIssue({
          code: 'custom',
          path: ['correct'],
          message: 'The answer must be one of the options',
        });
      }
      if (q.type === 'single' && q.correct.length !== 1) {
        ctx.addIssue({ code: 'custom', path: ['correct'], message: 'Pick the one correct option' });
      }
      if (q.type === 'multiple' && q.correct.length < 1) {
        ctx.addIssue({ code: 'custom', path: ['correct'], message: 'Pick the correct options' });
      }
    }
    if (q.type === 'numeric' && (q.numericAnswer === null || q.numericAnswer === undefined)) {
      ctx.addIssue({ code: 'custom', path: ['numericAnswer'], message: 'Enter the answer' });
    }
  })
  .transform((q) => {
    const choice = q.type === 'single' || q.type === 'multiple';
    return {
      ...q,
      chapterId: q.chapterId ?? null,
      topicId: q.topicId ?? null,
      options: choice ? q.options : [],
      correct: choice ? [...q.correct].sort() : [],
      numericAnswer: q.type === 'numeric' ? (q.numericAnswer ?? null) : null,
      tolerance: q.type === 'numeric' ? q.tolerance : 0,
      tags: [...new Set(q.tags.map((t) => t.toLowerCase()))],
    };
  });
export type QuestionBody = z.input<typeof questionBodySchema>;
export type QuestionInput = z.output<typeof questionBodySchema>;

export interface Question extends QuestionInput {
  id: number;
  subjectName: string;
  chapterName: string | null;
  topicName: string | null;
  active: boolean;
  createdByName: string | null;
  /** How many tests use it. */
  usedIn: number;
  createdAt: string;
}

export const questionQuerySchema = paginationQuerySchema.extend({
  subjectId: idSchema.optional(),
  chapterId: idSchema.optional(),
  topicId: idSchema.optional(),
  type: z.enum(QUESTION_TYPES).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  tag: z.string().trim().max(30).optional(),
  active: z.enum(['true', 'false']).optional(),
});
export type QuestionQuery = z.infer<typeof questionQuerySchema>;

// ---------------- Tests ----------------

export const TEST_KINDS = ['class', 'weekly', 'unit', 'mock', 'final'] as const;
export type TestKind = (typeof TEST_KINDS)[number];
export const TEST_KIND_LABELS: Record<TestKind, string> = {
  class: 'Class test',
  weekly: 'Weekly test',
  unit: 'Unit test',
  mock: 'Mock test',
  final: 'Final exam',
};

export const TEST_MODES = ['offline', 'online'] as const;
export type TestMode = (typeof TEST_MODES)[number];
export const TEST_MODE_LABELS: Record<TestMode, string> = {
  offline: 'On paper',
  online: 'Online in the app',
};

/** draft → scheduled → published. Results are visible to families once published. */
export const TEST_STATUSES = ['draft', 'scheduled', 'published'] as const;
export type TestStatus = (typeof TEST_STATUSES)[number];
export const TEST_STATUS_LABELS: Record<TestStatus, string> = {
  draft: 'Draft',
  scheduled: 'Scheduled',
  published: 'Results out',
};

export const testBodySchema = z
  .object({
    name: trimmed(160),
    kind: z.enum(TEST_KINDS).default('weekly'),
    mode: z.enum(TEST_MODES).default('offline'),
    batchIds: z.array(idSchema).min(1, 'Pick at least one batch').max(20),
    date: dateSchema,
    startTime: timeSchema.nullable().optional(),
    durationMinutes: z.coerce.number().int().min(5).max(600).default(180),
    instructions: optionalText(4000),
    /** Paper tests: the subjects and their maximum marks. Online tests take them from the questions. */
    subjects: z
      .array(z.object({ subjectId: idSchema, maxMarks: marksSchema.min(1) }))
      .max(10)
      .default([]),
    /** Online tests: the questions, in order, with optional marks that override the bank's. */
    questions: z
      .array(
        z.object({
          questionId: idSchema,
          marks: marksSchema.nullable().optional(),
          negative: marksSchema.nullable().optional(),
        }),
      )
      .max(300)
      .default([]),
    shuffle: z.boolean().default(false),
  })
  .superRefine((t, ctx) => {
    if (t.mode === 'offline' && !t.subjects.length) {
      ctx.addIssue({ code: 'custom', path: ['subjects'], message: 'Add at least one subject' });
    }
    if (t.mode === 'online' && !t.questions.length) {
      ctx.addIssue({ code: 'custom', path: ['questions'], message: 'Add questions from the bank' });
    }
    if (t.mode === 'online' && !t.startTime) {
      ctx.addIssue({
        code: 'custom',
        path: ['startTime'],
        message: 'Online tests need a start time',
      });
    }
    const subjects = t.subjects.map((s) => s.subjectId);
    if (new Set(subjects).size !== subjects.length) {
      ctx.addIssue({ code: 'custom', path: ['subjects'], message: 'A subject is listed twice' });
    }
    const qs = t.questions.map((q) => q.questionId);
    if (new Set(qs).size !== qs.length) {
      ctx.addIssue({ code: 'custom', path: ['questions'], message: 'A question is listed twice' });
    }
  })
  .transform((t) => ({ ...t, startTime: t.startTime ?? null, batchIds: [...new Set(t.batchIds)] }));
export type TestBody = z.input<typeof testBodySchema>;
export type TestInput = z.output<typeof testBodySchema>;

export interface TestSubject {
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  maxMarks: number;
}

export interface Test {
  id: number;
  name: string;
  kind: TestKind;
  mode: TestMode;
  status: TestStatus;
  date: string;
  startTime: string | null;
  durationMinutes: number;
  instructions: string | null;
  shuffle: boolean;
  batches: Array<{ id: number; name: string }>;
  subjects: TestSubject[];
  maxMarks: number;
  questionCount: number;
  /** Students in the batches. */
  candidates: number;
  /** Students with marks entered or an online attempt submitted. */
  entered: number;
  createdByName: string | null;
  publishedAt: string | null;
}

export interface TestQuestion extends Question {
  order: number;
  /** Marks for this test, which may differ from the bank's. */
  testMarks: number;
  testNegative: number;
}

export interface TestDetail extends Test {
  questions: TestQuestion[];
}

export const testQuerySchema = z.object({
  status: z.enum(TEST_STATUSES).optional(),
  batchId: idSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});

// ---------------- Marks ----------------

export const marksBodySchema = z.object({
  entries: z
    .array(
      z.object({
        studentId: idSchema,
        absent: z.boolean().default(false),
        scores: z
          .array(
            z.object({
              subjectId: idSchema,
              marks: z.coerce.number().min(-1000).max(1000).multipleOf(0.01).nullable(),
            }),
          )
          .max(10)
          .default([]),
      }),
    )
    .min(1)
    .max(1000),
});
export type MarksBody = z.input<typeof marksBodySchema>;
export type MarksInput = z.output<typeof marksBodySchema>;

export interface MarksSheet {
  test: Test;
  editable: boolean;
  rows: Array<{
    studentId: number;
    name: string;
    admissionNo: string;
    batchName: string;
    absent: boolean;
    /** Marks by subject id; null when not entered. */
    scores: Record<number, number | null>;
    /** For online tests: whether the student submitted. */
    submittedAt: string | null;
  }>;
}

// ---------------- Results ----------------

export interface ResultRow {
  studentId: number;
  name: string;
  admissionNo: string;
  batchName: string;
  absent: boolean;
  total: number | null;
  percent: number | null;
  rank: number | null;
  subjects: Record<number, { marks: number | null; rank: number | null }>;
}

export interface TestResults {
  test: Test;
  rows: ResultRow[];
  stats: {
    appeared: number;
    absent: number;
    average: number | null;
    highest: number | null;
    lowest: number | null;
    median: number | null;
    /** Students by percentage band, lowest first. */
    distribution: Array<{ label: string; count: number }>;
    bySubject: Array<TestSubject & { average: number | null; highest: number | null }>;
  };
  /** Online tests: how each question went. */
  questions: Array<{
    questionId: number;
    order: number;
    subjectName: string;
    difficulty: Difficulty;
    text: string;
    attempted: number;
    correct: number;
    /** Correct out of those who answered, rounded. */
    correctPercent: number | null;
  }>;
}

/** Competition ranking: equal totals share a rank and the next rank skips (1, 2, 2, 4). */
export function rankScores<T>(rows: T[], score: (row: T) => number | null): Map<T, number> {
  const ranked = rows.filter((r) => score(r) !== null).sort((a, b) => score(b)! - score(a)!);
  const out = new Map<T, number>();
  ranked.forEach((r, i) => {
    const prev = ranked[i - 1];
    out.set(r, prev !== undefined && score(prev) === score(r) ? out.get(prev)! : i + 1);
  });
  return out;
}

export const PERCENT_BANDS = [
  { min: 0, label: 'Below 33%' },
  { min: 33, label: '33 to 50%' },
  { min: 50, label: '50 to 75%' },
  { min: 75, label: '75 to 90%' },
  { min: 90, label: '90% and above' },
] as const;

export function percentBand(percent: number): string {
  let label: string = PERCENT_BANDS[0].label;
  for (const b of PERCENT_BANDS) if (percent >= b.min) label = b.label;
  return label;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------------- Online attempts ----------------

/** An answer as the app sends it: option letters, a number, or nothing. */
export const answerSchema = z.union([z.array(z.enum(OPTION_KEYS)).max(6), z.number(), z.null()]);
export type Answer = z.infer<typeof answerSchema>;

export const saveAnswersBodySchema = z.object({
  answers: z
    .array(z.object({ questionId: idSchema, answer: answerSchema, review: z.boolean().optional() }))
    .max(300),
});
export type SaveAnswersBody = z.input<typeof saveAnswersBodySchema>;

export interface PaperQuestion {
  questionId: number;
  order: number;
  subjectId: number;
  subjectName: string;
  type: QuestionType;
  text: string;
  options: Array<{ key: OptionKey; text: string }>;
  marks: number;
  negative: number;
}

export interface Attempt {
  id: number;
  testId: number;
  testName: string;
  startedAt: string;
  endsAt: string;
  submittedAt: string | null;
  instructions: string | null;
  questions: PaperQuestion[];
  answers: Record<number, Answer>;
  review: number[];
}

/** Marks one answer: full marks if right, minus the negative if wrong, nothing if skipped. */
export function scoreAnswer(
  q: { type: QuestionType; correct: string[]; numericAnswer: number | null; tolerance: number },
  answer: Answer | undefined,
  marks: number,
  negative: number,
): { score: number; correct: boolean | null } {
  if (answer === null || answer === undefined) return { score: 0, correct: null };
  if (q.type === 'numeric') {
    if (typeof answer !== 'number' || q.numericAnswer === null) return { score: 0, correct: null };
    const ok = Math.abs(answer - q.numericAnswer) <= q.tolerance + 1e-9;
    return { score: ok ? marks : -negative, correct: ok };
  }
  if (q.type === 'single' || q.type === 'multiple') {
    if (!Array.isArray(answer) || !answer.length) return { score: 0, correct: null };
    const given = [...new Set(answer)].sort().join(',');
    const ok = given === [...q.correct].sort().join(',');
    return { score: ok ? marks : -negative, correct: ok };
  }
  return { score: 0, correct: null };
}

// ---------------- Families and report cards ----------------

export interface StudentTestResult {
  testId: number;
  name: string;
  kind: TestKind;
  date: string;
  maxMarks: number;
  absent: boolean;
  total: number | null;
  percent: number | null;
  rank: number | null;
  /** Students ranked in the test. */
  outOf: number;
  /** Average percent of everyone who sat the test. */
  classAverage: number | null;
  subjects: Array<{
    subjectId: number;
    subjectName: string;
    marks: number | null;
    maxMarks: number;
  }>;
}

export interface MyTests {
  students: Array<{
    id: number;
    name: string;
    upcoming: Array<Test & { attemptId: number | null; submitted: boolean; open: boolean }>;
    results: StudentTestResult[];
  }>;
}

export const reportCardQuerySchema = z
  .object({ from: dateSchema.optional(), to: dateSchema.optional() })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    message: '"to" must be on or after "from"',
    path: ['to'],
  });

export interface ReportCard {
  student: {
    id: number;
    name: string;
    admissionNo: string;
    batches: string[];
    course: string | null;
    photoUrl: string | null;
  };
  from: string;
  to: string;
  tests: StudentTestResult[];
  bySubject: Array<{
    subjectId: number;
    subjectName: string;
    subjectColor: string | null;
    marks: number;
    maxMarks: number;
    percent: number | null;
    /** Percent in each test, oldest first. */
    trend: number[];
  }>;
  overall: {
    percent: number | null;
    testsTaken: number;
    testsMissed: number;
    bestRank: number | null;
    strongest: string | null;
    weakest: string | null;
  };
  attendance: AttendanceCounts;
  generatedAt: string;
}
