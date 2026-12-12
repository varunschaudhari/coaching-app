import { describe, expect, it } from 'vitest';
import {
  addDays,
  addGst,
  amountInWords,
  defaultSettings,
  formatRupees,
  instituteSettingsSchema,
  isValidGstin,
  istDate,
  istDateTime,
  splitGstInclusive,
  weekdayOf,
} from '../src';

describe('addGst', () => {
  it('adds 18% on top and splits it into CGST and SGST', () => {
    expect(addGst(10_000_00, 18)).toEqual({
      taxable: 10_000_00,
      cgst: 900_00,
      sgst: 900_00,
      igst: 0,
      totalTax: 1_800_00,
      total: 11_800_00,
    });
  });

  it('puts odd paise in SGST so the halves always add up', () => {
    const g = addGst(333, 18);
    expect(g.totalTax).toBe(60);
    expect(g.cgst + g.sgst).toBe(g.totalTax);
  });

  it('charges IGST for inter-state supplies', () => {
    const g = addGst(5000_00, 18, true);
    expect(g).toMatchObject({ cgst: 0, sgst: 0, igst: 900_00, total: 5900_00 });
  });

  it('splits an amount that already includes GST', () => {
    const g = splitGstInclusive(11_800_00, 18);
    expect(g.taxable).toBe(10_000_00);
    expect(g.cgst + g.sgst).toBe(1_800_00);
  });
});

describe('helpers', () => {
  it('validates GSTINs', () => {
    expect(isValidGstin('27AAPFU0939F1ZV')).toBe(true);
    expect(isValidGstin('27AAPFU0939F1Z')).toBe(false);
  });

  it('writes amounts in Indian words', () => {
    expect(amountInWords(1_25_500_00)).toBe(
      'Rupees One Lakh Twenty Five Thousand Five Hundred Only',
    );
    expect(amountInWords(1050)).toBe('Rupees Ten and Fifty Paise Only');
  });

  it('formats rupees with Indian grouping', () => {
    expect(formatRupees(1_25_000_00)).toBe('₹1,25,000');
    expect(formatRupees(1050)).toBe('₹10.50');
  });

  it('handles IST dates', () => {
    expect(istDate(new Date('2026-12-12T20:00:00Z'))).toBe('2026-12-13');
    expect(istDateTime('2026-12-13', '09:30').toISOString()).toBe('2026-12-13T04:00:00.000Z');
    expect(weekdayOf('2026-12-13')).toBe(7);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('fills settings defaults and rejects a bad GSTIN', () => {
    expect(defaultSettings().fees.gstRatePercent).toBe(18);
    expect(instituteSettingsSchema.safeParse({ gstin: 'nope' }).success).toBe(false);
  });
});
