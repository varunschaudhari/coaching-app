/**
 * Normalises an Indian mobile number to E.164 (+91XXXXXXXXXX).
 * Accepts "9876543210", "09876543210", "919876543210" and "+91 98765-43210".
 * Returns null when the input is not a valid Indian mobile number.
 */
export function normalizeIndianMobile(input: string): string | null {
  const trimmed = input.trim();
  if (!/^\(?\+?[\d\s()-]+$/.test(trimmed)) return null;
  let digits = trimmed.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[6-9]\d{9}$/.test(digits)) return null;
  return `+91${digits}`;
}

/** "+919876543210" -> "+91 98765 43210" for display. */
export function formatIndianMobile(e164: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return m ? `+91 ${m[1]} ${m[2]}` : e164;
}

/** "+919876543210" -> "+91 ******3210", for logs. */
export function maskPhone(e164: string): string {
  return e164.length > 4 ? `${e164.slice(0, 3)} ******${e164.slice(-4)}` : '****';
}
