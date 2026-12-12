import { describe, expect, it } from 'vitest';
import {
  allocateRecovery,
  computePay,
  monthLabel,
  monthRange,
  payRuleBodySchema,
} from '../src/payroll';

const counts = { offline: 10, online: 4, offlineMinutes: 900, onlineMinutes: 240 };

describe('computePay', () => {
  it('pays a fixed month', () => {
    const r = computePay(
      {
        type: 'fixed',
        monthlyPaise: 3_000_000,
        offlineRatePaise: 0,
        onlineRatePaise: 0,
        tdsPercent: 10,
      },
      counts,
    );
    expect(r).toMatchObject({ gross: 3_000_000, tds: 300_000, available: 2_700_000 });
    expect(r.lines).toHaveLength(1);
  });

  it('pays by the lecture, online and offline at their own rates', () => {
    const r = computePay(
      {
        type: 'per_lecture',
        monthlyPaise: 0,
        offlineRatePaise: 80_000,
        onlineRatePaise: 60_000,
        tdsPercent: 0,
      },
      counts,
    );
    expect(r.lines.map((l) => [l.kind, l.quantity, l.amount])).toEqual([
      ['offline', 10, 800_000],
      ['online', 4, 240_000],
    ]);
    expect(r).toMatchObject({ gross: 1_040_000, tds: 0, available: 1_040_000 });
  });

  it('pays by the hour, rounded to the rupee', () => {
    const r = computePay(
      {
        type: 'per_hour',
        monthlyPaise: 0,
        offlineRatePaise: 55_555,
        onlineRatePaise: 0,
        tdsPercent: 10,
      },
      { offline: 1, online: 0, offlineMinutes: 50, onlineMinutes: 0 },
    );
    // 50/60 × ₹555.55 = ₹462.96, so ₹463.
    expect(r.lines[0]).toMatchObject({ quantity: 0.83, amount: 46_300 });
    expect(r.tds).toBe(4_600);
  });

  it('adds bonuses and takes deductions off before TDS', () => {
    const r = computePay(
      {
        type: 'fixed_plus_lecture',
        monthlyPaise: 1_000_000,
        offlineRatePaise: 50_000,
        onlineRatePaise: 0,
        tdsPercent: 10,
      },
      { offline: 2, online: 0, offlineMinutes: 120, onlineMinutes: 0 },
      [
        { kind: 'bonus', label: 'Bonus', amountPaise: 100_000 },
        { kind: 'deduction', label: 'Leave', amountPaise: 300_000 },
      ],
    );
    expect(r).toMatchObject({
      gross: 1_200_000,
      taxable: 900_000,
      tds: 90_000,
      available: 810_000,
    });
  });
});

describe('allocateRecovery', () => {
  const advances = [
    { id: 1, outstanding: 300_000, perMonth: 100_000 },
    { id: 2, outstanding: 50_000, perMonth: null },
  ];
  it('takes each monthly amount, oldest first', () => {
    expect(allocateRecovery(advances, 1_000_000)).toEqual([
      { advanceId: 1, amount: 100_000 },
      { advanceId: 2, amount: 50_000 },
    ]);
  });
  it('never takes more than is left to pay', () => {
    expect(allocateRecovery(advances, 120_000)).toEqual([
      { advanceId: 1, amount: 100_000 },
      { advanceId: 2, amount: 20_000 },
    ]);
    expect(allocateRecovery(advances, -5)).toEqual([]);
  });
  it('uses an override total in place of monthly amounts', () => {
    expect(allocateRecovery(advances, 1_000_000, 320_000)).toEqual([
      { advanceId: 1, amount: 300_000 },
      { advanceId: 2, amount: 20_000 },
    ]);
    expect(allocateRecovery(advances, 1_000_000, 0)).toEqual([]);
  });
});

describe('months and rules', () => {
  it('labels and bounds a month', () => {
    expect(monthLabel('2026-12')).toBe('December 2026');
    expect(monthRange('2027-02')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(monthRange('2028-02').to).toBe('2028-02-29');
  });
  it('asks for what each pay type needs', () => {
    expect(payRuleBodySchema.safeParse({ type: 'fixed' }).success).toBe(false);
    expect(payRuleBodySchema.safeParse({ type: 'per_lecture', monthlyPaise: 100 }).success).toBe(
      false,
    );
    expect(payRuleBodySchema.parse({ type: 'per_hour', onlineRatePaise: 100 })).toMatchObject({
      tdsPercent: 10,
    });
  });
});
