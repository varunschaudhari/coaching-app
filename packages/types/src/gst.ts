/**
 * GST on coaching fees. The institute quotes fees excluding GST, so tax is added on top.
 * Intra-state supplies split the tax into CGST + SGST; inter-state supplies charge IGST.
 * All amounts are integer paise.
 */
export interface GstBreakup {
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  total: number;
}

export function addGst(taxable: number, ratePercent: number, interState = false): GstBreakup {
  if (!Number.isInteger(taxable) || taxable < 0) throw new Error('taxable must be paise');
  const totalTax = Math.round((taxable * ratePercent) / 100);
  if (interState) {
    return { taxable, cgst: 0, sgst: 0, igst: totalTax, totalTax, total: taxable + totalTax };
  }
  const cgst = Math.floor(totalTax / 2);
  const sgst = totalTax - cgst;
  return { taxable, cgst, sgst, igst: 0, totalTax, total: taxable + totalTax };
}

/**
 * Splits an amount that already includes GST (for example a part payment) back into
 * taxable value and tax, so each receipt shows its own breakup.
 */
export function splitGstInclusive(
  total: number,
  ratePercent: number,
  interState = false,
): GstBreakup {
  const taxable = Math.round((total * 100) / (100 + ratePercent));
  const totalTax = total - taxable;
  if (interState) return { taxable, cgst: 0, sgst: 0, igst: totalTax, totalTax, total };
  const cgst = Math.floor(totalTax / 2);
  return { taxable, cgst, sgst: totalTax - cgst, igst: 0, totalTax, total };
}

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

export function isValidGstin(gstin: string): boolean {
  return GSTIN_RE.test(gstin.toUpperCase());
}

/** The first two digits of a GSTIN are the state code (27 = Maharashtra). */
export function gstinStateCode(gstin: string): string {
  return gstin.slice(0, 2);
}

/** Indian numbering in words, for receipts ("Rupees Twelve Thousand Five Hundred Only"). */
export function amountInWords(paise: number): string {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const words = rupees === 0 ? 'Zero' : numberToWords(rupees);
  return `Rupees ${words}${p ? ` and ${numberToWords(p)} Paise` : ''} Only`;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!;
  const t = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${t} ${ONES[n % 10]}` : t;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (h) parts.push(`${ONES[h]} Hundred`);
  if (rest) parts.push(belowHundred(rest));
  return parts.join(' ');
}

function numberToWords(n: number): string {
  const parts: string[] = [];
  const crore = Math.floor(n / 1_00_00_000);
  const lakh = Math.floor((n % 1_00_00_000) / 1_00_000);
  const thousand = Math.floor((n % 1_00_000) / 1000);
  const rest = n % 1000;
  if (crore) parts.push(`${numberToWords(crore)} Crore`);
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(' ');
}
