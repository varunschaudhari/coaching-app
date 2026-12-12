import { z } from 'zod';

/**
 * QR attendance: the teacher shows a code that changes every few seconds, and students scan it
 * (or type the six digits) in the student app. An old screenshot stops working within a minute.
 */
export const QR_PREFIX = 'CATT1';
export const QR_PERIOD_SECONDS = 20;

export const qrPayload = (sessionId: number, code: string) => `${QR_PREFIX}:${sessionId}:${code}`;

/** What a scan or a typed code says: a class and its code, or only the six digits. */
export function parseQrText(text: string): { sessionId: number | null; code: string } | null {
  const t = text.trim();
  const typed = t.replace(/\s+/g, '');
  if (/^\d{6}$/.test(typed)) return { sessionId: null, code: typed };
  const m = new RegExp(`^${QR_PREFIX}:(\\d{1,12}):(\\d{6})$`).exec(t);
  if (!m) return null;
  return { sessionId: Number(m[1]), code: m[2]! };
}

export const openQrBodySchema = z
  .object({
    /** How long scanning stays open. Default: until 10 minutes after the class ends. */
    minutes: z.number().int().min(5).max(240).optional(),
  })
  .default({});

export const closeQrBodySchema = z.object({
  /** Mark everyone who didn't scan absent (and tell their parents). */
  markAbsent: z.boolean().default(true),
});

export const qrScanBodySchema = z.object({
  text: z.string().trim().min(1).max(200),
  /** A random id the app keeps on the phone, to spot one phone scanning for two students. */
  deviceId: z.string().trim().max(64).optional(),
});

export interface QrScanRow {
  studentId: number;
  name: string;
  admissionNo: string;
  scannedAt: string;
  status: 'present' | 'late';
  /** Another student who scanned from the same phone in this class. */
  sameDeviceAs: string | null;
}

export interface QrWindowState {
  sessionId: number;
  open: boolean;
  openedAt: string | null;
  closesAt: string | null;
  closedAt: string | null;
  /** Null when scanning is closed. */
  payload: string | null;
  code: string | null;
  /** Milliseconds until the code changes. */
  refreshInMs: number;
  periodSeconds: number;
  rosterCount: number;
  scans: QrScanRow[];
}

export interface QrScanResult {
  sessionId: number;
  subjectName: string;
  batchName: string;
  date: string;
  startTime: string;
  status: 'present' | 'late';
  scannedAt: string;
  /** True when this student had already scanned for this class. */
  already: boolean;
}
