import { describe, expect, it } from 'vitest';
import {
  IMPORT_TEMPLATE,
  chapterStats,
  importRow,
  paperRuleSchema,
  parseCsv,
  pickQuestions,
  questionBodySchema,
  splitCount,
  type PoolQuestion,
} from '../src';

const pool: PoolQuestion[] = [];
let id = 1;
for (const chapterId of [10, 11, 12]) {
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    for (let i = 0; i < 4; i++) {
      pool.push({ id: id++, subjectId: 1, chapterId, type: 'single', difficulty });
    }
  }
}
pool.push({ id: 900, subjectId: 2, chapterId: 20, type: 'numeric', difficulty: 'easy' });

describe('splitCount', () => {
  it('splits by percent and always adds up', () => {
    expect(splitCount(10, { easy: 30, medium: 50, hard: 20 })).toEqual({
      easy: 3,
      medium: 5,
      hard: 2,
    });
    const odd = splitCount(7, { easy: 1, medium: 1, hard: 1 });
    expect(odd.easy + odd.medium + odd.hard).toBe(7);
    expect(splitCount(4, { easy: 0, medium: 0, hard: 0 })).toEqual({ easy: 0, medium: 4, hard: 0 });
  });
});

describe('pickQuestions', () => {
  const rule = paperRuleSchema.parse({ subjectId: 1, count: 10 });
  it('follows the difficulty mix, spreads chapters and puts easy first', () => {
    const { ids, shortfalls } = pickQuestions(pool, [rule], 42);
    expect(ids).toHaveLength(10);
    expect(new Set(ids).size).toBe(10);
    expect(shortfalls).toEqual([]);
    const qs = ids.map((i) => pool.find((q) => q.id === i)!);
    expect(qs.filter((q) => q.difficulty === 'easy')).toHaveLength(3);
    expect(qs.filter((q) => q.difficulty === 'hard')).toHaveLength(2);
    expect(qs[0]!.difficulty).toBe('easy');
    expect(qs.at(-1)!.difficulty).toBe('hard');
    expect(new Set(qs.map((q) => q.chapterId)).size).toBe(3);
  });
  it('gives the same paper for the same seed and a different one for another', () => {
    expect(pickQuestions(pool, [rule], 7).ids).toEqual(pickQuestions(pool, [rule], 7).ids);
    expect(pickQuestions(pool, [rule], 7).ids).not.toEqual(pickQuestions(pool, [rule], 8).ids);
  });
  it('keeps to the chapters and types asked for, and reports a shortfall', () => {
    const r = paperRuleSchema.parse({
      subjectId: 1,
      chapterIds: [11],
      count: 15,
      mix: { easy: 100, medium: 0, hard: 0 },
    });
    const { ids, shortfalls } = pickQuestions(pool, [r], 1);
    expect(ids).toHaveLength(12);
    expect(ids.every((i) => pool.find((q) => q.id === i)!.chapterId === 11)).toBe(true);
    expect(shortfalls).toEqual([{ subjectId: 1, wanted: 15, found: 12 }]);
    const numeric = paperRuleSchema.parse({ subjectId: 2, count: 1, types: ['numeric'] });
    expect(pickQuestions(pool, [numeric], 1).ids).toEqual([900]);
  });
  it('never uses a question twice across rules', () => {
    const ids = pickQuestions(pool, [rule, rule], 3).ids;
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('CSV import', () => {
  const look = {
    subjects: [
      { id: 1, name: 'Physics', code: 'PHY' },
      { id: 2, name: 'Chemistry', code: 'CHE' },
    ],
    chapters: [
      { id: 10, subjectId: 1, name: 'Kinematics' },
      { id: 20, subjectId: 2, name: 'Mole Concept' },
    ],
    topics: [],
  };

  it('reads quoted fields, commas and quotes inside them', () => {
    expect(parseCsv('a,"b, c","say ""hi"""\r\n\n1,2,3\n')).toEqual([
      ['a', 'b, c', 'say "hi"'],
      ['1', '2', '3'],
    ]);
    expect(parseCsv('"line\nbreak",x')).toEqual([['line\nbreak', 'x']]);
  });

  it('turns the template rows into valid questions', () => {
    const [header, ...rows] = parseCsv(IMPORT_TEMPLATE);
    expect(rows).toHaveLength(2);
    const a = importRow(header!, rows[0]!, look);
    expect(a.errors).toEqual([]);
    const q = questionBodySchema.parse(a.body);
    expect(q).toMatchObject({
      subjectId: 1,
      chapterId: 10,
      type: 'single',
      correct: ['B'],
      source: 'JEE Main 2023',
      tags: ['motion'],
    });
    expect(q.options).toHaveLength(4);
    const b = questionBodySchema.parse(importRow(header!, rows[1]!, look).body);
    expect(b).toMatchObject({ type: 'numeric', numericAnswer: 2, tolerance: 0.01, negative: 0 });
  });

  it('accepts subject codes and common type names', () => {
    const header = ['subject', 'type', 'question', 'option_a', 'option_b', 'answer'];
    const r = importRow(header, ['phy', 'MCQ', 'Pick one', 'x', 'y', 'a'], look);
    expect(r.body).toMatchObject({ subjectId: 1, type: 'single', correct: ['A'] });
  });

  it('says what is wrong with a bad row', () => {
    const header = ['subject', 'chapter', 'type', 'difficulty', 'question', 'answer'];
    const r = importRow(header, ['Biology', 'Cells', 'essay', 'tough', '', 'B'], look);
    expect(r.body).toBeNull();
    expect(r.errors).toEqual([
      'Subject "Biology" is not set up',
      'Type "essay" should be single, multiple, numeric or subjective',
      'Difficulty should be easy, medium or hard',
      'The question is empty',
    ]);
    const n = importRow(
      ['subject', 'type', 'question', 'answer'],
      ['Physics', 'numeric', 'x?', 'ten'],
      look,
    );
    expect(n.errors).toEqual(['Answer "ten" should be a number']);
    const c = importRow(
      ['subject', 'chapter', 'type', 'question'],
      ['Physics', 'Optics', 'subjective', 'Explain'],
      look,
    );
    expect(c.errors).toEqual(['Chapter "Optics" is not in Physics']);
  });
});

describe('chapterStats', () => {
  const o = (chapterId: number, correct: boolean) => ({
    subjectId: 1,
    subjectName: 'Physics',
    subjectColor: null,
    chapterId,
    chapterName: `Ch ${chapterId}`,
    correct,
  });
  it('scores each chapter and flags weak ones with enough answers', () => {
    const stats = chapterStats([
      ...Array.from({ length: 5 }, (_, i) => o(1, i < 2)),
      ...Array.from({ length: 4 }, () => o(2, false)),
      ...Array.from({ length: 6 }, (_, i) => o(3, i < 5)),
    ]);
    expect(stats.map((s) => [s.chapterId, s.accuracy, s.weak])).toEqual([
      [2, 0, false],
      [1, 40, true],
      [3, 83.3, false],
    ]);
  });
});
