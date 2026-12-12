import type {
  Advance,
  PayRule,
  PayrollRunDetail,
  Payslip,
  PayslipDetail,
  TeacherPay,
} from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { attendanceSheets, classSessions, liveLinks, timetableSlots } from '../src/db/schema';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';

const rs = (rupees: number) => rupees * 100;

describeDb('teacher payroll', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let meera: number;
  let ravi: { id: number; token: string };
  let run: PayrollRunDetail;

  /** One class straight into the table, as the timetable would have made it. */
  async function session(
    date: string,
    opts: {
      teacherId?: number;
      slotId?: number | null;
      status?: 'scheduled' | 'completed' | 'cancelled';
      start?: string;
      end?: string;
      marked?: boolean;
      online?: boolean;
    } = {},
  ) {
    const [res] = await t.db.insert(classSessions).values({
      slotId: opts.slotId ?? null,
      batchId: a.batch.id,
      subjectId: a.physics.id,
      teacherId: opts.teacherId ?? meera,
      date,
      startTime: opts.start ?? '10:00',
      endTime: opts.end ?? '11:00',
      status: opts.status ?? 'scheduled',
      originDate: date,
    });
    const id = res.insertId;
    if (opts.marked)
      await t.db
        .insert(attendanceSheets)
        .values({ sessionId: id, markedBy: meera, markedAt: t.clock.now() });
    if (opts.online)
      await t.db
        .insert(liveLinks)
        .values({ sessionId: id, provider: 'zoom', url: 'https://zoom.us/j/1' });
    return id;
  }

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    meera = t.users.teacher.id;
    const r = await t.newUser('Teacher Ravi', '+919800000201', 'teacher');
    ravi = { id: r.user.id, token: r.token };
    const [slot] = await t.db.insert(timetableSlots).values({
      batchId: a.batch.id,
      subjectId: a.physics.id,
      teacherId: meera,
      weekday: 6,
      startTime: '10:00',
      endTime: '11:00',
      effectiveFrom: '2026-06-01',
    });
    // November: two classes at the centre (one completed, one only marked), one online,
    // one cancelled, one never marked, and one Ravi took for Meera.
    await session('2026-11-02', { status: 'completed' });
    await session('2026-11-03', { marked: true, end: '11:30' });
    await session('2026-11-04', { status: 'cancelled' });
    await session('2026-11-05');
    await session('2026-11-06', { status: 'completed', online: true });
    await session('2026-11-07', { teacherId: ravi.id, slotId: slot.insertId, status: 'completed' });
    // December is not part of November's pay.
    await session('2026-12-01', { status: 'completed' });
  }, 60_000);

  afterAll(async () => {
    await t?.close();
  });

  it('keeps pay to the owner', async () => {
    for (const who of ['teacher', 'frontDesk'] as const) {
      expect((await t.call(who, 'GET', '/payroll/teachers')).status).toBe(403);
      expect((await t.call(who, 'GET', '/payroll/runs')).status).toBe(403);
    }
    expect((await t.call('student', 'GET', '/me/payslips')).status).toBe(403);
  });

  it('sets pay rules and advances', async () => {
    const bad = await t.call('owner', 'PUT', `/payroll/teachers/${meera}/rule`, { type: 'fixed' });
    expect(bad.status).toBe(400);
    expect(
      (
        await t.call('owner', 'PUT', `/payroll/teachers/${t.users.student.id}/rule`, {
          type: 'fixed',
          monthlyPaise: rs(1000),
        })
      ).status,
    ).toBe(404);
    const rule = await t.ok<PayRule>('owner', 'PUT', `/payroll/teachers/${meera}/rule`, {
      type: 'fixed_plus_lecture',
      monthlyPaise: rs(20000),
      offlineRatePaise: rs(500),
      onlineRatePaise: rs(400),
      tdsPercent: 10,
    });
    expect(rule).toMatchObject({ type: 'fixed_plus_lecture', tdsPercent: 10 });

    const adv = await t.ok<Advance>('owner', 'POST', '/payroll/advances', {
      teacherId: meera,
      amountPaise: rs(5000),
      givenOn: '2026-10-15',
      recoverPerMonthPaise: rs(2000),
      note: 'Diwali',
    });
    expect(adv).toMatchObject({ outstandingPaise: rs(5000), teacherName: 'Teacher Meera' });
    expect(
      (
        await t.call('owner', 'POST', '/payroll/advances', {
          teacherId: meera,
          amountPaise: rs(100),
          givenOn: '2027-01-01',
        })
      ).status,
    ).toBe(400);

    const { items } = await t.ok<{ items: TeacherPay[] }>('owner', 'GET', '/payroll/teachers');
    expect(items.find((x) => x.teacherId === meera)).toMatchObject({
      advanceOutstanding: rs(5000),
      rule: { monthlyPaise: rs(20000) },
    });
    expect(items.find((x) => x.teacherId === ravi.id)?.rule).toBeNull();
  });

  it('counts the classes held and works out the payslip', async () => {
    expect((await t.call('owner', 'POST', '/payroll/runs', { month: '2027-01' })).status).toBe(400);
    run = await t.ok<PayrollRunDetail>('owner', 'POST', '/payroll/runs', { month: '2026-11' });
    expect(run.status).toBe('draft');
    expect(run.missingRules).toEqual([{ teacherId: ravi.id, name: 'Teacher Ravi', lectures: 1 }]);
    expect(run.payslips).toHaveLength(1);
    const slip = run.payslips[0]!;
    expect(slip.lectures).toEqual({
      offline: 2,
      online: 1,
      offlineMinutes: 150,
      onlineMinutes: 60,
      substitute: 0,
      cancelled: 1,
      unmarked: 1,
    });
    // 20,000 + 2 × 500 + 1 × 400 = 21,400; TDS 2,140; advance 2,000.
    expect(slip).toMatchObject({
      gross: rs(21400),
      tds: rs(2140),
      advances: rs(2000),
      net: rs(17260),
    });
    expect(slip.lines.map((l) => l.kind)).toEqual(['basic', 'offline', 'online']);
    expect((await t.call('owner', 'POST', '/payroll/runs', { month: '2026-11' })).status).toBe(409);
  });

  it('adds a teacher and recalculates, keeping edits', async () => {
    const slip = run.payslips[0]!;
    const edited = await t.ok<PayslipDetail>('owner', 'PUT', `/payslips/${slip.id}`, {
      adjustments: [
        { kind: 'bonus', label: 'Results bonus', amountPaise: rs(1000) },
        { kind: 'deduction', label: 'Late arrival', amountPaise: rs(400) },
      ],
      advanceRecoveryPaise: 0,
    });
    // Gross 22,400; taxable 22,000; TDS 2,200; no advance this month.
    expect(edited).toMatchObject({
      gross: rs(22400),
      taxable: rs(22000),
      tds: rs(2200),
      advances: 0,
      net: rs(19800),
    });
    expect(edited.classes.map((c) => c.status)).toEqual([
      'paid',
      'paid',
      'cancelled',
      'unmarked',
      'paid',
    ]);
    expect(edited.institute.name).toBeTruthy();
    expect(
      (await t.call('owner', 'PUT', `/payslips/${slip.id}`, { advanceRecoveryPaise: rs(9000) }))
        .status,
    ).toBe(400);

    await t.ok('owner', 'PUT', `/payroll/teachers/${ravi.id}/rule`, {
      type: 'per_hour',
      offlineRatePaise: rs(600),
      tdsPercent: 10,
    });
    run = await t.ok<PayrollRunDetail>(
      'owner',
      'POST',
      `/payroll/runs/${run.id}/recalculate`,
      {},
      200,
    );
    expect(run.missingRules).toEqual([]);
    const byName = Object.fromEntries(run.payslips.map((p) => [p.teacherName, p]));
    expect(byName['Teacher Meera']).toMatchObject({ net: rs(19800), advanceOverride: 0 });
    expect(byName['Teacher Ravi']).toMatchObject({
      gross: rs(600),
      tds: rs(60),
      net: rs(540),
      lectures: expect.objectContaining({ substitute: 1, offline: 1 }),
    });
    expect(run).toMatchObject({ teacherCount: 2, net: rs(20340) });

    // Back to the advance's own monthly amount.
    await t.ok('owner', 'PUT', `/payslips/${slip.id}`, {
      adjustments: [{ kind: 'bonus', label: 'Results bonus', amountPaise: rs(1000) }],
    });
  });

  it('shows a teacher only their own approved payslips', async () => {
    const slip = run.payslips.find((p) => p.teacherId === meera)!;
    expect((await t.call('teacher', 'GET', `/payslips/${slip.id}`)).status).toBe(404);
    expect((await t.ok<{ items: Payslip[] }>('teacher', 'GET', '/me/payslips')).items).toEqual([]);

    run = await t.ok<PayrollRunDetail>('owner', 'POST', `/payroll/runs/${run.id}/approve`, {}, 200);
    expect(run.status).toBe('approved');
    expect((await t.call('owner', 'PUT', `/payslips/${slip.id}`, {})).status).toBe(409);
    const meeraSlip = run.payslips.find((p) => p.teacherId === meera)!;
    // 22,400 − 2,240 TDS − 2,000 advance.
    expect(meeraSlip).toMatchObject({
      net: rs(18160),
      advances: rs(2000),
      advanceOutstanding: rs(3000),
    });

    const mine = await t.ok<{ items: Payslip[] }>('teacher', 'GET', '/me/payslips');
    expect(mine.items.map((p) => p.net)).toEqual([rs(18160)]);
    expect((await t.ok<PayslipDetail>('teacher', 'GET', `/payslips/${slip.id}`)).net).toBe(
      rs(18160),
    );
    expect((await t.call(ravi.token, 'GET', `/payslips/${slip.id}`)).status).toBe(404);
    expect((await t.call('parent', 'GET', `/payslips/${slip.id}`)).status).toBe(403);
    await t.runJobs();
    expect(t.providers.whatsapp.sent.filter((m) => m.template === 'payslip_ready')).toHaveLength(2);

    const held = await t.ok<{ offline: number }>(
      'teacher',
      'GET',
      '/me/classes-held?month=2026-11',
    );
    expect(held.offline).toBe(2);
  });

  it('gives back advances when reopened, then marks paid', async () => {
    const [adv] = (
      await t.ok<{ items: Advance[] }>('owner', 'GET', `/payroll/advances?teacherId=${meera}`)
    ).items;
    expect(adv).toMatchObject({ recoveredPaise: rs(2000) });
    expect((await t.call('owner', 'DELETE', `/payroll/advances/${adv!.id}`)).status).toBe(409);

    await t.ok('owner', 'POST', `/payroll/runs/${run.id}/reopen`, {}, 200);
    const after = (await t.ok<{ items: Advance[] }>('owner', 'GET', '/payroll/advances')).items[0];
    expect(after).toMatchObject({ recoveredPaise: 0, outstandingPaise: rs(5000) });

    expect(
      (await t.call('owner', 'POST', `/payroll/runs/${run.id}/paid`, { paidOn: '2026-12-05' }))
        .status,
    ).toBe(409);
    await t.ok('owner', 'POST', `/payroll/runs/${run.id}/approve`, {}, 200);
    run = await t.ok<PayrollRunDetail>(
      'owner',
      'POST',
      `/payroll/runs/${run.id}/paid`,
      {
        paidOn: '2026-12-05',
        mode: 'upi',
        reference: 'UPI-778',
      },
      200,
    );
    expect(run).toMatchObject({ status: 'paid', paidOn: '2026-12-05' });
    expect(run.payslips.every((p) => p.paymentMode === 'upi' && p.paidOn === '2026-12-05')).toBe(
      true,
    );
    expect((await t.call('owner', 'POST', `/payroll/runs/${run.id}/reopen`, {})).status).toBe(409);
    expect((await t.call('owner', 'DELETE', `/payroll/runs/${run.id}`)).status).toBe(409);

    const runs = await t.ok<{ items: Array<{ month: string; status: string }> }>(
      'owner',
      'GET',
      '/payroll/runs',
    );
    expect(runs.items).toEqual([expect.objectContaining({ month: '2026-11', status: 'paid' })]);
  });

  it('deletes a draft month', async () => {
    const draft = await t.ok<PayrollRunDetail>('owner', 'POST', '/payroll/runs', {
      month: '2026-12',
    });
    // Per-hour Ravi had no December class, so only Meera gets a payslip.
    expect(draft.payslips.map((p) => p.teacherName)).toEqual(['Teacher Meera']);
    await t.ok('owner', 'DELETE', `/payroll/runs/${draft.id}`, undefined, 204);
    expect((await t.call('owner', 'GET', `/payroll/runs/${draft.id}`)).status).toBe(404);
  });
});
