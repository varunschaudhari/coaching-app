import {
  QR_PERIOD_SECONDS,
  istDate,
  istDateTime,
  parseQrText,
  qrPayload,
  type ClassSession,
  type QrScanResult,
  type QrWindowState,
} from '@coaching/types';
import { and, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Services } from '../../core/services';
import { attendance, classSessions, qrScans, qrWindows, students } from '../../db/schema';
import { badRequest, conflict, forbidden } from '../../http';
import type { AcademicsService } from '../academics/service';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService, Marker } from '../attendance/service';

const PERIOD_MS = QR_PERIOD_SECONDS * 1000;
/** Scanning can open this long before a class starts. */
const OPEN_BEFORE_MINUTES = 15;
/** By default scanning stays open until this long after the class ends. */
const CLOSE_AFTER_END_MINUTES = 10;

/** The six digits for one 20-second step. */
export function qrCode(secret: string, sessionId: number, step: number): string {
  const mac = createHmac('sha256', secret).update(`${sessionId}:${step}`).digest();
  return String(mac.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const clock = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(11, 16);

export class QrAttendanceService {
  constructor(
    private readonly s: Services,
    private readonly academics: AcademicsService,
    private readonly admissions: AdmissionsService,
    private readonly attendance: AttendanceService,
  ) {}

  private get db() {
    return this.s.db;
  }

  private checkTeacher(session: ClassSession, who: Marker) {
    if (who.canManage) return;
    if (who.role !== 'teacher' || session.teacherId !== who.id)
      forbidden('Only the teacher of this class can show its QR code.');
  }

  private async window(sessionId: number) {
    const [w] = await this.db.select().from(qrWindows).where(eq(qrWindows.sessionId, sessionId));
    return w ?? null;
  }

  private isOpen(w: { closedAt: Date | null; closesAt: Date } | null, now = this.s.now()) {
    return !!w && !w.closedAt && w.closesAt.getTime() > now.getTime();
  }

  /** Opens scanning for a class (or opens it again), and returns what to show. */
  async open(sessionId: number, minutes: number | undefined, who: Marker): Promise<QrWindowState> {
    const session = await this.academics.getSession(sessionId);
    this.checkTeacher(session, who);
    if (session.status === 'cancelled') conflict('This class was cancelled.');
    const now = this.s.now();
    if (session.date !== istDate(now))
      badRequest('A QR code can be shown on the day of the class.');
    const start = istDateTime(session.date, session.startTime).getTime();
    const end = istDateTime(session.date, session.endTime).getTime();
    if (now.getTime() < start - OPEN_BEFORE_MINUTES * 60_000)
      badRequest(`Scanning opens ${OPEN_BEFORE_MINUTES} minutes before the class starts.`);
    const closesAt = new Date(
      minutes
        ? now.getTime() + minutes * 60_000
        : Math.max(end + CLOSE_AFTER_END_MINUTES * 60_000, now.getTime() + 15 * 60_000),
    );
    const existing = await this.window(sessionId);
    if (!this.isOpen(existing, now)) {
      const secret = randomBytes(24).toString('hex');
      await this.db
        .insert(qrWindows)
        .values({ sessionId, secret, openedBy: who.id, openedAt: now, closesAt })
        .onDuplicateKeyUpdate({
          set: { secret, openedBy: who.id, openedAt: now, closesAt, closedAt: null },
        });
    } else if (minutes) {
      await this.db.update(qrWindows).set({ closesAt }).where(eq(qrWindows.sessionId, sessionId));
    }
    return this.state(sessionId, who);
  }

  /** The code to show now, and who has scanned so far. */
  async state(sessionId: number, who: Marker): Promise<QrWindowState> {
    const session = await this.academics.getSession(sessionId);
    this.checkTeacher(session, who);
    const now = this.s.now();
    const [w, roster, scans] = await Promise.all([
      this.window(sessionId),
      this.admissions.rosterFor(session.batchId, session.date),
      this.db
        .select({
          studentId: qrScans.studentId,
          name: students.name,
          admissionNo: students.admissionNo,
          scannedAt: qrScans.scannedAt,
          status: qrScans.status,
          deviceId: qrScans.deviceId,
        })
        .from(qrScans)
        .innerJoin(students, eq(students.id, qrScans.studentId))
        .where(eq(qrScans.sessionId, sessionId))
        .orderBy(qrScans.scannedAt),
    ]);
    const open = this.isOpen(w, now);
    const step = Math.floor(now.getTime() / PERIOD_MS);
    const code = open && w ? qrCode(w.secret, sessionId, step) : null;
    const byDevice = new Map<string, string[]>();
    for (const r of scans)
      if (r.deviceId) byDevice.set(r.deviceId, [...(byDevice.get(r.deviceId) ?? []), r.name]);
    return {
      sessionId,
      open,
      openedAt: w?.openedAt.toISOString() ?? null,
      closesAt: w?.closesAt.toISOString() ?? null,
      closedAt: w?.closedAt?.toISOString() ?? null,
      payload: code ? qrPayload(sessionId, code) : null,
      code,
      refreshInMs: (step + 1) * PERIOD_MS - now.getTime(),
      periodSeconds: QR_PERIOD_SECONDS,
      rosterCount: roster.length,
      scans: scans.map((r) => ({
        studentId: r.studentId,
        name: r.name,
        admissionNo: r.admissionNo,
        scannedAt: r.scannedAt.toISOString(),
        status: r.status,
        sameDeviceAs: (r.deviceId && byDevice.get(r.deviceId)?.find((n) => n !== r.name)) || null,
      })),
    };
  }

  /**
   * A student scans the code (or types the six digits). The code from this step or the one
   * before is accepted, so a scan made just as it changes still counts.
   */
  async scan(
    user: { id: number; role: string },
    text: string,
    deviceId: string | undefined,
  ): Promise<QrScanResult> {
    if (user.role !== 'student') forbidden('Scan the class code from the student app.');
    const parsed = parseQrText(text);
    if (!parsed) badRequest("That isn't a class attendance code.");
    const [studentId] = await this.admissions.myStudentIds(user.id, user.role);
    if (!studentId) forbidden('This account is not linked to a student.');
    const now = this.s.now();

    let candidates: number[];
    if (parsed.sessionId) candidates = [parsed.sessionId];
    else {
      const batchIds = await this.admissions.myBatchIds(user.id, user.role);
      const rows = batchIds.length
        ? await this.db
            .select({ id: qrWindows.sessionId })
            .from(qrWindows)
            .innerJoin(classSessions, eq(classSessions.id, qrWindows.sessionId))
            .where(
              and(
                isNull(qrWindows.closedAt),
                gt(qrWindows.closesAt, now),
                inArray(classSessions.batchId, batchIds),
              ),
            )
        : [];
      candidates = rows.map((r) => r.id);
    }

    const step = Math.floor(now.getTime() / PERIOD_MS);
    let sessionId: number | null = null;
    for (const id of candidates) {
      const w = await this.window(id);
      if (!this.isOpen(w, now)) continue;
      if ([step, step - 1].some((st) => same(qrCode(w!.secret, id, st), parsed.code))) {
        sessionId = id;
        break;
      }
    }
    if (!sessionId)
      badRequest(
        'That code has changed or scanning has closed. Scan the code on the screen again.',
      );

    const session = await this.academics.getSession(sessionId);
    const roster = await this.admissions.rosterFor(session.batchId, session.date);
    if (!roster.some((r) => r.id === studentId)) forbidden('You are not in this class.');

    const [prev] = await this.db
      .select()
      .from(qrScans)
      .where(and(eq(qrScans.sessionId, sessionId), eq(qrScans.studentId, studentId)));
    const base = {
      sessionId,
      subjectName: session.subjectName,
      batchName: session.batchName,
      date: session.date,
      startTime: session.startTime,
    };
    if (prev)
      return {
        ...base,
        status: prev.status,
        scannedAt: prev.scannedAt.toISOString(),
        already: true,
      };

    const cfg = await this.s.settings.get('attendance');
    const lateAfter =
      istDateTime(session.date, session.startTime).getTime() + cfg.qrLateAfterMinutes * 60_000;
    const status = now.getTime() > lateAfter ? 'late' : 'present';
    await this.db.transaction(async (tx) => {
      await tx.insert(qrScans).values({
        sessionId: sessionId!,
        studentId,
        userId: user.id,
        status,
        deviceId: deviceId || null,
        scannedAt: now,
      });
      const [mark] = await tx
        .select({ status: attendance.status })
        .from(attendance)
        .where(and(eq(attendance.sessionId, sessionId!), eq(attendance.studentId, studentId)));
      // A leave the office recorded stays; anything else becomes what the scan shows.
      if (mark?.status === 'excused') return;
      await tx
        .insert(attendance)
        .values({
          sessionId: sessionId!,
          studentId,
          status,
          note: `Scanned the QR at ${clock(now)}`,
          markedBy: user.id,
        })
        .onDuplicateKeyUpdate({
          set: { status, note: `Scanned the QR at ${clock(now)}`, markedBy: user.id },
        });
    });
    return { ...base, status, scannedAt: now.toISOString(), already: false };
  }

  /**
   * Stops scanning. With markAbsent, saves the attendance sheet: students who scanned or were
   * already marked keep their mark, the rest are marked absent and their parents are told.
   */
  async close(sessionId: number, markAbsent: boolean, who: Marker) {
    const session = await this.academics.getSession(sessionId);
    this.checkTeacher(session, who);
    const now = this.s.now();
    await this.db
      .update(qrWindows)
      .set({ closedAt: now })
      .where(and(eq(qrWindows.sessionId, sessionId), isNull(qrWindows.closedAt)));
    let absent = 0;
    if (markAbsent) {
      const roster = await this.admissions.rosterFor(session.batchId, session.date);
      const marks = await this.db
        .select({
          studentId: attendance.studentId,
          status: attendance.status,
          note: attendance.note,
        })
        .from(attendance)
        .where(eq(attendance.sessionId, sessionId));
      const byStudent = new Map(marks.map((m) => [m.studentId, m]));
      const entries = roster.map((r) => {
        const m = byStudent.get(r.id);
        if (m) return { studentId: r.id, status: m.status, note: m.note };
        absent++;
        return { studentId: r.id, status: 'absent' as const, note: 'Did not scan the QR' };
      });
      if (entries.length)
        // Saved on the teacher's behalf, so the usual edit window doesn't get in the way.
        await this.attendance.mark(sessionId, { entries }, { ...who, canManage: true });
    }
    return { closed: true, markedAbsent: absent };
  }

  /** Closes scanning whose time is up, marking the rest absent if the settings say so. */
  async closeExpired(): Promise<number> {
    const now = this.s.now();
    const due = await this.db
      .select({ sessionId: qrWindows.sessionId, teacherId: classSessions.teacherId })
      .from(qrWindows)
      .innerJoin(classSessions, eq(classSessions.id, qrWindows.sessionId))
      .where(and(isNull(qrWindows.closedAt), lte(qrWindows.closesAt, now)));
    if (!due.length) return 0;
    const cfg = await this.s.settings.get('attendance');
    for (const d of due)
      await this.close(d.sessionId, cfg.qrMarkRestAbsent, {
        id: d.teacherId,
        role: 'teacher',
        canManage: true,
      });
    return due.length;
  }
}
