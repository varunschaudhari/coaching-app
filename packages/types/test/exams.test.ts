import { describe, expect, it } from 'vitest';
import { percentBand, questionBodySchema, rankScores, scoreAnswer, testBodySchema } from '../src';

describe('rankScores', () => {
  it('shares a rank on a tie and skips the next', () => {
    const rows = [
      { n: 'a', s: 90 },
      { n: 'b', s: 95 },
      { n: 'c', s: 90 },
      { n: 'd', s: 80 },
      { n: 'e', s: null },
    ];
    const ranks = rankScores(rows, (r) => r.s);
    expect(rows.map((r) => ranks.get(r) ?? null)).toEqual([2, 1, 2, 4, null]);
  });
});

describe('scoreAnswer', () => {
  const single = { type: 'single' as const, correct: ['B'], numericAnswer: null, tolerance: 0 };
  it('gives marks, takes negatives and ignores skipped questions', () => {
    expect(scoreAnswer(single, ['B'], 4, 1)).toEqual({ score: 4, correct: true });
    expect(scoreAnswer(single, ['A'], 4, 1)).toEqual({ score: -1, correct: false });
    expect(scoreAnswer(single, undefined, 4, 1)).toEqual({ score: 0, correct: null });
    expect(scoreAnswer(single, [], 4, 1)).toEqual({ score: 0, correct: null });
  });

  it('needs every right option for more than one correct', () => {
    const multi = {
      type: 'multiple' as const,
      correct: ['A', 'C'],
      numericAnswer: null,
      tolerance: 0,
    };
    expect(scoreAnswer(multi, ['C', 'A'], 4, 2).score).toBe(4);
    expect(scoreAnswer(multi, ['A'], 4, 2).score).toBe(-2);
  });

  it('accepts numbers within the tolerance', () => {
    const num = { type: 'numeric' as const, correct: [], numericAnswer: 9.8, tolerance: 0.1 };
    expect(scoreAnswer(num, 9.9, 4, 0).correct).toBe(true);
    expect(scoreAnswer(num, 10, 4, 0).correct).toBe(false);
  });
});

describe('question and test schemas', () => {
  it('drops options and answers that do not fit the type', () => {
    const q = questionBodySchema.parse({
      subjectId: 1,
      type: 'numeric',
      text: 'x',
      numericAnswer: '2.5',
      options: [{ key: 'A', text: 'ignored' }],
      correct: ['A'],
      tags: ['JEE', 'jee'],
    });
    expect(q).toMatchObject({ options: [], correct: [], numericAnswer: 2.5, tags: ['jee'] });
  });

  it('needs subjects for paper tests and questions and a time for online ones', () => {
    const base = { name: 'T', batchIds: [1], date: '2026-12-12' };
    expect(testBodySchema.safeParse({ ...base, mode: 'offline' }).success).toBe(false);
    expect(
      testBodySchema.safeParse({ ...base, mode: 'online', questions: [{ questionId: 1 }] }).success,
    ).toBe(false);
    expect(
      testBodySchema.safeParse({
        ...base,
        mode: 'online',
        startTime: '10:00',
        questions: [{ questionId: 1 }],
      }).success,
    ).toBe(true);
  });

  it('puts a percentage in its band', () => {
    expect(percentBand(32.9)).toBe('Below 33%');
    expect(percentBand(75)).toBe('75 to 90%');
    expect(percentBand(100)).toBe('90% and above');
  });
});
