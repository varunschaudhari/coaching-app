import { z } from 'zod';
import { idSchema } from './common';
import {
  DIFFICULTIES,
  OPTION_KEYS,
  QUESTION_TYPES,
  answerSchema,
  type Answer,
  type Difficulty,
  type OptionKey,
  type Question,
  type QuestionBody,
  type QuestionType,
} from './exams';

// ---------------- Paper generator ----------------

export const paperRuleSchema = z.object({
  subjectId: idSchema,
  /** Empty means any chapter of the subject. */
  chapterIds: z.array(idSchema).max(60).default([]),
  count: z.coerce.number().int().min(1).max(200),
  types: z.array(z.enum(QUESTION_TYPES)).max(4).default([]),
  /** Percent of easy, medium and hard; they need not add up to 100 exactly. */
  mix: z
    .object({
      easy: z.coerce.number().min(0).max(100),
      medium: z.coerce.number().min(0).max(100),
      hard: z.coerce.number().min(0).max(100),
    })
    .default({ easy: 30, medium: 50, hard: 20 }),
});
export type PaperRule = z.output<typeof paperRuleSchema>;

export const paperBlueprintSchema = z.object({
  rules: z.array(paperRuleSchema).min(1, 'Add at least one subject').max(10),
  /** Skip questions used in a test in the last N days (0 to allow any). */
  avoidUsedDays: z.coerce.number().int().min(0).max(730).default(60),
  /** Only questions whose source contains this, such as "JEE Main 2023". */
  source: z.string().trim().max(120).optional(),
  /** Only previous-year questions (those with a source set). */
  previousYearOnly: z.boolean().default(false),
  /** The same seed and bank give the same paper; a new seed reshuffles. */
  seed: z.coerce
    .number()
    .int()
    .min(0)
    .max(2 ** 31)
    .optional(),
});
export type PaperBlueprint = z.input<typeof paperBlueprintSchema>;
export type PaperBlueprintInput = z.output<typeof paperBlueprintSchema>;

export interface PoolQuestion {
  id: number;
  subjectId: number;
  chapterId: number | null;
  type: QuestionType;
  difficulty: Difficulty;
}

export interface PaperShortfall {
  subjectId: number;
  wanted: number;
  found: number;
}

/** A small seeded random generator, so a paper can be regenerated the same way. */
export function seededRandom(seed: number) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled<T>(items: T[], rand: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Splits a count by percentages, largest remainders first, so the parts add up to the count. */
export function splitCount(count: number, weights: Record<Difficulty, number>) {
  const total = DIFFICULTIES.reduce((n, d) => n + weights[d], 0);
  if (total <= 0) return { easy: 0, medium: count, hard: 0 } as Record<Difficulty, number>;
  const raw = DIFFICULTIES.map((d) => ({ d, x: (count * weights[d]) / total }));
  const out = Object.fromEntries(raw.map((r) => [r.d, Math.floor(r.x)])) as Record<
    Difficulty,
    number
  >;
  let left = count - DIFFICULTIES.reduce((n, d) => n + out[d], 0);
  for (const r of raw.slice().sort((a, b) => b.x - Math.floor(b.x) - (a.x - Math.floor(a.x)))) {
    if (left <= 0) break;
    out[r.d] += 1;
    left -= 1;
  }
  return out;
}

/**
 * Picks questions for each rule: the difficulty mix first, spread across chapters in turn
 * so one chapter does not take the paper, then any difficulty to make up the count.
 */
export function pickQuestions(
  pool: PoolQuestion[],
  rules: PaperRule[],
  seed: number,
): { ids: number[]; shortfalls: PaperShortfall[] } {
  const rand = seededRandom(seed);
  const used = new Set<number>();
  const ids: number[] = [];
  const shortfalls: PaperShortfall[] = [];
  for (const rule of rules) {
    const chapters = new Set(rule.chapterIds);
    const fits = shuffled(
      pool.filter(
        (q) =>
          q.subjectId === rule.subjectId &&
          (!chapters.size || (q.chapterId !== null && chapters.has(q.chapterId))) &&
          (!rule.types.length || rule.types.includes(q.type)),
      ),
      rand,
    );
    const take = (want: number, accept: (q: PoolQuestion) => boolean) => {
      const byChapter = new Map<number | null, PoolQuestion[]>();
      for (const q of fits) {
        if (used.has(q.id) || !accept(q)) continue;
        const list = byChapter.get(q.chapterId) ?? [];
        list.push(q);
        byChapter.set(q.chapterId, list);
      }
      const queues = shuffled([...byChapter.values()], rand);
      const got: number[] = [];
      while (got.length < want && queues.some((q) => q.length)) {
        for (const queue of queues) {
          const q = queue.shift();
          if (!q) continue;
          used.add(q.id);
          got.push(q.id);
          if (got.length === want) break;
        }
      }
      return got;
    };
    const split = splitCount(rule.count, rule.mix);
    const picked: number[] = [];
    for (const d of DIFFICULTIES) picked.push(...take(split[d], (q) => q.difficulty === d));
    if (picked.length < rule.count) picked.push(...take(rule.count - picked.length, () => true));
    // Easy first within a subject, the way papers are usually laid out.
    const order: Record<Difficulty, number> = { easy: 0, medium: 1, hard: 2 };
    const byId = new Map(fits.map((q) => [q.id, q]));
    picked.sort((a, b) => order[byId.get(a)!.difficulty] - order[byId.get(b)!.difficulty]);
    ids.push(...picked);
    if (picked.length < rule.count) {
      shortfalls.push({ subjectId: rule.subjectId, wanted: rule.count, found: picked.length });
    }
  }
  return { ids, shortfalls };
}

export interface GeneratedPaper {
  seed: number;
  questions: Question[];
  shortfalls: Array<PaperShortfall & { subjectName: string }>;
  totalMarks: number;
}

export interface QuestionSource {
  source: string;
  count: number;
  subjects: string[];
}

// ---------------- Bulk import ----------------

/** Reads CSV as Excel and Google Sheets write it: quoted fields, "" for a quote, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

export const IMPORT_COLUMNS = [
  'subject',
  'chapter',
  'topic',
  'type',
  'difficulty',
  'question',
  'option_a',
  'option_b',
  'option_c',
  'option_d',
  'option_e',
  'option_f',
  'answer',
  'tolerance',
  'solution',
  'marks',
  'negative',
  'tags',
  'source',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];

export const IMPORT_TEMPLATE = [
  IMPORT_COLUMNS.join(','),
  'Physics,Kinematics,,single,easy,"A body starts from rest with $a = 2\\,m/s^2$. Its speed after 5 s is",5 m/s,10 m/s,20 m/s,25 m/s,,,B,,$v = at = 10$,4,1,motion,JEE Main 2023',
  'Chemistry,Mole Concept,,numeric,medium,Moles in 36 g of water?,,,,,,,2,0.01,36/18 = 2,4,0,,',
].join('\n');

export const importBodySchema = z.object({
  csv: z.string().min(1, 'Paste or upload the CSV').max(2_000_000),
  dryRun: z.boolean().default(true),
});

export interface ImportLookups {
  subjects: Array<{ id: number; name: string; code?: string | null }>;
  chapters: Array<{ id: number; subjectId: number; name: string }>;
  topics: Array<{ id: number; chapterId: number; name: string }>;
}

const TYPE_ALIASES: Record<string, QuestionType> = {
  single: 'single',
  mcq: 'single',
  scq: 'single',
  multiple: 'multiple',
  mcq_multi: 'multiple',
  msq: 'multiple',
  numeric: 'numeric',
  numerical: 'numeric',
  integer: 'numeric',
  subjective: 'subjective',
  long: 'subjective',
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** Turns one CSV row into a question body, or says what is wrong with it. */
export function importRow(
  header: string[],
  cells: string[],
  look: ImportLookups,
): { body: QuestionBody; errors: [] } | { body: null; errors: string[] } {
  const col = (name: ImportColumn) => {
    const i = header.indexOf(name);
    return i < 0 ? '' : (cells[i] ?? '').trim();
  };
  const errors: string[] = [];
  const subject = look.subjects.find(
    (s) =>
      norm(s.name) === norm(col('subject')) || (s.code && norm(s.code) === norm(col('subject'))),
  );
  if (!subject) errors.push(`Subject "${col('subject')}" is not set up`);
  const chapter = col('chapter')
    ? look.chapters.find(
        (c) => c.subjectId === subject?.id && norm(c.name) === norm(col('chapter')),
      )
    : undefined;
  if (subject && col('chapter') && !chapter)
    errors.push(`Chapter "${col('chapter')}" is not in ${subject.name}`);
  const topic = col('topic')
    ? look.topics.find((t) => t.chapterId === chapter?.id && norm(t.name) === norm(col('topic')))
    : undefined;
  if (chapter && col('topic') && !topic)
    errors.push(`Topic "${col('topic')}" is not in ${chapter.name}`);
  const type = TYPE_ALIASES[norm(col('type')).replace(/[\s-]/g, '_')];
  if (!type) errors.push(`Type "${col('type')}" should be single, multiple, numeric or subjective`);
  const difficulty = (norm(col('difficulty')) || 'medium') as Difficulty;
  if (!DIFFICULTIES.includes(difficulty)) errors.push(`Difficulty should be easy, medium or hard`);
  if (!col('question')) errors.push('The question is empty');

  const options = OPTION_KEYS.map((key) => ({
    key,
    text: col(`option_${key.toLowerCase()}` as ImportColumn),
  })).filter((o) => o.text);
  const answer = col('answer');
  let correct: OptionKey[] = [];
  let numericAnswer: number | null = null;
  if (type === 'single' || type === 'multiple') {
    correct = answer
      .toUpperCase()
      .split(/[\s,;/&]+/)
      .filter(Boolean) as OptionKey[];
    if (correct.some((k) => !OPTION_KEYS.includes(k)))
      errors.push(`Answer "${answer}" should be option letters, like B or A,C`);
  } else if (type === 'numeric') {
    numericAnswer = answer === '' ? NaN : Number(answer);
    if (!Number.isFinite(numericAnswer)) errors.push(`Answer "${answer}" should be a number`);
  }
  const num = (name: ImportColumn, fallback: number) => {
    const v = col(name);
    if (v === '') return fallback;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) {
      errors.push(`${name} "${v}" should be a number`);
      return fallback;
    }
    return n;
  };
  const body: QuestionBody = {
    subjectId: subject?.id ?? 0,
    chapterId: chapter?.id ?? null,
    topicId: topic?.id ?? null,
    type: type ?? 'single',
    difficulty,
    text: col('question'),
    options,
    correct,
    numericAnswer,
    tolerance: num('tolerance', 0),
    solution: col('solution') || null,
    marks: num('marks', 4),
    negative: num('negative', type === 'numeric' || type === 'subjective' ? 0 : 1),
    tags: col('tags')
      .split(/[;,|]/)
      .map((t) => t.trim())
      .filter(Boolean),
    source: col('source') || null,
  };
  return errors.length ? { body: null, errors } : { body, errors: [] };
}

export interface ImportRowResult {
  row: number;
  ok: boolean;
  errors: string[];
  preview: { subject: string; chapter: string | null; type: string; text: string } | null;
  duplicateOf: number | null;
}

export interface ImportResult {
  rows: ImportRowResult[];
  valid: number;
  invalid: number;
  duplicates: number;
  created: number;
}

// ---------------- Chapter analytics ----------------

export interface ChapterStat {
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  chapterId: number | null;
  chapterName: string;
  attempted: number;
  correct: number;
  /** Percent correct of attempted, null with no attempts. */
  accuracy: number | null;
  weak: boolean;
}

/** A chapter is weak with enough answers to judge and accuracy under the line. */
export const WEAK_MIN_ATTEMPTS = 5;
export const WEAK_BELOW_PERCENT = 60;

export function chapterStats(
  outcomes: Array<{
    subjectId: number;
    subjectName: string;
    subjectColor: string | null;
    chapterId: number | null;
    chapterName: string | null;
    correct: boolean;
  }>,
): ChapterStat[] {
  const m = new Map<string, ChapterStat>();
  for (const o of outcomes) {
    const key = `${o.subjectId}:${o.chapterId ?? 0}`;
    const s = m.get(key) ?? {
      subjectId: o.subjectId,
      subjectName: o.subjectName,
      subjectColor: o.subjectColor,
      chapterId: o.chapterId,
      chapterName: o.chapterName ?? 'No chapter',
      attempted: 0,
      correct: 0,
      accuracy: null,
      weak: false,
    };
    s.attempted += 1;
    if (o.correct) s.correct += 1;
    m.set(key, s);
  }
  return [...m.values()]
    .map((s) => {
      const accuracy = s.attempted ? Math.round((s.correct / s.attempted) * 1000) / 10 : null;
      return {
        ...s,
        accuracy,
        weak:
          s.attempted >= WEAK_MIN_ATTEMPTS && accuracy !== null && accuracy < WEAK_BELOW_PERCENT,
      };
    })
    .sort(
      (a, b) =>
        a.subjectName.localeCompare(b.subjectName) ||
        (a.accuracy ?? 101) - (b.accuracy ?? 101) ||
        a.chapterName.localeCompare(b.chapterName),
    );
}

export interface StudentChapters {
  studentId: number;
  chapters: ChapterStat[];
  weak: ChapterStat[];
}

export interface BatchChapterRow extends ChapterStat {
  /** Students with a weak result in this chapter. */
  weakStudents: Array<{ id: number; name: string; accuracy: number }>;
  students: number;
}

export interface BatchChapters {
  batchId: number;
  batchName: string;
  rows: BatchChapterRow[];
}

// ---------------- Practice ----------------

export const practiceStartSchema = z.object({
  studentId: idSchema.optional(),
  subjectId: idSchema,
  chapterIds: z.array(idSchema).max(20).default([]),
  count: z.coerce.number().int().min(5).max(30).default(10),
  difficulty: z.enum(DIFFICULTIES).optional(),
});
export type PracticeStart = z.input<typeof practiceStartSchema>;

export const practiceAnswerSchema = z.object({
  questionId: idSchema,
  answer: answerSchema,
});

/** A question as a student sees it while practising: no answer until they answer. */
export interface PracticeQuestion {
  id: number;
  type: QuestionType;
  difficulty: Difficulty;
  text: string;
  options: Array<{ key: OptionKey; text: string }>;
  chapterName: string | null;
  answered: PracticeFeedback | null;
}

export interface PracticeFeedback {
  answer: Answer;
  correct: boolean | null;
  correctOptions: OptionKey[];
  numericAnswer: number | null;
  solution: string | null;
}

export interface PracticeSet {
  id: number;
  studentId: number;
  subjectId: number;
  subjectName: string;
  chapterNames: string[];
  questions: PracticeQuestion[];
  answered: number;
  correct: number;
  createdAt: string;
  completedAt: string | null;
}

export interface PracticeSummary {
  id: number;
  subjectName: string;
  chapterNames: string[];
  total: number;
  answered: number;
  correct: number;
  createdAt: string;
  completedAt: string | null;
}

export interface MyPractice {
  students: Array<{
    id: number;
    name: string;
    weak: ChapterStat[];
    subjects: Array<{ id: number; name: string; color: string | null }>;
    recent: PracticeSummary[];
  }>;
}
