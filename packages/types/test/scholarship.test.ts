import { describe, expect, it } from 'vitest';
import {
  rankCandidates,
  scholarshipBodySchema,
  scholarshipDiscount,
  slabLabel,
  slugify,
} from '../src';

describe('scholarship helpers', () => {
  it('labels slabs in plain words', () => {
    expect(slabLabel({ basis: 'rank', threshold: 1, percentOff: 50 })).toBe('Rank 1');
    expect(slabLabel({ basis: 'rank', threshold: 10, percentOff: 30 })).toBe('Ranks 1 to 10');
    expect(slabLabel({ basis: 'top_percent', threshold: 5, percentOff: 50 })).toBe('Top 5%');
    expect(slabLabel({ basis: 'score_percent', threshold: 90, percentOff: 20 })).toBe(
      'Score 90% or more',
    );
  });

  it('makes a web address from a name', () => {
    expect(slugify('Talent Hunt 2027!')).toBe('talent-hunt-2027');
    expect(slugify('  NEET -- Star  ')).toBe('neet-star');
    expect(slugify('***')).toBe('scholarship-test');
  });

  it('ranks with shared ranks for ties and picks the best slab', () => {
    const slabs = [
      { basis: 'rank' as const, threshold: 1, percentOff: 50 },
      { basis: 'top_percent' as const, threshold: 50, percentOff: 25 },
      { basis: 'score_percent' as const, threshold: 40, percentOff: 10 },
    ];
    const out = rankCandidates(
      [
        { id: 1, score: 80 },
        { id: 2, score: 60 },
        { id: 3, score: 60 },
        { id: 4, score: 30 },
        { id: 5, score: 50 },
      ],
      slabs,
      100,
    );
    expect(out.map((r) => [r.id, r.rank, r.percentOff])).toEqual([
      [1, 1, 50],
      [2, 2, 25],
      [3, 2, 25],
      [5, 4, 10],
      [4, 5, null],
    ]);
    expect(out[0]!.percentile).toBe(100);
    expect(out[1]!.percentile).toBe(80);
    expect(out[4]!.percentile).toBe(20);
  });

  it('works out the discount to the rupee and never above the fee', () => {
    expect(scholarshipDiscount(10_000_000, 50)).toBe(5_000_000);
    expect(scholarshipDiscount(99_999, 33)).toBe(33_000);
    expect(scholarshipDiscount(5_000, 100)).toBe(5_000);
  });

  it('checks a test set-up', () => {
    const base = {
      name: 'Talent Hunt',
      mode: 'online',
      testDate: '2026-12-20',
      startTime: '10:00',
      endTime: '12:00',
      registrationCloses: '2026-12-18',
      questions: [{ questionId: 1 }],
    };
    expect(scholarshipBodySchema.safeParse(base).success).toBe(true);
    expect(scholarshipBodySchema.safeParse({ ...base, questions: [] }).success).toBe(false);
    expect(
      scholarshipBodySchema.safeParse({ ...base, registrationCloses: '2026-12-21' }).success,
    ).toBe(false);
    expect(scholarshipBodySchema.safeParse({ ...base, endTime: '09:00' }).success).toBe(false);
    expect(
      scholarshipBodySchema.safeParse({ ...base, mode: 'centre', questions: [], maxMarks: 100 })
        .success,
    ).toBe(false);
    expect(
      scholarshipBodySchema.safeParse({
        ...base,
        mode: 'centre',
        questions: [],
        maxMarks: 100,
        centreIds: [1],
      }).success,
    ).toBe(true);
  });
});
