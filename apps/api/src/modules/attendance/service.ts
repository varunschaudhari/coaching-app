import {
  addDays,
  attendanceCounts,
  formatDay,
  istDate,
  type AttendanceCounts,
  type AttendanceOverview,
  type AttendanceReport,
  type AttendanceStatus,
  type MarkAttendanceInput,
  type SessionAttendance,
  type StudentAttendance,
} from '@coaching/types';
import { and, asc, desc, eq, gte, inArray, lt, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  attendance,
  attendanceSheets,
  batches,
  batchTeachers,
  classSessions,
  demoBookings,
  enquiries,
  guardians,
  studentGuardians,
  students,
  subjects,
  users,
} from '../../db/schema';
import { badRequest, conflict, forbidden } from '../../http';
import type { AcademicsService } from '../academics/service';
import type { AdmissionsService } from '../admissions/service';

export interface Marker {
  id: number;
  role: string;
  /** Owners and coordinators (batches.manage) can mark any class at any time. */
  canManage: boolean;
}

type Counts = Omit<AttendanceCounts, 'total' | 'percent'>;
const zero = (): Counts => ({ present: 0, absent: 0, late: 0, excused: 0 });

export class AttendanceService {
  constructor(
    private readonly s: Services,
    private readonly academics: AcademicsService,
    private readonly admissions: AdmissionsService,
  ) {}

  private get db() {
    return this.s.db;
  }

  today() {
    return istDate(this.s.now());
  }

  /** Batches a teacher teaches, by assignment or by having taken a class there. */
  async teacherBatchIds(teacherId: number): Promise<number[]> {
    const [assigned, taught] = await Promise.all([
      this.db
        .selectDistinct({ id: batchTeachers.batchId })
        .from(batchTeachers)
        .where(eq(batchTeachers.teacherId, teacherId)),
      this.db
        .selectDistinct({ id: classSessions.batchId })
        .from(classSessions)
        .where(eq(classSessions.teacherId, teacherId)),
    ]);
    return [...new Set([...assigned, ...taught].map((r) => r.id))];
  }

  private async checkCanMark(
    session: { teacherId: number; batchId: number; date: string },
    who: Marker,
  ) {
    if (who.canManage) return;
    if (who.role !== 'teacher' || session.teacherId !== who.id) {
      forbidden('Only the teacher of this class can mark its attendance.');
    }
  }

  private async isEditable(date: string, who: Marker) {
    if (who.canManage) return true;
    const cfg = await this.s.settings.get('attendance');
    return date >= addDays(this.today(), -cfg.editWindowDays);
  }

  // ---------------- One class ----------------

  async getSession(sessionId: number, who: Marker): Promise<SessionAttendance> {
    const session = await this.academics.getSession(sessionId);
    await this.checkCanMark(session, who);
    const roster = await this.admissions.rosterFor(session.batchId, session.date);
    const marks = await this.db
      .select()
      .from(attendance)
      .where(eq(attendance.sessionId, sessionId));
    const byStudent = new Map(marks.map((m) => [m.studentId, m]));
    // Students marked earlier who have since left the batch stay on the sheet.
    const extra = marks
      .filter((m) => !roster.some((r) => r.id === m.studentId))
      .map((m) => m.studentId);
    const extraRows = extra.length
      ? await this.db
          .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
          .from(students)
          .where(inArray(students.id, extra))
      : [];
    const all = [...roster, ...extraRows];
    const recent = await this.percentages(
      all.map((r) => r.id),
      addDays(session.date, -30),
      addDays(session.date, -1),
    );
    const [sheet] = await this.db
      .select({ markedAt: attendanceSheets.markedAt, by: users.name })
      .from(attendanceSheets)
      .leftJoin(users, eq(users.id, attendanceSheets.markedBy))
      .where(eq(attendanceSheets.sessionId, sessionId));
    const demos = await this.db
      .select({ id: demoBookings.id, name: enquiries.studentName, status: demoBookings.status })
      .from(demoBookings)
      .innerJoin(enquiries, eq(enquiries.id, demoBookings.enquiryId))
      .where(eq(demoBookings.sessionId, sessionId));
    const counts = zero();
    for (const m of marks) counts[m.status]++;
    return {
      session,
      markedAt: sheet?.markedAt.toISOString() ?? null,
      markedByName: sheet?.by ?? null,
      editable:
        session.status !== 'cancelled' &&
        session.date <= this.today() &&
        (await this.isEditable(session.date, who)),
      students: all.map((r) => {
        const m = byStudent.get(r.id);
        return {
          studentId: r.id,
          name: r.name,
          admissionNo: r.admissionNo,
          status: m?.status ?? null,
          note: m?.note ?? null,
          percent30: recent.get(r.id) ?? null,
        };
      }),
      demos,
      counts: attendanceCounts(counts),
    };
  }

  /**
   * Saves attendance for a class. Parents of students newly marked absent get one message
   * each; changing a mark later does not message them again.
   */
  async mark(sessionId: number, body: MarkAttendanceInput, who: Marker) {
    const session = await this.academics.getSession(sessionId);
    await this.checkCanMark(session, who);
    if (session.status === 'cancelled') conflict('This class was cancelled.');
    if (session.date > this.today())
      badRequest('Attendance can be marked on the day of the class.');
    if (!(await this.isEditable(session.date, who))) {
      const cfg = await this.s.settings.get('attendance');
      forbidden(
        `Attendance can be changed for ${cfg.editWindowDays} days. Ask the owner to change it now.`,
      );
    }
    const roster = await this.admissions.rosterFor(session.batchId, session.date);
    const existing = await this.db
      .select()
      .from(attendance)
      .where(eq(attendance.sessionId, sessionId));
    const allowed = new Set([...roster.map((r) => r.id), ...existing.map((e) => e.studentId)]);
    const unknown = body.entries.filter((e) => !allowed.has(e.studentId));
    if (unknown.length) badRequest('Some students are not in this batch.');
    const ids = body.entries.map((e) => e.studentId);
    if (new Set(ids).size !== ids.length) badRequest('A student is listed twice.');

    const now = this.s.now();
    await this.db.transaction(async (tx) => {
      for (const e of body.entries) {
        await tx
          .insert(attendance)
          .values({
            sessionId,
            studentId: e.studentId,
            status: e.status,
            note: e.note ?? null,
            markedBy: who.id,
          })
          .onDuplicateKeyUpdate({
            set: { status: e.status, note: e.note ?? null, markedBy: who.id },
          });
      }
      await tx
        .insert(attendanceSheets)
        .values({ sessionId, markedBy: who.id, markedAt: now })
        .onDuplicateKeyUpdate({ set: { updatedAt: now } });
    });

    const absent = body.entries.filter((e) => e.status === 'absent').map((e) => e.studentId);
    const alerted = await this.alertAbsent(session, absent);
    return { alerted };
  }

  private async alertAbsent(
    session: { id: number; date: string; subjectName: string },
    studentIds: number[],
  ): Promise<number> {
    if (!studentIds.length) return 0;
    const cfg = await this.s.settings.get('attendance');
    if (!cfg.absentAlerts) return 0;
    // Only for today's classes: a correction days later is not news to parents.
    if (session.date !== this.today()) return 0;
    const pending = await this.db
      .select({
        id: attendance.id,
        studentId: attendance.studentId,
        name: students.name,
        whatsapp: students.consentWhatsapp,
      })
      .from(attendance)
      .innerJoin(students, eq(students.id, attendance.studentId))
      .where(
        and(
          eq(attendance.sessionId, session.id),
          inArray(attendance.studentId, studentIds),
          eq(attendance.status, 'absent'),
          sql`${attendance.alertedAt} is null`,
        ),
      );
    if (!pending.length) return 0;
    const institute = await this.s.settings.get('institute');
    const parents = await this.db
      .select({ studentId: studentGuardians.studentId, userId: guardians.userId })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(
        inArray(
          studentGuardians.studentId,
          pending.map((p) => p.studentId),
        ),
      );
    let sent = 0;
    for (const p of pending) {
      const userIds = parents.filter((g) => g.studentId === p.studentId).map((g) => g.userId);
      if (userIds.length) {
        await this.s.notifier.notify({
          template: 'attendance.absent',
          params: {
            student: p.name,
            subject: session.subjectName,
            date: formatDay(session.date),
            institute: institute.name,
          },
          userIds,
          channels: p.whatsapp ? ['push', 'whatsapp'] : ['push', 'sms'],
          source: `absent:${session.id}:${p.studentId}`,
        });
        sent++;
      }
      await this.db
        .update(attendance)
        .set({ alertedAt: this.s.now() })
        .where(eq(attendance.id, p.id));
    }
    return sent;
  }

  // ---------------- Overviews and reports ----------------

  async overview(date: string, who: Marker): Promise<AttendanceOverview> {
    const teacherOnly = who.canManage ? undefined : who.id;
    const sessions = await this.academics.listSessions({
      from: date,
      to: date,
      teacherId: teacherOnly,
    });
    const ids = sessions.map((s) => s.id);
    const marks = ids.length
      ? await this.db
          .select({
            sessionId: attendance.sessionId,
            status: attendance.status,
            n: sql<number>`count(*)`,
          })
          .from(attendance)
          .where(inArray(attendance.sessionId, ids))
          .groupBy(attendance.sessionId, attendance.status)
      : [];
    const sheets = ids.length
      ? await this.db
          .select({ sessionId: attendanceSheets.sessionId })
          .from(attendanceSheets)
          .where(inArray(attendanceSheets.sessionId, ids))
      : [];
    const marked = new Set(sheets.map((s) => s.sessionId));
    const expected = await this.admissions.studentCounts([
      ...new Set(sessions.map((s) => s.batchId)),
    ]);
    const total = zero();
    for (const m of marks) total[m.status] += Number(m.n);

    const unmarkedWhere: SQL[] = [
      gte(classSessions.date, addDays(date, -7)),
      lt(classSessions.date, date),
      ne(classSessions.status, 'cancelled'),
      sql`${classSessions.id} not in (select session_id from attendance_sheets)`,
    ];
    if (teacherOnly) unmarkedWhere.push(eq(classSessions.teacherId, teacherOnly));
    const unmarked = await this.db
      .select({
        sessionId: classSessions.id,
        date: classSessions.date,
        batchName: batches.name,
        subjectName: subjects.name,
        teacherName: users.name,
      })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .innerJoin(subjects, eq(subjects.id, classSessions.subjectId))
      .innerJoin(users, eq(users.id, classSessions.teacherId))
      .where(and(...unmarkedWhere))
      .orderBy(desc(classSessions.date), asc(classSessions.startTime))
      .limit(50);

    return {
      date,
      sessions: sessions.map((s) => {
        const mine = marks.filter((m) => m.sessionId === s.id);
        const n = (st: AttendanceStatus) => Number(mine.find((m) => m.status === st)?.n ?? 0);
        return {
          sessionId: s.id,
          batchId: s.batchId,
          batchName: s.batchName,
          subjectName: s.subjectName,
          subjectColor: s.subjectColor,
          teacherName: s.teacherName,
          startTime: s.startTime,
          endTime: s.endTime,
          status: s.status,
          marked: marked.has(s.id),
          present: n('present') + n('late'),
          absent: n('absent'),
          expected: expected.get(s.batchId) ?? 0,
        };
      }),
      unmarked,
      counts: attendanceCounts(total),
    };
  }

  /** Attended percentages per student over a date range. */
  private async percentages(studentIds: number[], from: string, to: string) {
    const map = new Map<number, number | null>();
    if (!studentIds.length || from > to) return map;
    const rows = await this.db
      .select({
        studentId: attendance.studentId,
        status: attendance.status,
        n: sql<number>`count(*)`,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .where(
        and(
          inArray(attendance.studentId, studentIds),
          gte(classSessions.date, from),
          lte(classSessions.date, to),
          ne(classSessions.status, 'cancelled'),
        ),
      )
      .groupBy(attendance.studentId, attendance.status);
    const counts = new Map<number, Counts>();
    for (const r of rows) {
      const c = counts.get(r.studentId) ?? zero();
      c[r.status] += Number(r.n);
      counts.set(r.studentId, c);
    }
    for (const [id, c] of counts) map.set(id, attendanceCounts(c).percent);
    return map;
  }

  async canSeeBatch(batchId: number, who: Marker) {
    if (who.canManage) return true;
    return who.role === 'teacher' && (await this.teacherBatchIds(who.id)).includes(batchId);
  }

  async report(q: {
    batchId: number;
    from: string;
    to: string;
    subjectId?: number;
  }): Promise<AttendanceReport> {
    const batch = await this.academics.getBatch(q.batchId);
    const sessionWhere: SQL[] = [
      eq(classSessions.batchId, q.batchId),
      gte(classSessions.date, q.from),
      lte(classSessions.date, q.to),
      ne(classSessions.status, 'cancelled'),
      sql`${classSessions.id} in (select session_id from attendance_sheets)`,
    ];
    if (q.subjectId) sessionWhere.push(eq(classSessions.subjectId, q.subjectId));
    const [sessionCount] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(classSessions)
      .where(and(...sessionWhere));
    const rows = await this.db
      .select({
        studentId: attendance.studentId,
        status: attendance.status,
        n: sql<number>`count(*)`,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .where(and(...sessionWhere))
      .groupBy(attendance.studentId, attendance.status);
    const roster = await this.admissions.rosterFor(q.batchId, q.to);
    const markedIds = [...new Set(rows.map((r) => r.studentId))].filter(
      (id) => !roster.some((r) => r.id === id),
    );
    const others = markedIds.length
      ? await this.db
          .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
          .from(students)
          .where(inArray(students.id, markedIds))
      : [];
    const cfg = await this.s.settings.get('attendance');
    const out = [...roster, ...others].map((st) => {
      const c = zero();
      for (const r of rows.filter((x) => x.studentId === st.id)) c[r.status] += Number(r.n);
      return {
        studentId: st.id,
        name: st.name,
        admissionNo: st.admissionNo,
        ...attendanceCounts(c),
      };
    });
    const withPercent = out.filter((r) => r.percent !== null);
    return {
      batchId: batch.id,
      batchName: batch.name,
      from: q.from,
      to: q.to,
      sessions: Number(sessionCount?.n ?? 0),
      lowPercent: cfg.lowAttendancePercent,
      rows: out.sort(
        (a, b) => (a.percent ?? 101) - (b.percent ?? 101) || a.name.localeCompare(b.name),
      ),
      average: withPercent.length
        ? Math.round((withPercent.reduce((s, r) => s + r.percent!, 0) / withPercent.length) * 10) /
          10
        : null,
    };
  }

  async forStudent(studentId: number, from?: string, to?: string): Promise<StudentAttendance> {
    const end = to ?? this.today();
    const start = from ?? addDays(end, -29);
    const rows = await this.db
      .select({
        sessionId: classSessions.id,
        date: classSessions.date,
        startTime: classSessions.startTime,
        subjectId: subjects.id,
        subjectName: subjects.name,
        batchName: batches.name,
        status: attendance.status,
        note: attendance.note,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .innerJoin(subjects, eq(subjects.id, classSessions.subjectId))
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .where(
        and(
          eq(attendance.studentId, studentId),
          gte(classSessions.date, start),
          lte(classSessions.date, end),
          ne(classSessions.status, 'cancelled'),
        ),
      )
      .orderBy(desc(classSessions.date), desc(classSessions.startTime));
    const all = zero();
    const bySubject = new Map<number, { name: string; c: Counts }>();
    for (const r of rows) {
      all[r.status]++;
      const sub = bySubject.get(r.subjectId) ?? { name: r.subjectName, c: zero() };
      sub.c[r.status]++;
      bySubject.set(r.subjectId, sub);
    }
    return {
      studentId,
      from: start,
      to: end,
      counts: attendanceCounts(all),
      bySubject: [...bySubject.entries()]
        .map(([subjectId, v]) => ({ subjectId, subjectName: v.name, ...attendanceCounts(v.c) }))
        .sort((a, b) => a.subjectName.localeCompare(b.subjectName)),
      recent: rows.slice(0, 60).map(({ subjectId: _s, ...r }) => r),
    };
  }

  async mine(userId: number, role: string) {
    const ids = await this.admissions.myStudentIds(userId, role);
    const rows = ids.length
      ? await this.db
          .select({ id: students.id, name: students.name })
          .from(students)
          .where(inArray(students.id, ids))
          .orderBy(asc(students.name))
      : [];
    return {
      students: await Promise.all(
        rows.map(async (r) => ({ ...r, ...(await this.forStudent(r.id)) })),
      ),
    };
  }

  /** Teachers with classes today that have no attendance, for the evening nudge. */
  async unmarkedByTeacher(date: string) {
    const rows = await this.db
      .select({ teacherId: classSessions.teacherId, n: sql<number>`count(*)` })
      .from(classSessions)
      .where(
        and(
          eq(classSessions.date, date),
          ne(classSessions.status, 'cancelled'),
          sql`${classSessions.id} not in (select session_id from attendance_sheets)`,
          // Only batches that have students.
          sql`exists (select 1 from enrollments e where e.batch_id = ${classSessions.batchId} and e.status = 'active')`,
        ),
      )
      .groupBy(classSessions.teacherId);
    return rows.map((r) => ({ teacherId: r.teacherId, count: Number(r.n) }));
  }
}
