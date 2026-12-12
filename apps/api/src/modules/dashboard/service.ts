import { addDays, istDate, type DashboardSummary, type Permission } from '@coaching/types';
import { and, asc, eq, gte, inArray, lt, lte, ne, notInArray, sql, type SQL } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  attendance,
  attendanceSheets,
  batches,
  classSessions,
  enquiries,
  enrollments,
  payments,
  refunds,
  rooms,
  students,
  subjects,
  testBatches,
  tests,
  users,
} from '../../db/schema';
import type { AttendanceService } from '../attendance/service';
import type { CentresService } from '../centres/service';
import type { FeesService } from '../fees/service';
import type { DoubtsService } from '../library/doubts';
import type { HomeworkService } from '../homework/service';

export interface Viewer {
  id: number;
  role: string;
  permissions: readonly Permission[];
}

const monthStart = (d: string) => `${d.slice(0, 7)}-01`;
function addMonths(month: string, n: number) {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

/**
 * The web admin's home screen in one call. Owners see everything; front desk sees people and
 * money; teachers see only their own classes, tests and homework.
 */
export class DashboardService {
  constructor(
    private readonly s: Services,
    private readonly fees: FeesService,
    private readonly attendanceSvc: AttendanceService,
    private readonly homework: HomeworkService,
    private readonly doubts: DoubtsService,
    private readonly centres: CentresService,
  ) {}

  private get db() {
    return this.s.db;
  }

  async summary(v: Viewer, scope: number[] | null = null): Promise<DashboardSummary> {
    const today = istDate(this.s.now());
    const has = (p: Permission) => v.permissions.includes(p);
    const canManage = has('batches.manage');
    const teacherBatches = canManage ? null : await this.attendanceSvc.teacherBatchIds(v.id);
    const out: DashboardSummary = {
      today,
      classes: await this.classes(today, canManage ? null : v.id),
      academics: await this.academics(today, v, canManage, teacherBatches),
    };
    // Staff who see only some centres get people and money for those centres.
    if (has('admissions.manage') || has('enquiries.manage')) {
      out.people = scope ? await this.centres.people(scope, today) : await this.people(today);
    }
    if (has('fees.collect') || has('fees.manage')) {
      out.money = scope ? await this.centres.money(scope, today) : await this.money(today);
    }
    return out;
  }

  private async people(today: string): Promise<NonNullable<DashboardSummary['people']>> {
    const month = monthStart(today);
    const lastMonth = `${addMonths(month.slice(0, 7), -1)}-01`;
    const count = async (where: SQL | undefined, table: typeof students | typeof enquiries) => {
      const [r] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(table)
        .where(where);
      return Number(r?.n ?? 0);
    };
    const open = notInArray(enquiries.status, ['converted', 'lost']);
    return {
      activeStudents: await count(eq(students.status, 'active'), students),
      admissionsThisMonth: await count(gte(students.joinedOn, month), students),
      admissionsLastMonth: await count(
        and(gte(students.joinedOn, lastMonth), lt(students.joinedOn, month)),
        students,
      ),
      openEnquiries: await count(open, enquiries),
      followUpsDue: await count(and(open, lte(enquiries.nextFollowUpOn, today)), enquiries),
    };
  }

  private async money(today: string): Promise<NonNullable<DashboardSummary['money']>> {
    const month = monthStart(today);
    const first = `${addMonths(month.slice(0, 7), -5)}-01`;
    const thisMonth = await this.fees.collectionReport(month, today);
    const lastMonth = await this.fees.collectionReport(
      `${addMonths(month.slice(0, 7), -1)}-01`,
      addDays(month, -1),
    );
    const byMonthRows = await this.db
      .select({
        month: sql<string>`substr(${payments.receivedOn}, 1, 7)`,
        amount: sql<number>`sum(${payments.amount})`,
      })
      .from(payments)
      .where(and(eq(payments.status, 'success'), gte(payments.receivedOn, first)))
      .groupBy(sql`substr(${payments.receivedOn}, 1, 7)`);
    const refundRows = await this.db
      .select({
        month: sql<string>`date_format(convert_tz(${refunds.decidedAt}, '+00:00', '+05:30'), '%Y-%m')`,
        amount: sql<number>`sum(${refunds.amount})`,
      })
      .from(refunds)
      .where(
        and(
          eq(refunds.status, 'approved'),
          gte(refunds.decidedAt, new Date(`${first}T00:00:00+05:30`)),
        ),
      )
      .groupBy(sql`1`);
    const byMonth = Array.from({ length: 6 }, (_, i) => {
      const m = addMonths(first.slice(0, 7), i);
      const paid = Number(byMonthRows.find((r) => r.month === m)?.amount ?? 0);
      const back = Number(refundRows.find((r) => r.month === m)?.amount ?? 0);
      return { month: m, amount: paid - back };
    });
    const overdueRows = await this.fees.dues({ when: 'overdue', days: 30 });
    const todayRow = thisMonth.byDay.find((d) => d.date === today);
    return {
      collectedToday: todayRow?.amount ?? 0,
      collectedThisMonth: thisMonth.net,
      collectedLastMonth: lastMonth.net,
      outstanding: thisMonth.outstanding,
      overdue: thisMonth.overdue,
      overdueStudents: new Set(overdueRows.map((r) => r.studentId)).size,
      pendingRefunds: thisMonth.pendingRefunds,
      byMonth,
    };
  }

  private async classes(
    today: string,
    teacherId: number | null,
  ): Promise<DashboardSummary['classes']> {
    const mine = teacherId ? [eq(classSessions.teacherId, teacherId)] : [];
    const rows = await this.db
      .select({
        sessionId: classSessions.id,
        startTime: classSessions.startTime,
        endTime: classSessions.endTime,
        status: classSessions.status,
        batchName: batches.name,
        subjectName: subjects.name,
        subjectColor: subjects.color,
        teacherName: users.name,
        roomName: rooms.name,
        marked: sql<number>`(${classSessions.id} in (select session_id from attendance_sheets))`,
      })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .innerJoin(subjects, eq(subjects.id, classSessions.subjectId))
      .leftJoin(users, eq(users.id, classSessions.teacherId))
      .leftJoin(rooms, eq(rooms.id, classSessions.roomId))
      .where(and(eq(classSessions.date, today), ...mine))
      .orderBy(asc(classSessions.startTime), asc(batches.name));

    const [unmarked] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(classSessions)
      .leftJoin(attendanceSheets, eq(attendanceSheets.sessionId, classSessions.id))
      .where(
        and(
          gte(classSessions.date, addDays(today, -7)),
          lt(classSessions.date, today),
          ne(classSessions.status, 'cancelled'),
          sql`${attendanceSheets.sessionId} is null`,
          ...mine,
        ),
      );

    const ids = rows.map((r) => r.sessionId);
    let attendancePercent: number | null = null;
    if (ids.length) {
      const counts = await this.db
        .select({ status: attendance.status, n: sql<number>`count(*)` })
        .from(attendance)
        .where(inArray(attendance.sessionId, ids))
        .groupBy(attendance.status);
      const n = (k: string) => Number(counts.find((c) => c.status === k)?.n ?? 0);
      const counted = n('present') + n('late') + n('absent');
      if (counted)
        attendancePercent = Math.round(((n('present') + n('late')) / counted) * 1000) / 10;
    }
    return {
      today: rows.map((r) => ({ ...r, marked: Number(r.marked) === 1 })),
      unmarked: Number(unmarked?.n ?? 0),
      attendancePercent,
    };
  }

  private async academics(
    today: string,
    v: Viewer,
    canManage: boolean,
    teacherBatches: number[] | null,
  ): Promise<DashboardSummary['academics']> {
    const testScope: SQL[] = [];
    if (teacherBatches) {
      testScope.push(
        teacherBatches.length
          ? sql`(${tests.createdBy} = ${v.id} or ${tests.id} in (select test_id from test_batches where batch_id in (${sql.join(
              teacherBatches.map((b) => sql`${b}`),
              sql`, `,
            )})))`
          : eq(tests.createdBy, v.id),
      );
    }
    const upcoming = await this.db
      .select({ id: tests.id, name: tests.name, date: tests.date })
      .from(tests)
      .where(and(gte(tests.date, today), ne(tests.status, 'published'), ...testScope))
      .orderBy(asc(tests.date), asc(tests.id))
      .limit(5);
    const names = upcoming.length
      ? await this.db
          .select({ testId: testBatches.testId, name: batches.name })
          .from(testBatches)
          .innerJoin(batches, eq(batches.id, testBatches.batchId))
          .where(
            inArray(
              testBatches.testId,
              upcoming.map((t) => t.id),
            ),
          )
      : [];
    const [toFinish] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(tests)
      .where(and(lt(tests.date, today), ne(tests.status, 'published'), ...testScope));

    const cfg = await this.s.settings.get('attendance');
    const batchScope = teacherBatches
      ? teacherBatches.length
        ? [inArray(classSessions.batchId, teacherBatches)]
        : [sql`false`]
      : [];
    const per = await this.db
      .select({
        studentId: attendance.studentId,
        batchId: classSessions.batchId,
        name: students.name,
        batchName: batches.name,
        attended: sql<number>`sum(case when ${attendance.status} in ('present','late') then 1 else 0 end)`,
        counted: sql<number>`sum(case when ${attendance.status} <> 'excused' then 1 else 0 end)`,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .innerJoin(students, eq(students.id, attendance.studentId))
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .innerJoin(
        enrollments,
        and(
          eq(enrollments.studentId, attendance.studentId),
          eq(enrollments.batchId, classSessions.batchId),
          eq(enrollments.status, 'active'),
        ),
      )
      .where(
        and(
          gte(classSessions.date, addDays(today, -30)),
          lte(classSessions.date, today),
          eq(students.status, 'active'),
          ...batchScope,
        ),
      )
      .groupBy(attendance.studentId, classSessions.batchId, students.name, batches.name);
    const lowAttendance = per
      .filter((r) => Number(r.counted) >= 3)
      .map((r) => ({
        studentId: r.studentId,
        name: r.name,
        batchName: r.batchName,
        percent: Math.round((Number(r.attended) / Number(r.counted)) * 1000) / 10,
      }))
      .filter((r) => r.percent < cfg.lowAttendancePercent)
      .sort((a, b) => a.percent - b.percent || a.name.localeCompare(b.name))
      .slice(0, 8);

    const hwWho = { id: v.id, role: v.role, canManage };
    const canHomework = v.permissions.includes('homework.manage');
    return {
      upcomingTests: upcoming.map((t) => ({
        ...t,
        batches: names
          .filter((n) => n.testId === t.id)
          .map((n) => n.name)
          .join(', '),
      })),
      testsToFinish: Number(toFinish?.n ?? 0),
      homeworkToCheck: canHomework ? await this.homework.toCheck(hwWho) : 0,
      doubtsOpen: v.permissions.includes('doubts.answer') ? await this.doubts.openFor(hwWho) : 0,
      lowAttendance,
    };
  }
}
