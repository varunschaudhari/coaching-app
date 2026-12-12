import { z } from 'zod';
import { idSchema, optionalText, trimmed } from './common';
import type { FileRef } from './homework';

// ---------------- Doubts ----------------

export const DOUBT_STATUSES = ['open', 'answered', 'resolved'] as const;
export type DoubtStatus = (typeof DOUBT_STATUSES)[number];
export const DOUBT_STATUS_LABELS: Record<DoubtStatus, string> = {
  open: 'Waiting for an answer',
  answered: 'Answered',
  resolved: 'Resolved',
};

const doubtFiles = z.array(idSchema).max(5).default([]);

export const askDoubtBodySchema = z.object({
  /** Parents asking for a child say which one. */
  studentId: idSchema.optional(),
  subjectId: idSchema,
  chapterId: idSchema.nullable().optional(),
  text: trimmed(2000),
  fileIds: doubtFiles,
});
export type AskDoubtBody = z.input<typeof askDoubtBodySchema>;

export const doubtReplyBodySchema = z
  .object({
    body: optionalText(4000),
    /** Photos of working, or a voice note. */
    fileIds: doubtFiles,
  })
  .refine((v) => v.body || v.fileIds.length, {
    message: 'Write a reply or attach a photo or voice note',
    path: ['body'],
  });
export type DoubtReplyBody = z.input<typeof doubtReplyBodySchema>;

export const doubtQuerySchema = z.object({
  status: z.enum(DOUBT_STATUSES).optional(),
  subjectId: idSchema.optional(),
  /** mine: assigned to me or unclaimed in my batches; all: everything I may see. */
  scope: z.enum(['mine', 'all']).default('mine'),
});

export const assignDoubtBodySchema = z.object({ teacherId: idSchema.nullable() });

export const similarDoubtsBodySchema = z.object({
  subjectId: idSchema,
  chapterId: idSchema.nullable().optional(),
  text: z.string().trim().min(3).max(2000),
});

export interface DoubtMessage {
  id: number;
  authorId: number | null;
  authorName: string;
  /** staff, or the family member who wrote it. */
  fromStaff: boolean;
  body: string | null;
  files: FileRef[];
  createdAt: string;
}

export interface Doubt {
  id: number;
  studentId: number;
  studentName: string;
  batchName: string | null;
  subjectId: number;
  subjectName: string;
  subjectColor: string | null;
  chapterId: number | null;
  chapterName: string | null;
  text: string;
  status: DoubtStatus;
  assignedToId: number | null;
  assignedToName: string | null;
  createdAt: string;
  firstAnsweredAt: string | null;
  lastActivityAt: string;
  messages: number;
  hasFiles: boolean;
}

export interface DoubtDetail extends Doubt {
  thread: DoubtMessage[];
  /** Staff only: answered doubts that look like this one. */
  similar?: SimilarDoubt[];
}

export interface SimilarDoubt {
  id: number;
  text: string;
  chapterName: string | null;
  answer: string | null;
  answerHasFiles: boolean;
  answeredByName: string | null;
  score: number;
}

export interface DoubtStats {
  open: number;
  oldestOpenAt: string | null;
  teachers: Array<{
    teacherId: number;
    name: string;
    open: number;
    answered: number;
    /** Average minutes from a doubt being asked to its first answer, over the last 30 days. */
    avgFirstAnswerMinutes: number | null;
  }>;
}

export interface MyDoubts {
  students: Array<{ id: number; name: string; items: Doubt[] }>;
}

const STOP = new Set(
  (
    'the and for are but not you all any can had her was one our out has him his how its may new now ' +
    'see two who did get got let say she too use what when where which while with this that from they ' +
    'them then than there their these those have will would could should about into over also only ' +
    'very just why does doing done here please sir mam madam maam explain question doubt solve answer ' +
    'find value given hai kya kaise nahi samajh'
  ).split(' '),
);

/** The words that matter in a doubt, for matching it with ones asked before. */
export function doubtKeywords(text: string): string[] {
  const words = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => (w.length >= 3 || /\d/.test(w)) && !STOP.has(w))
    // A rough stem, so "forces" matches "force" and "moving" matches "move".
    .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s|e)$/u, '') : w));
  return [...new Set(words)];
}

/** 0 to 1: how much two doubts share in words, with a lift when they are in the same chapter. */
export function doubtSimilarity(
  a: { words: string[]; chapterId: number | null },
  b: { words: string[]; chapterId: number | null },
): number {
  if (!a.words.length || !b.words.length) return 0;
  const set = new Set(b.words);
  const shared = a.words.filter((w) => set.has(w)).length;
  const base = shared / Math.min(a.words.length, b.words.length);
  const sameChapter = a.chapterId !== null && a.chapterId === b.chapterId;
  return Math.min(1, Math.round((base * 0.85 + (sameChapter ? 0.15 : 0)) * 100) / 100);
}
