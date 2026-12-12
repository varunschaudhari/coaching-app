import {
  istDate,
  type CentreFigures,
  type CentreOverview,
  type CentreOverviewRow,
  type MyCentres,
  type StaffCentres,
} from '@coaching/types';
import { and, asc, eq, gte, inArray, lt, lte, notInArray, sql, type SQL } from 'drizzle-orm';
import type { AnyMySqlColumn } from 'drizzle-orm/mysql-core';
import type { Services } from '../../core/services';
import {
  attendance,
  batches,
  centres,
  classSessions,
  enquiries,
  enrollments,
  feeInstalments,
  payments,
  refunds,
  studentFees,
  students,
  userCentres,
  users,
} from '../../db/schema';
import { badRequest, forbidden, notFound } from '../../http';

/** Null means every centre; a list means only those centres. */
export type CentreScope = number[] | null;

interface Who {
  id: number;
  role: string;
}

const list = (ids: number[]) =>
  sql.join(
    ids.map((i) => sql`${i}`),
    sql`, `,
  );

/**
 * A student belongs to a centre when their record says so, or, with no centre on the record,
 * when they are in an active batch held there.
 */
export function studentInCentres(studentId: AnyMySqlColumn | SQL, ids: number[]): SQL {
  if (!ids.length) return sql`false`;
  return sql`${studentId} in (select s.id from students s where s.centre_id in (${list(ids)}) union select e.student_id from enrollments e join batches b on b.id = e.batch_id join students s2 on s2.id = e.student_id where s2.centre_id is null and e.status = 'active' and b.centre_id in (${list(ids)}))`;
}

/** Enquiries taken at those centres, and walk-ins not yet given a centre, which any desk may pick up. */
export function enquiryInCentres(ids: number[]): SQL {
  if (!ids.length) return sql`${enquiries.centreId} is null`;
  return sql`(${enquiries.centreId} in (${list(ids)}) or ${enquiries.centreId} is null)`;
}

const lastDay = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

const zero = (): CentreFigures => ({
  activeStudents: 0,
  newAdmissions: 0,
  openEnquiries: 0,
  newEnquiries: 0,
  activeBatches: 0,
  collected: 0,
  outstanding: 0,
  overdue: 0,
  attendancePercent: null,
});

/**
 * Branches under one institute. The owner sees every centre; other staff can be tied to the
 * centres they work at, and lists and totals then show only those centres.
 */
export class CentresService {
  constructor(private readonly s: Services) {}

  private get db() {
    return this.s.db;
  }

  /** The centres a person is limited to, or null for every centre. */
  async allowed(who: Who): Promise<CentreScope> {
    if (who.role !== 'front_desk' && who.role !== 'teacher') return null;
    const rows = await this.db
      .select({ id: userCentres.centreId })
      .from(userCentres)
      .where(eq(userCentres.userId, who.id));
    return rows.length ? rows.map((r) => r.id).sort((a, b) => a - b) : null;
  }

  /** What a list should show: the centre picked, checked against the person's own centres. */
  async scope(who: Who, picked?: number): Promise<CentreScope> {
    const allowed = await this.allowed(who);
    if (picked === undefined) return allowed;
    if (allowed && !allowed.includes(picked)) forbidden('You do not work at that centre.');
    return [picked];
  }

  async mine(who: Who): Promise<MyCentres> {
    const allowed = await this.allowed(who);
    const rows = await this.db
      .select({ id: centres.id, name: centres.name, code: centres.code })
      .from(centres)
      .where(allowed ? inArray(centres.id, allowed) : eq(centres.isActive, true))
      .orderBy(asc(centres.name));
    return { items: rows, all: allowed === null };
  }

  async assignments(userId: number): Promise<StaffCentres> {
    const [user] = await this.db.select({ id: users.id }).from(users).where(eq(users.id, userId));
    if (!user) notFound('User');
    const rows = await this.db
      .select({ id: userCentres.centreId })
      .from(userCentres)
      .where(eq(userCentres.userId, userId));
    return { userId, centreIds: rows.map((r) => r.id).sort((a, b) => a - b) };
  }

  async assign(userId: number, centreIds: number[]): Promise<StaffCentres> {
    const [user] = await this.db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(eq(users.id, userId));
    if (!user) notFound('User');
    if (user.role !== 'front_desk' && user.role !== 'teacher') {
      badRequest('Only front desk and teacher accounts can be tied to centres.');
    }
    const ids = [...new Set(centreIds)];
    if (ids.length) {
      const found = await this.db
        .select({ id: centres.id })
        .from(centres)
        .where(inArray(centres.id, ids));
      if (found.length !== ids.length) badRequest('One of those centres does not exist.');
    }
    await this.db.transaction(async (tx) => {
      await tx.delete(userCentres).where(eq(userCentres.userId, userId));
      if (ids.length) {
        await tx.insert(userCentres).values(ids.map((centreId) => ({ userId, centreId })));
      }
    });
    return this.assignments(userId);
  }

  /** Whether a student is in the scope, for opening one record. */
  async hasStudent(scope: CentreScope, studentId: number): Promise<boolean> {
    if (!scope) return true;
    const [row] = await this.db
      .select({ id: students.id })
      .from(students)
      .where(and(eq(students.id, studentId), studentInCentres(students.id, scope)));
    return !!row;
  }

  /** Each student's centre: the one on their record, else the first active batch's. */
  private async homeCentres(): Promise<Map<number, number>> {
    const own = await this.db
      .select({ id: students.id, centreId: students.centreId })
      .from(students);
    const byBatch = await this.db
      .select({
        studentId: enrollments.studentId,
        centreId: sql<number>`min(${batches.centreId})`,
      })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .where(eq(enrollments.status, 'active'))
      .groupBy(enrollments.studentId);
    const fallback = new Map(byBatch.map((r) => [r.studentId, Number(r.centreId)]));
    const out = new Map<number, number>();
    for (const r of own) {
      const c = r.centreId ?? fallback.get(r.id);
      if (c) out.set(r.id, c);
    }
    return out;
  }

  /** The month's figures side by side for each centre the person can see. */
  async overview(scope: CentreScope, month?: string): Promise<CentreOverview> {
    const today = istDate(this.s.now());
    const m = month ?? today.slice(0, 7);
    const from = `${m}-01`;
    const to = lastDay(m);
    const centreRows = await this.db
      .select({
        centreId: centres.id,
        name: centres.name,
        code: centres.code,
        isActive: centres.isActive,
      })
      .from(centres)
      .where(scope ? inArray(centres.id, scope) : undefined)
      .orderBy(asc(centres.name));
    const figures = new Map<number, CentreFigures>(centreRows.map((c) => [c.centreId, zero()]));
    const at = (centreId: number | null | undefined) =>
      centreId ? figures.get(centreId) : undefined;
    const home = await this.homeCentres();
    const ofStudent = (id: number) => at(home.get(id));

    const studentRows = await this.db
      .select({ id: students.id, status: students.status, joinedOn: students.joinedOn })
      .from(students);
    for (const r of studentRows) {
      const f = ofStudent(r.id);
      if (!f) continue;
      if (r.status === 'active') f.activeStudents += 1;
      if (r.joinedOn >= from && r.joinedOn <= to) f.newAdmissions += 1;
    }

    const paid = await this.db
      .select({ studentId: payments.studentId, amount: sql<number>`sum(${payments.amount})` })
      .from(payments)
      .where(
        and(
          eq(payments.status, 'success'),
          gte(payments.receivedOn, from),
          lte(payments.receivedOn, to),
        ),
      )
      .groupBy(payments.studentId);
    for (const r of paid) {
      const f = ofStudent(r.studentId);
      if (f) f.collected += Number(r.amount);
    }
    const back = await this.db
      .select({ studentId: payments.studentId, amount: sql<number>`sum(${refunds.amount})` })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(
        and(
          eq(refunds.status, 'approved'),
          sql`date(convert_tz(${refunds.decidedAt}, '+00:00', '+05:30')) between ${from} and ${to}`,
        ),
      )
      .groupBy(payments.studentId);
    for (const r of back) {
      const f = ofStudent(r.studentId);
      if (f) f.collected -= Number(r.amount);
    }

    const due = await this.db
      .select({
        studentId: studentFees.studentId,
        outstanding: sql<number>`coalesce(sum(${feeInstalments.total} - ${feeInstalments.paid}), 0)`,
        overdue: sql<number>`coalesce(sum(case when ${feeInstalments.dueOn} < ${today} then ${feeInstalments.total} - ${feeInstalments.paid} else 0 end), 0)`,
      })
      .from(feeInstalments)
      .innerJoin(studentFees, eq(studentFees.id, feeInstalments.studentFeeId))
      .innerJoin(students, eq(students.id, studentFees.studentId))
      .where(
        and(
          eq(studentFees.status, 'active'),
          eq(students.status, 'active'),
          eq(feeInstalments.waived, false),
        ),
      )
      .groupBy(studentFees.studentId);
    for (const r of due) {
      const f = ofStudent(r.studentId);
      if (!f) continue;
      f.outstanding += Number(r.outstanding);
      f.overdue += Number(r.overdue);
    }

    const open = notInArray(enquiries.status, ['converted', 'lost']);
    const enq = await this.db
      .select({
        centreId: enquiries.centreId,
        open: sql<number>`sum(case when ${open} then 1 else 0 end)`,
        fresh: sql<number>`sum(case when date(convert_tz(${enquiries.createdAt}, '+00:00', '+05:30')) between ${from} and ${to} then 1 else 0 end)`,
      })
      .from(enquiries)
      .groupBy(enquiries.centreId);
    let unassignedOpen = 0;
    let unassignedNew = 0;
    for (const r of enq) {
      const f = at(r.centreId);
      if (f) {
        f.openEnquiries += Number(r.open);
        f.newEnquiries += Number(r.fresh);
      } else if (r.centreId === null) {
        unassignedOpen += Number(r.open);
        unassignedNew += Number(r.fresh);
      }
    }

    const batchRows = await this.db
      .select({ centreId: batches.centreId, n: sql<number>`count(*)` })
      .from(batches)
      .where(eq(batches.isActive, true))
      .groupBy(batches.centreId);
    for (const r of batchRows) {
      const f = at(r.centreId);
      if (f) f.activeBatches += Number(r.n);
    }

    const marks = await this.db
      .select({
        centreId: batches.centreId,
        total: sql<number>`count(*)`,
        present: sql<number>`sum(case when ${attendance.status} in ('present', 'late') then 1 else 0 end)`,
      })
      .from(attendance)
      .innerJoin(classSessions, eq(classSessions.id, attendance.sessionId))
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .where(and(gte(classSessions.date, from), lte(classSessions.date, to)))
      .groupBy(batches.centreId);
    const attended = new Map<number, { total: number; present: number }>();
    for (const r of marks) {
      attended.set(r.centreId, { total: Number(r.total), present: Number(r.present) });
      const f = at(r.centreId);
      if (f && Number(r.total)) {
        f.attendancePercent = Math.round((Number(r.present) / Number(r.total)) * 1000) / 10;
      }
    }

    const rows: CentreOverviewRow[] = centreRows.map((c) => ({
      ...c,
      ...figures.get(c.centreId)!,
    }));
    const totals = zero();
    let marked = 0;
    let present = 0;
    for (const r of rows) {
      totals.activeStudents += r.activeStudents;
      totals.newAdmissions += r.newAdmissions;
      totals.openEnquiries += r.openEnquiries;
      totals.newEnquiries += r.newEnquiries;
      totals.activeBatches += r.activeBatches;
      totals.collected += r.collected;
      totals.outstanding += r.outstanding;
      totals.overdue += r.overdue;
      const a = attended.get(r.centreId);
      if (a) {
        marked += a.total;
        present += a.present;
      }
    }
    if (!scope) {
      totals.openEnquiries += unassignedOpen;
      totals.newEnquiries += unassignedNew;
    }
    totals.attendancePercent = marked ? Math.round((present / marked) * 1000) / 10 : null;
    return { month: m, rows, totals };
  }

  /** Money for the home screen when someone sees only some centres. */
  async money(scope: number[], today: string) {
    const inScope = studentInCentres(payments.studentId, scope);
    const month = `${today.slice(0, 7)}-01`;
    const months = Array.from({ length: 6 }, (_, i) => {
      const [y, mo] = month.split('-').map(Number) as [number, number];
      return new Date(Date.UTC(y, mo - 1 - (5 - i), 1)).toISOString().slice(0, 7);
    });
    const first = `${months[0]}-01`;
    const paidRows = await this.db
      .select({
        day: payments.receivedOn,
        amount: sql<number>`sum(${payments.amount})`,
      })
      .from(payments)
      .where(and(eq(payments.status, 'success'), gte(payments.receivedOn, first), inScope))
      .groupBy(payments.receivedOn);
    const refundRows = await this.db
      .select({
        day: sql<string>`date_format(convert_tz(${refunds.decidedAt}, '+00:00', '+05:30'), '%Y-%m-%d')`,
        amount: sql<number>`sum(${refunds.amount})`,
      })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(
        and(
          eq(refunds.status, 'approved'),
          gte(refunds.decidedAt, new Date(`${first}T00:00:00+05:30`)),
          inScope,
        ),
      )
      .groupBy(sql`1`);
    const net = (pick: (day: string) => boolean) =>
      paidRows.filter((r) => pick(r.day)).reduce((n, r) => n + Number(r.amount), 0) -
      refundRows.filter((r) => pick(r.day)).reduce((n, r) => n + Number(r.amount), 0);
    const lastMonthStart = `${months[4]}-01`;
    const [due] = await this.db
      .select({
        outstanding: sql<number>`coalesce(sum(${feeInstalments.total} - ${feeInstalments.paid}), 0)`,
        overdue: sql<number>`coalesce(sum(case when ${feeInstalments.dueOn} < ${today} then ${feeInstalments.total} - ${feeInstalments.paid} else 0 end), 0)`,
        overdueStudents: sql<number>`count(distinct case when ${feeInstalments.dueOn} < ${today} and ${feeInstalments.paid} < ${feeInstalments.total} then ${students.id} end)`,
      })
      .from(feeInstalments)
      .innerJoin(studentFees, eq(studentFees.id, feeInstalments.studentFeeId))
      .innerJoin(students, eq(students.id, studentFees.studentId))
      .where(
        and(
          eq(studentFees.status, 'active'),
          eq(students.status, 'active'),
          eq(feeInstalments.waived, false),
          studentInCentres(students.id, scope),
        ),
      );
    const [pending] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .where(and(eq(refunds.status, 'requested'), inScope));
    return {
      collectedToday: net((d) => d === today),
      collectedThisMonth: net((d) => d >= month && d <= today),
      collectedLastMonth: net((d) => d >= lastMonthStart && d < month),
      outstanding: Number(due?.outstanding ?? 0),
      overdue: Number(due?.overdue ?? 0),
      overdueStudents: Number(due?.overdueStudents ?? 0),
      pendingRefunds: Number(pending?.n ?? 0),
      byMonth: months.map((mo) => ({ month: mo, amount: net((d) => d.startsWith(mo)) })),
    };
  }

  /** People counts for the home screen when someone sees only some centres. */
  async people(scope: number[], today: string) {
    const month = `${today.slice(0, 7)}-01`;
    const [y, mo] = month.split('-').map(Number) as [number, number];
    const lastMonth = new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 10);
    const mine = studentInCentres(students.id, scope);
    const count = async (where: SQL) => {
      const [r] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(students)
        .where(and(mine, where));
      return Number(r?.n ?? 0);
    };
    const open = notInArray(enquiries.status, ['converted', 'lost']);
    const theirs = enquiryInCentres(scope);
    const enquiryCount = async (where: SQL) => {
      const [r] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(enquiries)
        .where(and(theirs, where));
      return Number(r?.n ?? 0);
    };
    return {
      activeStudents: await count(eq(students.status, 'active')),
      admissionsThisMonth: await count(gte(students.joinedOn, month)),
      admissionsLastMonth: await count(
        and(gte(students.joinedOn, lastMonth), lt(students.joinedOn, month))!,
      ),
      openEnquiries: await enquiryCount(open),
      followUpsDue: await enquiryCount(and(open, lte(enquiries.nextFollowUpOn, today))!),
    };
  }
}
