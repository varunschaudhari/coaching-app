import { describe, expect, it } from 'vitest';
import { centreOverviewQuerySchema, shareOf, staffCentresBodySchema } from '../src';

describe('centres', () => {
  it('works out a share to one decimal place', () => {
    expect(shareOf(1, 3)).toBe(33.3);
    expect(shareOf(5, 0)).toBe(0);
  });

  it('checks the month and the centre list', () => {
    expect(centreOverviewQuerySchema.safeParse({ month: '2026-13' }).success).toBe(false);
    expect(staffCentresBodySchema.parse({ centreIds: ['2'] })).toEqual({ centreIds: [2] });
  });
});
