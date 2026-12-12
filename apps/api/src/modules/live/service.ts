import {
  addDays,
  istDate,
  istDateTime,
  LIVE_PROVIDER_LABELS,
  materialBodySchema,
  youtubeId,
  type ClassSession,
  type LiveAttendee,
  type LiveClassDetail,
  type LiveClassRow,
  type LiveJoin,
  type LiveLink,
  type LiveLinkInput,
} from '@coaching/types';
import { and, eq, inArray, isNotNull, or, sql } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  attendanceSheets,
  liveJoins,
  liveLinks,
  liveSessionLog,
  timetableSlots,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AcademicsService } from '../academics/service';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService } from '../attendance/service';
import type { Assigner } from '../homework/service';
import type { LibraryService } from '../library/service';

/** Classes are looked at by the background jobs for this long after they end. */
const LOOKBACK_DAYS = 2;
/** Attendance is filled from joins this long after the class ends, so late joiners count. */
const AUTO_MARK_AFTER_MINUTES = 10;

export class LiveService {
  constructor(
    private readonly s: Services,
    private readonly academics: AcademicsService,
    private readonly admissions: AdmissionsService,
    private readonly attendance: AttendanceService,
    private readonly library: LibraryService,
  ) {}

  private get db() {
    return this.s.db;
  }

  private now() {
    return this.s.now();
  }

  // ---------------- Who may change what ----------------

  private async checkSlot(slotId: number, who: Assigner) {
    const [slot] = await this.db.select().from(timetableSlots).where(eq(timetableSlots.id, slotId));
    if (!slot) notFound('Timetable slot');
    if (who.canManage || slot.teacherId === who.id) return slot;
    forbidden('Only the teacher of this class can set its meeting link.');
  }

  private async checkSession(sessionId: number, who: Assigner) {
    const session = await this.academics.getSession(sessionId);
    if (who.canManage || session.teacherId === who.id) return session;
    forbidden('Only the teacher of this class can do this.');
  }

  // ---------------- Links ----------------

  private toLink(row: typeof liveLinks.$inferSelect): LiveLink {
    return {
      provider: row.provider,
      url: row.url,
      passcode: row.passcode,
      autoAttendance: row.autoAttendance,
      scope: row.sessionId ? 'class' : 'weekly',
    };
  }

  /** The link that applies to a class: its own, or its weekly slot's. */
  async linkFor(session: Pick<ClassSession, 'id' | 'slotId'>): Promise<LiveLink | null> {
    const rows = await this.db
      .select()
      .from(liveLinks)
      .where(
        session.slotId
          ? or(eq(liveLinks.sessionId, session.id), eq(liveLinks.slotId, session.slotId))
          : eq(liveLinks.sessionId, session.id),
      );
    const own = rows.find((r) => r.sessionId === session.id);
    const weekly = rows.find((r) => r.slotId !== null && r.slotId === session.slotId);
    const row = own ?? weekly;
    return row ? this.toLink(row) : null;
  }

  async slotLink(slotId: number, who: Assigner): Promise<LiveLink | null> {
    await this.checkSlot(slotId, who);
    const [row] = await this.db.select().from(liveLinks).where(eq(liveLinks.slotId, slotId));
    return row ? this.toLink(row) : null;
  }

  async setSlotLink(slotId: number, input: LiveLinkInput, who: Assigner): Promise<LiveLink> {
    await this.checkSlot(slotId, who);
    const values = {
      provider: input.provider,
      url: input.url,
      passcode: input.passcode,
      autoAttendance: input.autoAttendance,
    };
    await this.db
      .insert(liveLinks)
      .values({ ...values, slotId, createdBy: who.id })
      .onDuplicateKeyUpdate({ set: values });
    const [row] = await this.db.select().from(liveLinks).where(eq(liveLinks.slotId, slotId));
    return this.toLink(row!);
  }

  async removeSlotLink(slotId: number, who: Assigner) {
    await this.checkSlot(slotId, who);
    await this.db.delete(liveLinks).where(eq(liveLinks.slotId, slotId));
  }

  async setSessionLink(sessionId: number, input: LiveLinkInput, who: Assigner): Promise<LiveLink> {
    const session = await this.checkSession(sessionId, who);
    if (session.status === 'cancelled') conflict('This class was cancelled.');
    const values = {
      provider: input.provider,
      url: input.url,
      passcode: input.passcode,
      autoAttendance: input.autoAttendance,
    };
    await this.db
      .insert(liveLinks)
      .values({ ...values, sessionId, createdBy: who.id })
      .onDuplicateKeyUpdate({ set: values });
    return (await this.linkFor(session))!;
  }

  async removeSessionLink(sessionId: number, who: Assigner) {
    await this.checkSession(sessionId, who);
    await this.db.delete(liveLinks).where(eq(liveLinks.sessionId, sessionId));
  }

  // ---------------- Joining ----------------

  private async windowFor(session: ClassSession) {
    const cfg = await this.s.settings.get('attendance');
    const start = istDateTime(session.date, session.startTime);
    const end = istDateTime(session.date, session.endTime);
    return {
      start,
      end,
      opensAt: new Date(start.getTime() - cfg.liveJoinMinutesBefore * 60_000),
      lateAfter: new Date(start.getTime() + cfg.liveLateAfterMinutes * 60_000),
    };
  }

  /**
   * Hands out the meeting link while the class is on (from a few minutes before) and notes who
   * joined. Teachers of the class and managers get it any time and are not logged.
   */
  async join(
    sessionId: number,
    me: { id: number; role: string; canManage: boolean },
    studentId?: number,
  ): Promise<LiveJoin> {
    const session = await this.academics.getSession(sessionId);
    const link = await this.linkFor(session);
    if (!link) notFound('Online class');
    const out = { url: link.url, passcode: link.passcode, provider: link.provider };
    if (me.canManage || (me.role === 'teacher' && session.teacherId === me.id)) return out;
    if (me.role !== 'student' && me.role !== 'parent') forbidden();
    if (session.status === 'cancelled') conflict('This class was cancelled.');

    const w = await this.windowFor(session);
    const now = this.now();
    if (now < w.opensAt) {
      const mins = Math.ceil((w.opensAt.getTime() - now.getTime()) / 60_000);
      const cfg = await this.s.settings.get('attendance');
      conflict(
        mins <= 90
          ? `Join opens ${cfg.liveJoinMinutesBefore} minutes before the class, in ${mins} minute${mins === 1 ? '' : 's'}.`
          : `This class starts at ${session.startTime} on ${session.date}.`,
      );
    }
    if (now > w.end)
      conflict('This class is over. A recording, if any, will be in Study material.');

    const roster = await this.admissions.rosterFor(session.batchId, session.date);
    const mine = await this.admissions.myStudentIds(me.id, me.role);
    const candidates = mine.filter(
      (id) => roster.some((r) => r.id === id) && (!studentId || id === studentId),
    );
    const sid = candidates[0];
    if (!sid) forbidden('This class is for another batch.');

    await this.db
      .insert(liveJoins)
      .values({ sessionId, studentId: sid, userId: me.id, firstJoinAt: now, lastJoinAt: now })
      .onDuplicateKeyUpdate({
        set: { lastJoinAt: now, joins: sql`${liveJoins.joins} + 1`, userId: me.id },
      });
    return out;
  }

  // ---------------- Reports ----------------

  async detail(sessionId: number, who: Assigner): Promise<LiveClassDetail> {
    const session = await this.checkSession(sessionId, who).catch(async (e: unknown) => {
      // Teachers of the batch (not only of this class) may look too.
      const s = await this.academics.getSession(sessionId);
      if (who.role === 'teacher') {
        const mine = await this.attendance.teacherBatchIds(who.id);
        if (mine.includes(s.batchId)) return s;
      }
      throw e;
    });
    const link = await this.linkFor(session);
    const [roster, joins, [log], w] = await Promise.all([
      this.admissions.rosterFor(session.batchId, session.date),
      this.db.select().from(liveJoins).where(eq(liveJoins.sessionId, sessionId)),
      this.db.select().from(liveSessionLog).where(eq(liveSessionLog.sessionId, sessionId)),
      this.windowFor(session),
    ]);
    const byStudent = new Map(joins.map((j) => [j.studentId, j]));
    const attendees: LiveAttendee[] = roster.map((r) => {
      const j = byStudent.get(r.id);
      return {
        studentId: r.id,
        name: r.name,
        admissionNo: r.admissionNo,
        firstJoinAt: j?.firstJoinAt.toISOString() ?? null,
        lastJoinAt: j?.lastJoinAt.toISOString() ?? null,
        joins: j?.joins ?? 0,
        late: !!j && j.firstJoinAt > w.lateAfter,
      };
    });
    attendees.sort(
      (a, b) =>
        Number(!a.firstJoinAt) - Number(!b.firstJoinAt) ||
        (a.firstJoinAt ?? '').localeCompare(b.firstJoinAt ?? '') ||
        a.name.localeCompare(b.name),
    );
    return {
      sessionId,
      link,
      attendees,
      joined: attendees.filter((a) => a.firstJoinAt).length,
      roster: roster.length,
      autoMarkedAt: log?.autoMarkedAt?.toISOString() ?? null,
      recordingMaterialId: log?.recordingMaterialId ?? null,
    };
  }

  /** Online classes in a date range, for the Live classes page. */
  async list(
    q: { from: string; to: string; batchId?: number },
    who: Assigner,
  ): Promise<LiveClassRow[]> {
    let batchIds: number[] | undefined = q.batchId ? [q.batchId] : undefined;
    if (!who.canManage) {
      const mine = await this.attendance.teacherBatchIds(who.id);
      batchIds = batchIds ? batchIds.filter((b) => mine.includes(b)) : mine;
      if (!batchIds.length) return [];
    }
    const sessions = (
      await this.academics.listSessions({ from: q.from, to: q.to, batchIds })
    ).filter((s) => s.live);
    if (!sessions.length) return [];
    const ids = sessions.map((s) => s.id);
    const [joinCounts, sheets, logs] = await Promise.all([
      this.db
        .select({ id: liveJoins.sessionId, n: sql<number>`count(*)` })
        .from(liveJoins)
        .where(inArray(liveJoins.sessionId, ids))
        .groupBy(liveJoins.sessionId),
      this.db
        .select({ id: attendanceSheets.sessionId })
        .from(attendanceSheets)
        .where(inArray(attendanceSheets.sessionId, ids)),
      this.db.select().from(liveSessionLog).where(inArray(liveSessionLog.sessionId, ids)),
    ]);
    const joined = new Map(joinCounts.map((r) => [r.id, Number(r.n)]));
    const marked = new Set(sheets.map((r) => r.id));
    const recordings = new Map(logs.map((l) => [l.sessionId, l.recordingMaterialId]));
    const rosterCache = new Map<string, number>();
    const out: LiveClassRow[] = [];
    for (const s of sessions) {
      const key = `${s.batchId}:${s.date}`;
      if (!rosterCache.has(key)) {
        rosterCache.set(key, (await this.admissions.rosterFor(s.batchId, s.date)).length);
      }
      out.push({
        sessionId: s.id,
        slotId: s.slotId,
        date: s.date,
        startTime: s.startTime,
        endTime: s.endTime,
        status: s.status,
        batchId: s.batchId,
        batchName: s.batchName,
        subjectId: s.subjectId,
        subjectName: s.subjectName,
        subjectColor: s.subjectColor,
        teacherId: s.teacherId,
        teacherName: s.teacherName,
        live: s.live!,
        joined: joined.get(s.id) ?? 0,
        roster: rosterCache.get(key) ?? 0,
        attendanceMarked: marked.has(s.id),
        recordingMaterialId: recordings.get(s.id) ?? null,
      });
    }
    return out;
  }

  // ---------------- Recording ----------------

  /** Shares the class recording (a YouTube link) with the batch, in Study material. */
  async addRecording(
    sessionId: number,
    body: { url: string; title?: string },
    who: Assigner,
  ): Promise<{ materialId: number }> {
    const session = await this.checkSession(sessionId, who);
    if (!youtubeId(body.url)) badRequest('Paste the YouTube link of the recording.');
    const start = istDateTime(session.date, session.startTime);
    const end = istDateTime(session.date, session.endTime);
    if (start > this.now()) badRequest('Add the recording after the class.');
    const input = materialBodySchema.parse({
      subjectId: session.subjectId,
      chapterId: null,
      title:
        body.title ??
        `${session.subjectName} class recording, ${session.date}${session.topicName ? `: ${session.topicName}` : ''}`,
      kind: 'video',
      batchIds: [session.batchId],
      fileIds: [],
      video: {
        provider: 'youtube',
        ref: body.url,
        durationMinutes: Math.max(1, Math.round((end.getTime() - start.getTime()) / 60_000)),
      },
      published: true,
      notify: true,
    });
    const [log] = await this.db
      .select()
      .from(liveSessionLog)
      .where(eq(liveSessionLog.sessionId, sessionId));
    const material = await this.library.save(
      input,
      // The class's own teacher may share its recording with its batch.
      { ...who, canManage: true },
      log?.recordingMaterialId ?? undefined,
    );
    await this.db
      .insert(liveSessionLog)
      .values({ sessionId, recordingMaterialId: material.id })
      .onDuplicateKeyUpdate({ set: { recordingMaterialId: material.id } });
    return { materialId: material.id };
  }

  // ---------------- Background jobs ----------------

  /** Online classes in the last few days and today whose links exist, not cancelled. */
  private async recentLiveSessions(today: string) {
    const sessions = await this.academics.listSessions({
      from: addDays(today, -LOOKBACK_DAYS),
      to: today,
    });
    return sessions.filter((s) => s.live && s.status !== 'cancelled');
  }

  /** A push to the batch a few minutes before each online class. */
  async sendReminders(): Promise<number> {
    const cfg = await this.s.settings.get('attendance');
    if (!cfg.liveReminderMinutes) return 0;
    const now = this.now();
    const today = istDate(now);
    const soon = (await this.recentLiveSessions(today)).filter((s) => {
      if (s.date !== today) return false;
      const start = istDateTime(s.date, s.startTime).getTime();
      return start > now.getTime() && start - now.getTime() <= cfg.liveReminderMinutes * 60_000;
    });
    if (!soon.length) return 0;
    const done = await this.db
      .select({ id: liveSessionLog.sessionId })
      .from(liveSessionLog)
      .where(
        and(
          inArray(
            liveSessionLog.sessionId,
            soon.map((s) => s.id),
          ),
          isNotNull(liveSessionLog.remindedAt),
        ),
      );
    const skip = new Set(done.map((d) => d.id));
    let sent = 0;
    for (const s of soon) {
      if (skip.has(s.id)) continue;
      await this.db
        .insert(liveSessionLog)
        .values({ sessionId: s.id, remindedAt: now })
        .onDuplicateKeyUpdate({ set: { remindedAt: now } });
      const userIds = await this.admissions.batchAudience(s.batchId);
      if (userIds.length) {
        await this.s.notifier.notify({
          template: 'live.starting',
          params: { subject: s.subjectName, time: s.startTime },
          userIds,
          channels: ['push'],
          source: `live:${s.id}`,
        });
        sent += 1;
      }
    }
    return sent;
  }

  /**
   * Once an online class has ended, fills its attendance from who joined: on time is present,
   * after the late margin is late, and anyone who never joined is absent. A class the teacher
   * has already marked is left alone.
   */
  async autoMark(): Promise<number> {
    const now = this.now();
    const today = istDate(now);
    const cfg = await this.s.settings.get('attendance');
    const ended = (await this.recentLiveSessions(today)).filter(
      (s) =>
        s.live?.autoAttendance &&
        istDateTime(s.date, s.endTime).getTime() + AUTO_MARK_AFTER_MINUTES * 60_000 <=
          now.getTime(),
    );
    if (!ended.length) return 0;
    const ids = ended.map((s) => s.id);
    const [checked, sheets] = await Promise.all([
      this.db
        .select({ id: liveSessionLog.sessionId })
        .from(liveSessionLog)
        .where(
          and(
            inArray(liveSessionLog.sessionId, ids),
            isNotNull(liveSessionLog.attendanceCheckedAt),
          ),
        ),
      this.db
        .select({ id: attendanceSheets.sessionId })
        .from(attendanceSheets)
        .where(inArray(attendanceSheets.sessionId, ids)),
    ]);
    const skip = new Set([...checked, ...sheets].map((r) => r.id));
    let marked = 0;
    for (const s of ended) {
      if (skip.has(s.id)) {
        await this.noteChecked(s.id, null);
        continue;
      }
      const roster = await this.admissions.rosterFor(s.batchId, s.date);
      if (!roster.length) {
        await this.noteChecked(s.id, null);
        continue;
      }
      const joins = await this.db.select().from(liveJoins).where(eq(liveJoins.sessionId, s.id));
      const byStudent = new Map(joins.map((j) => [j.studentId, j]));
      const lateAfter =
        istDateTime(s.date, s.startTime).getTime() + cfg.liveLateAfterMinutes * 60_000;
      const label = LIVE_PROVIDER_LABELS[s.live!.provider];
      await this.attendance.mark(
        s.id,
        {
          entries: roster.map((r) => {
            const j = byStudent.get(r.id);
            return {
              studentId: r.id,
              status: !j ? 'absent' : j.firstJoinAt.getTime() > lateAfter ? 'late' : 'present',
              note: j ? `Joined ${label} at ${istClock(j.firstJoinAt)}` : `Did not join ${label}`,
            };
          }),
        },
        // Marked on the teacher's behalf; managers' rights so the edit window doesn't block it.
        { id: s.teacherId, role: 'teacher', canManage: true },
      );
      await this.noteChecked(s.id, now);
      marked += 1;
    }
    return marked;
  }

  private async noteChecked(sessionId: number, autoMarkedAt: Date | null) {
    const now = this.now();
    await this.db
      .insert(liveSessionLog)
      .values({ sessionId, attendanceCheckedAt: now, autoMarkedAt })
      .onDuplicateKeyUpdate({ set: { attendanceCheckedAt: now, autoMarkedAt } });
  }
}

function istClock(d: Date): string {
  return new Date(d.getTime() + 330 * 60_000).toISOString().slice(11, 16);
}
