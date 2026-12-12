import { describe, expect, it } from 'vitest';
import { assignFeeBodySchema, formatDay, spreadDiscount } from '../src';

describe('spreadDiscount', () => {
  it('splits a discount in proportion and keeps the sum exact', () => {
    expect(spreadDiscount([30_000, 30_000, 40_000], 10_000)).toEqual([27_000, 27_000, 36_000]);
    const odd = spreadDiscount([33_333, 33_333, 33_334], 1_001);
    expect(odd.reduce((a, b) => a + b, 0)).toBe(100_000 - 1_001);
  });

  it('never takes an instalment below zero', () => {
    const out = spreadDiscount([1, 1, 99_998], 99_999);
    expect(out.every((x) => x >= 0)).toBe(true);
    expect(out.reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('handles no discount and refuses one bigger than the fee', () => {
    expect(spreadDiscount([500, 500], 0)).toEqual([500, 500]);
    expect(spreadDiscount([500, 500], 1_000)).toEqual([0, 0]);
    expect(() => spreadDiscount([500], 501)).toThrow();
  });
});

describe('assigning fees', () => {
  it('needs a plan or instalments, and a reason for any discount', () => {
    expect(assignFeeBodySchema.safeParse({}).success).toBe(false);
    expect(assignFeeBodySchema.safeParse({ planId: 1, discount: 100 }).success).toBe(false);
    expect(
      assignFeeBodySchema.safeParse({ planId: 1, discount: 100, discountReason: 'Sibling' })
        .success,
    ).toBe(true);
  });
});

describe('formatDay', () => {
  it('writes dates the way people read them', () => {
    expect(formatDay('2026-12-05')).toBe('5 Dec 2026');
    expect(formatDay('2027-01-31')).toBe('31 Jan 2027');
  });
});
