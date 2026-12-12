import {
  allocateRecovery,
  computePay,
  formatRupees,
  istDate,
  minutesOf,
  monthLabel,
  monthRange,
  type Adjustment,
  type Advance,
  type AdvanceInput,
  type LectureCounts,
  type MarkPaidInput,
  type PayrollRun,
  type PayrollRunDetail,
  type PayRule,
  type PayRuleInput,
  type Payslip,
  type PayslipClass,
  type PayslipDetail,
  type TeacherPay,
} from '@coaching/types';
import { and, asc, desc, eq, gte, inArray, lte, notInArray, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { Services } from '../../core/services';
import {
  attendanceSheets,
  batches,
  classSessions,
  liveLinks,
  payAdvances,
  payrollRuns,
  payRules,
  payslipRecoveries,
  payslips,
  subjects,
  timetableSlots,
  users,
} from '../../db/schema';
import { badRequest, conflict, isDuplicateKey, notFound } from '../../http';

type RuleRow = typeof payRules.$inferSelect;
type SlipRow = typeof payslips.$inferSelect;
type RunRow = typeof payrollRuns.$inferSelect;

interface ClassRow {
  sessionId: number;
  teacherId: number;
  date: string;
  startTime: string;
  endTime: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  marked: boolean;
  online: boolean;
  slotTeacherId: number | null;
  slotTeacherName: string | null;
  batchName: string;
  subjectName: string;
}

const EMPTY_COUNTS: LectureCounts = {
  offline: 0,
  online: 0,
  offlineMinutes: 0,
  onlineMinutes: 0,
  substitute: 0,
  cancelled: 0,
  unmarked: 0,
};

/** A class counts for pay once it is completed or its attendance is marked. */
const isHeld = (c: ClassRow) => c.status !== 'cancelled' && (c.status === 'completed' || c.marked);

export class PayrollService {
  constructor(private readonly s: Services) {}

  private get db() {
    return this.s.db;
  }

  private today() {
    return istDate(this.s.now());
  }

  // ---------------- Pay rules ----------------

  private ruleOut(r: RuleRow): PayRule {
    return {
      teacherId: r.teacherId,
      type: r.type,
      monthlyPaise: r.monthly,
      offlineRatePaise: r.offlineRate,
      onlineRatePaise: r.onlineRate,
      tdsPercent: Number(r.tdsPercent),
      notes: r.notes,
      updatedAt: r.updatedAt.toISOString(),
    };
  }

  private async teacher(teacherId: number) {
    const [t] = await this.db.select().from(users).where(eq(users.id, teacherId));
    if (!t || t.role !== 'teacher') notFound('Teacher');
    return t;
  }

  private async outstandingBy(teacherIds: number[]) {
    if (!teacherIds.length) return new Map<number, number>();
    const rows = await this.db
      .select({
        teacherId: payAdvances.teacherId,
        left: sql<string>`sum(${payAdvances.amount} - ${payAdvances.recovered})`,
      })
      .from(payAdvances)
      .where(inArray(payAdvances.teacherId, teacherIds))
      .groupBy(payAdvances.teacherId);
    return new Map(rows.map((r) => [r.teacherId, Number(r.left)]));
  }

  async teachers(): Promise<TeacherPay[]> {
    const rows = await this.db
      .select({ u: users, r: payRules })
      .from(users)
      .leftJoin(payRules, eq(payRules.teacherId, users.id))
      .where(eq(users.role, 'teacher'))
      .orderBy(desc(users.isActive), asc(users.name));
    const owed = await this.outstandingBy(rows.map((r) => r.u.id));
    return rows.map(({ u, r }) => ({
      teacherId: u.id,
      name: u.name,
      phone: u.phone,
      active: u.isActive,
      rule: r ? this.ruleOut(r) : null,
      advanceOutstanding: owed.get(u.id) ?? 0,
    }));
  }

  async setRule(teacherId: number, input: PayRuleInput, by: number): Promise<PayRule> {
    await this.teacher(teacherId);
    const values = {
      type: input.type,
      monthly: input.type === 'per_lecture' || input.type === 'per_hour' ? 0 : input.monthlyPaise,
      offlineRate: input.type === 'fixed' ? 0 : input.offlineRatePaise,
      onlineRate: input.type === 'fixed' ? 0 : input.onlineRatePaise,
      tdsPercent: input.tdsPercent,
      notes: input.notes,
      updatedBy: by,
    };
    await this.db
      .insert(payRules)
      .values({ teacherId, ...values })
      .onDuplicateKeyUpdate({ set: values });
    const [r] = await this.db.select().from(payRules).where(eq(payRules.teacherId, teacherId));
    return this.ruleOut(r!);
  }

  async removeRule(teacherId: number) {
    const res = await this.db.delete(payRules).where(eq(payRules.teacherId, teacherId));
    if (!res[0].affectedRows) notFound('Pay rule');
  }

  // ---------------- Advances ----------------

  async advances(teacherId?: number): Promise<Advance[]> {
    const rows = await this.db
      .select({ a: payAdvances, name: users.name })
      .from(payAdvances)
      .innerJoin(users, eq(users.id, payAdvances.teacherId))
      .where(teacherId ? eq(payAdvances.teacherId, teacherId) : undefined)
      .orderBy(desc(payAdvances.givenOn), desc(payAdvances.id));
    return rows.map(({ a, name }) => ({
      id: a.id,
      teacherId: a.teacherId,
      teacherName: name,
      amountPaise: a.amount,
      givenOn: a.givenOn,
      recoverPerMonthPaise: a.recoverPerMonth,
      recoveredPaise: a.recovered,
      outstandingPaise: a.amount - a.recovered,
      note: a.note,
      createdAt: a.createdAt.toISOString(),
    }));
  }

  async addAdvance(input: AdvanceInput, by: number) {
    await this.teacher(input.teacherId);
    if (input.givenOn > this.today()) badRequest('An advance cannot be dated in the future.');
    const [res] = await this.db.insert(payAdvances).values({
      teacherId: input.teacherId,
      amount: input.amountPaise,
      givenOn: input.givenOn,
      recoverPerMonth: input.recoverPerMonthPaise || null,
      note: input.note,
      createdBy: by,
      createdAt: this.s.now(),
    });
    return (await this.advances(input.teacherId)).find((a) => a.id === res.insertId)!;
  }

  async removeAdvance(id: number) {
    const [a] = await this.db.select().from(payAdvances).where(eq(payAdvances.id, id));
    if (!a) notFound('Advance');
    if (a.recovered > 0) conflict('Part of this advance is already taken back from pay.');
    const [held] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(payslipRecoveries)
      .where(eq(payslipRecoveries.advanceId, id));
    if (Number(held?.n)) conflict('A payslip is taking this advance back.');
    await this.db.delete(payAdvances).where(eq(payAdvances.id, id));
    return a;
  }

  // ---------------- Counting classes ----------------

  /** Every class in the month, for the given teachers (or all), with whether it was held. */
  private async classes(month: string, teacherIds?: number[]): Promise<ClassRow[]> {
    const { from, to } = monthRange(month);
    const slotTeacher = alias(users, 'slot_teacher');
    const rows = await this.db
      .select({
        sessionId: classSessions.id,
        teacherId: classSessions.teacherId,
        date: classSessions.date,
        startTime: classSessions.startTime,
        endTime: classSessions.endTime,
        status: classSessions.status,
        marked: sql<number>`(${attendanceSheets.sessionId} is not null)`,
        online: sql<number>`exists (select 1 from ${liveLinks} where ${liveLinks.sessionId} = ${classSessions.id} or (${classSessions.slotId} is not null and ${liveLinks.slotId} = ${classSessions.slotId}))`,
        slotTeacherId: timetableSlots.teacherId,
        slotTeacherName: slotTeacher.name,
        batchName: batches.name,
        subjectName: subjects.name,
      })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .innerJoin(subjects, eq(subjects.id, classSessions.subjectId))
      .leftJoin(attendanceSheets, eq(attendanceSheets.sessionId, classSessions.id))
      .leftJoin(timetableSlots, eq(timetableSlots.id, classSessions.slotId))
      .leftJoin(slotTeacher, eq(slotTeacher.id, timetableSlots.teacherId))
      .where(
        and(
          gte(classSessions.date, from),
          lte(classSessions.date, to),
          teacherIds ? inArray(classSessions.teacherId, teacherIds) : undefined,
        ),
      )
      .orderBy(asc(classSessions.date), asc(classSessions.startTime));
    return rows.map((r) => ({
      ...r,
      marked: Boolean(Number(r.marked)),
      online: Boolean(Number(r.online)),
    }));
  }

  private count(rows: ClassRow[], today: string): LectureCounts {
    const c = { ...EMPTY_COUNTS };
    for (const r of rows) {
      if (r.status === 'cancelled') {
        c.cancelled++;
        continue;
      }
      if (!isHeld(r)) {
        if (r.date <= today) c.unmarked++;
        continue;
      }
      const minutes = minutesOf(r.endTime) - minutesOf(r.startTime);
      if (r.online) {
        c.online++;
        c.onlineMinutes += minutes;
      } else {
        c.offline++;
        c.offlineMinutes += minutes;
      }
      if (r.slotTeacherId && r.slotTeacherId !== r.teacherId) c.substitute++;
    }
    return c;
  }

  private async openAdvances(teacherId: number, upTo: string) {
    const rows = await this.db
      .select()
      .from(payAdvances)
      .where(
        and(
          eq(payAdvances.teacherId, teacherId),
          lte(payAdvances.givenOn, upTo),
          sql`${payAdvances.amount} > ${payAdvances.recovered}`,
        ),
      )
      .orderBy(asc(payAdvances.givenOn), asc(payAdvances.id));
    return rows.map((a) => ({
      id: a.id,
      outstanding: a.amount - a.recovered,
      perMonth: a.recoverPerMonth,
    }));
  }

  /** Works out one payslip's numbers from its stored rule, counts and edits. */
  private async figure(
    slip: Pick<
      SlipRow,
      | 'payType'
      | 'monthly'
      | 'offlineRate'
      | 'onlineRate'
      | 'tdsPercent'
      | 'offlineLectures'
      | 'onlineLectures'
      | 'offlineMinutes'
      | 'onlineMinutes'
      | 'adjustments'
      | 'advanceOverride'
      | 'teacherId'
    >,
    month: string,
  ) {
    const pay = computePay(
      {
        type: slip.payType,
        monthlyPaise: slip.monthly,
        offlineRatePaise: slip.offlineRate,
        onlineRatePaise: slip.onlineRate,
        tdsPercent: Number(slip.tdsPercent),
      },
      {
        offline: slip.offlineLectures,
        online: slip.onlineLectures,
        offlineMinutes: slip.offlineMinutes,
        onlineMinutes: slip.onlineMinutes,
      },
      slip.adjustments,
    );
    const open = await this.openAdvances(slip.teacherId, monthRange(month).to);
    const plan = allocateRecovery(open, pay.available, slip.advanceOverride);
    const advanceRecovery = plan.reduce((sum, p) => sum + p.amount, 0);
    return { ...pay, plan, advanceRecovery, net: pay.available - advanceRecovery };
  }

  // ---------------- Runs ----------------

  private async runRow(id: number): Promise<RunRow> {
    const [r] = await this.db.select().from(payrollRuns).where(eq(payrollRuns.id, id));
    if (!r) notFound('Payroll month');
    return r;
  }

  async runs(): Promise<PayrollRun[]> {
    const rows = await this.db
      .select({
        r: payrollRuns,
        by: users.name,
        n: sql<number>`(select count(*) from ${payslips} where ${payslips.runId} = ${payrollRuns.id})`,
        gross: sql<string>`(select coalesce(sum(${payslips.gross}), 0) from ${payslips} where ${payslips.runId} = ${payrollRuns.id})`,
        tds: sql<string>`(select coalesce(sum(${payslips.tds}), 0) from ${payslips} where ${payslips.runId} = ${payrollRuns.id})`,
        adv: sql<string>`(select coalesce(sum(${payslips.advanceRecovery}), 0) from ${payslips} where ${payslips.runId} = ${payrollRuns.id})`,
        net: sql<string>`(select coalesce(sum(${payslips.net}), 0) from ${payslips} where ${payslips.runId} = ${payrollRuns.id})`,
      })
      .from(payrollRuns)
      .leftJoin(users, eq(users.id, payrollRuns.approvedBy))
      .orderBy(desc(payrollRuns.month));
    return rows.map(({ r, by, n, gross, tds, adv, net }) => ({
      id: r.id,
      month: r.month,
      status: r.status,
      teacherCount: Number(n),
      gross: Number(gross),
      tds: Number(tds),
      advances: Number(adv),
      net: Number(net),
      approvedAt: r.approvedAt?.toISOString() ?? null,
      approvedByName: by,
      paidOn: r.paidOn,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async createRun(month: string, by: number): Promise<PayrollRunDetail> {
    if (`${month}-01` > this.today()) badRequest('Payroll can be run for this month or earlier.');
    let id: number;
    try {
      const [res] = await this.db
        .insert(payrollRuns)
        .values({ month, createdBy: by, createdAt: this.s.now() });
      id = res.insertId;
    } catch (e) {
      if (isDuplicateKey(e)) conflict(`Payroll for ${monthLabel(month)} is already there.`);
      throw e;
    }
    await this.fill(id, month, new Map());
    return this.run(id);
  }

  /** (Re)builds a draft month's payslips from the rules and the classes held. */
  private async fill(runId: number, month: string, keep: Map<number, SlipRow>) {
    const rules = await this.db
      .select({ r: payRules })
      .from(payRules)
      .innerJoin(users, eq(users.id, payRules.teacherId))
      .where(eq(users.role, 'teacher'));
    const ids = rules.map((x) => x.r.teacherId);
    const classes = ids.length ? await this.classes(month, ids) : [];
    const today = this.today();
    const byTeacher = new Map<number, ClassRow[]>();
    for (const c of classes) byTeacher.set(c.teacherId, [...(byTeacher.get(c.teacherId) ?? []), c]);
    const kept: number[] = [];
    for (const { r } of rules) {
      const mine = byTeacher.get(r.teacherId) ?? [];
      const counts = this.count(mine, today);
      // A teacher paid only by the class, with no classes, gets no payslip.
      if (
        r.type !== 'fixed' &&
        r.type !== 'fixed_plus_lecture' &&
        !counts.offline &&
        !counts.online
      )
        continue;
      const prev = keep.get(r.teacherId);
      const base = {
        runId,
        teacherId: r.teacherId,
        payType: r.type,
        monthly: r.monthly,
        offlineRate: r.offlineRate,
        onlineRate: r.onlineRate,
        tdsPercent: r.tdsPercent,
        offlineLectures: counts.offline,
        onlineLectures: counts.online,
        offlineMinutes: counts.offlineMinutes,
        onlineMinutes: counts.onlineMinutes,
        substituteLectures: counts.substitute,
        cancelledLectures: counts.cancelled,
        unmarkedLectures: counts.unmarked,
        adjustments: prev?.adjustments ?? [],
        advanceOverride: prev?.advanceOverride ?? null,
        note: prev?.note ?? null,
      };
      const f = await this.figure(base, month);
      const figures = {
        lines: f.lines,
        gross: f.gross,
        taxable: f.taxable,
        tds: f.tds,
        advanceRecovery: f.advanceRecovery,
        net: f.net,
      };
      // Updated in place, so a payslip keeps its id (and its link) across recalculations.
      await this.db
        .insert(payslips)
        .values({ ...base, ...figures, createdAt: this.s.now() })
        .onDuplicateKeyUpdate({ set: { ...base, ...figures } });
      kept.push(r.teacherId);
    }
    await this.db
      .delete(payslips)
      .where(
        and(
          eq(payslips.runId, runId),
          kept.length ? notInArray(payslips.teacherId, kept) : undefined,
        ),
      );
  }

  private async draft(runId: number) {
    const run = await this.runRow(runId);
    if (run.status !== 'draft') conflict('This month is approved. Reopen it to make changes.');
    return run;
  }

  async recalculate(runId: number): Promise<PayrollRunDetail> {
    const run = await this.draft(runId);
    const old = await this.db.select().from(payslips).where(eq(payslips.runId, runId));
    await this.fill(runId, run.month, new Map(old.map((p) => [p.teacherId, p])));
    return this.run(runId);
  }

  private async slipsOut(rows: Array<{ p: SlipRow; name: string; phone: string }>, run: RunRow) {
    const owed = await this.outstandingBy(rows.map((r) => r.p.teacherId));
    return rows.map(({ p, name, phone }): Payslip => ({
      id: p.id,
      runId: p.runId,
      month: run.month,
      status: run.status,
      teacherId: p.teacherId,
      teacherName: name,
      teacherPhone: phone,
      payType: p.payType,
      rule: {
        monthlyPaise: p.monthly,
        offlineRatePaise: p.offlineRate,
        onlineRatePaise: p.onlineRate,
        tdsPercent: Number(p.tdsPercent),
      },
      lectures: {
        offline: p.offlineLectures,
        online: p.onlineLectures,
        offlineMinutes: p.offlineMinutes,
        onlineMinutes: p.onlineMinutes,
        substitute: p.substituteLectures,
        cancelled: p.cancelledLectures,
        unmarked: p.unmarkedLectures,
      },
      lines: p.lines,
      adjustments: p.adjustments,
      gross: p.gross,
      taxable: p.taxable,
      tds: p.tds,
      advances: p.advanceRecovery,
      net: p.net,
      // After approval the recovery is already taken off what is owed.
      advanceOutstanding: owed.get(p.teacherId) ?? 0,
      advanceOverride: p.advanceOverride,
      note: p.note,
      paidOn: p.paidOn,
      paymentMode: p.paymentMode,
      reference: p.reference,
    }));
  }

  async run(id: number): Promise<PayrollRunDetail> {
    const run = await this.runRow(id);
    const rows = await this.db
      .select({ p: payslips, name: users.name, phone: users.phone })
      .from(payslips)
      .innerJoin(users, eq(users.id, payslips.teacherId))
      .where(eq(payslips.runId, id))
      .orderBy(asc(users.name));
    const slips = await this.slipsOut(rows, run);
    const summary = (await this.runs()).find((r) => r.id === id)!;
    // Teachers who held classes but have no pay rule.
    const ruled = await this.db.select({ id: payRules.teacherId }).from(payRules);
    const ruledIds = new Set(ruled.map((r) => r.id));
    const all = await this.classes(run.month);
    const today = this.today();
    const missing = new Map<number, number>();
    for (const c of all)
      if (!ruledIds.has(c.teacherId) && isHeld(c) && c.date <= today)
        missing.set(c.teacherId, (missing.get(c.teacherId) ?? 0) + 1);
    const names = missing.size
      ? await this.db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, [...missing.keys()]))
      : [];
    return {
      ...summary,
      payslips: slips,
      missingRules: names.map((n) => ({
        teacherId: n.id,
        name: n.name,
        lectures: missing.get(n.id) ?? 0,
      })),
    };
  }

  async removeRun(id: number) {
    const run = await this.draft(id);
    await this.db.delete(payrollRuns).where(eq(payrollRuns.id, id));
    return run;
  }

  async approve(id: number, by: number): Promise<PayrollRunDetail> {
    const run = await this.draft(id);
    const slips = await this.db.select().from(payslips).where(eq(payslips.runId, id));
    if (!slips.length) conflict('There are no payslips to approve.');
    await this.db.transaction(async (tx) => {
      for (const p of slips) {
        // Recovery is worked out again now, from what each advance still owes.
        const f = await this.figure(p, run.month);
        for (const { advanceId, amount } of f.plan) {
          await tx.insert(payslipRecoveries).values({ payslipId: p.id, advanceId, amount });
          await tx
            .update(payAdvances)
            .set({ recovered: sql`${payAdvances.recovered} + ${amount}` })
            .where(eq(payAdvances.id, advanceId));
        }
        await tx
          .update(payslips)
          .set({ advanceRecovery: f.advanceRecovery, net: f.net })
          .where(eq(payslips.id, p.id));
      }
      await tx
        .update(payrollRuns)
        .set({ status: 'approved', approvedBy: by, approvedAt: this.s.now() })
        .where(eq(payrollRuns.id, id));
    });
    const out = await this.run(id);
    for (const p of out.payslips)
      await this.s.notifier.notify({
        template: 'payslip.ready',
        params: { month: monthLabel(run.month), amount: formatRupees(p.net) },
        userIds: [p.teacherId],
        channels: ['push', 'whatsapp'],
        source: `payslip:${p.id}`,
      });
    return out;
  }

  /** Back to draft, giving back what the payslips took from advances. */
  async reopen(id: number): Promise<PayrollRunDetail> {
    const run = await this.runRow(id);
    if (run.status !== 'approved')
      conflict(run.status === 'paid' ? 'This month is already paid.' : 'This month is a draft.');
    await this.db.transaction(async (tx) => {
      const taken = await tx
        .select({ r: payslipRecoveries })
        .from(payslipRecoveries)
        .innerJoin(payslips, eq(payslips.id, payslipRecoveries.payslipId))
        .where(eq(payslips.runId, id));
      for (const { r } of taken)
        await tx
          .update(payAdvances)
          .set({ recovered: sql`${payAdvances.recovered} - ${r.amount}` })
          .where(eq(payAdvances.id, r.advanceId));
      if (taken.length)
        await tx.delete(payslipRecoveries).where(
          inArray(
            payslipRecoveries.payslipId,
            taken.map((t) => t.r.payslipId),
          ),
        );
      await tx
        .update(payrollRuns)
        .set({ status: 'draft', approvedBy: null, approvedAt: null })
        .where(eq(payrollRuns.id, id));
    });
    return this.run(id);
  }

  async markPaid(id: number, input: MarkPaidInput) {
    const run = await this.runRow(id);
    if (run.status !== 'approved')
      conflict(run.status === 'paid' ? 'This month is already paid.' : 'Approve the month first.');
    if (input.paidOn > this.today()) badRequest('The payment date cannot be in the future.');
    await this.db
      .update(payslips)
      .set({ paidOn: input.paidOn, paymentMode: input.mode, reference: input.reference })
      .where(eq(payslips.runId, id));
    await this.db
      .update(payrollRuns)
      .set({ status: 'paid', paidOn: input.paidOn })
      .where(eq(payrollRuns.id, id));
    return this.run(id);
  }

  // ---------------- One payslip ----------------

  private async slipRow(id: number) {
    const [row] = await this.db
      .select({ p: payslips, run: payrollRuns, name: users.name, phone: users.phone })
      .from(payslips)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.runId))
      .innerJoin(users, eq(users.id, payslips.teacherId))
      .where(eq(payslips.id, id));
    if (!row) notFound('Payslip');
    return row;
  }

  /** The owner sees any payslip; a teacher sees their own once the month is approved. */
  async payslip(id: number, viewer: { id: number; canManage: boolean }): Promise<PayslipDetail> {
    const row = await this.slipRow(id);
    if (!viewer.canManage) {
      if (row.p.teacherId !== viewer.id || row.run.status === 'draft') notFound('Payslip');
    }
    const [slip] = await this.slipsOut([row], row.run);
    const all = await this.classes(row.run.month, [row.p.teacherId]);
    const today = this.today();
    const classes: PayslipClass[] = all
      .filter((c) => c.status === 'cancelled' || isHeld(c) || c.date <= today)
      .map((c) => ({
        sessionId: c.sessionId,
        date: c.date,
        startTime: c.startTime,
        endTime: c.endTime,
        minutes: minutesOf(c.endTime) - minutesOf(c.startTime),
        batchName: c.batchName,
        subjectName: c.subjectName,
        online: c.online,
        substituteFor:
          c.slotTeacherId && c.slotTeacherId !== c.teacherId ? c.slotTeacherName : null,
        status: c.status === 'cancelled' ? 'cancelled' : isHeld(c) ? 'paid' : 'unmarked',
      }));
    const institute = await this.s.settings.get('institute');
    return {
      ...slip!,
      classes,
      institute: {
        name: institute.legalName || institute.name,
        address:
          [institute.address, institute.city, institute.pincode].filter(Boolean).join(', ') || null,
        pan: institute.pan || null,
      },
    };
  }

  async editPayslip(
    id: number,
    input: { adjustments: Adjustment[]; advanceRecoveryPaise: number | null; note: string | null },
  ): Promise<PayslipDetail> {
    const row = await this.slipRow(id);
    if (row.run.status !== 'draft') conflict('This month is approved. Reopen it to make changes.');
    const next = {
      ...row.p,
      adjustments: input.adjustments,
      advanceOverride: input.advanceRecoveryPaise,
    };
    const f = await this.figure(next, row.run.month);
    if (input.advanceRecoveryPaise !== null && f.advanceRecovery < input.advanceRecoveryPaise)
      badRequest(
        `Only ${formatRupees(f.advanceRecovery)} can be taken back this month (advances owed, or pay left after TDS).`,
      );
    await this.db
      .update(payslips)
      .set({
        adjustments: input.adjustments,
        advanceOverride: input.advanceRecoveryPaise,
        note: input.note,
        lines: f.lines,
        gross: f.gross,
        taxable: f.taxable,
        tds: f.tds,
        advanceRecovery: f.advanceRecovery,
        net: f.net,
      })
      .where(eq(payslips.id, id));
    return this.payslip(id, { id: 0, canManage: true });
  }

  /** A teacher's own approved payslips, newest first. */
  async mine(teacherId: number): Promise<Payslip[]> {
    const rows = await this.db
      .select({ p: payslips, run: payrollRuns, name: users.name, phone: users.phone })
      .from(payslips)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payslips.runId))
      .innerJoin(users, eq(users.id, payslips.teacherId))
      .where(
        and(eq(payslips.teacherId, teacherId), inArray(payrollRuns.status, ['approved', 'paid'])),
      )
      .orderBy(desc(payrollRuns.month));
    const out: Payslip[] = [];
    for (const r of rows) out.push(...(await this.slipsOut([r], r.run)));
    return out;
  }

  /** For the teacher's own screens: what is coming this month so far (classes only, no pay). */
  async myMonth(teacherId: number, month: string): Promise<LectureCounts> {
    return this.count(await this.classes(month, [teacherId]), this.today());
  }
}
