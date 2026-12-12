import type {
  Batch,
  CentreOverview,
  DashboardSummary,
  DueRow,
  Enquiry,
  FeePlan,
  MyCentres,
  Page,
  StaffCentres,
  Student,
  StudentFee,
  StudentListItem,
} from '@coaching/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
const rupees = (n: number) => n * 100;

// The test clock starts on Saturday 2026-12-12 (15:30 in India).
describeDb('multi-centre: staff tied to centres, scoped lists and the comparison', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let north: { id: number };
  let northBatch: Batch;
  let kabir: Student;
  let aarav: Student;
  let meera: Student;

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    north = await t.ok<{ id: number }>('owner', 'POST', '/centres', {
      name: 'North centre',
      code: 'north',
    });
    northBatch = await t.ok<Batch>('owner', 'POST', '/batches', {
      name: 'JEE 2028 North',
      code: 'jee28-n',
      courseId: a.course.id,
      centreId: north.id,
      academicYearId: a.year.id,
      startsOn: '2026-06-01',
      endsOn: '2027-03-31',
      capacity: 40,
      teachers: [],
    });
    kabir = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Kabir Rao', phone: PHONES.student },
      guardians: [{ name: 'Sunita Rao', phone: PHONES.parent, relation: 'mother' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-01',
      consents,
    });
    // No centre on the record: Aarav counts at North through his batch.
    aarav = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Aarav Shah' },
      guardians: [{ name: 'Nikhil Shah', phone: '9811111111', relation: 'father' }],
      batchIds: [northBatch.id],
      joinedOn: '2026-12-02',
      consents,
    });
    // North on the record and no batch yet.
    meera = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Meera Iyer', centreId: north.id },
      guardians: [{ name: 'Lata Iyer', phone: '9822222222', relation: 'mother' }],
      batchIds: [],
      joinedOn: '2026-11-20',
      consents,
    });
    for (const [studentName, phone, centreId] of [
      ['Riya Main', '9833333331', a.centre.id],
      ['Ishan North', '9833333332', north.id],
      ['Walk In', '9833333333', null],
    ] as const) {
      await t.ok('frontDesk', 'POST', '/enquiries', { studentName, phone, centreId });
    }
    const plan = await t.ok<FeePlan>('owner', 'POST', '/fee-plans', {
      name: 'JEE two-year',
      courseId: a.course.id,
      instalments: [
        { label: 'Admission', dueOn: '2026-12-01', amount: rupees(30_000) },
        { label: 'Term 2', dueOn: '2027-03-01', amount: rupees(30_000) },
      ],
    });
    await t.ok<StudentFee>('owner', 'POST', `/students/${kabir.id}/fees`, { planId: plan.id });
    const aaravFee = await t.ok<StudentFee>('owner', 'POST', `/students/${aarav.id}/fees`, {
      planId: plan.id,
    });
    await t.ok('frontDesk', 'POST', '/payments', {
      studentFeeId: aaravFee.id,
      amount: rupees(10_000),
      mode: 'cash',
      receivedOn: '2026-12-12',
    });
  });
  afterAll(async () => {
    await t?.close();
  });

  const names = (p: Page<StudentListItem>) => p.items.map((s) => s.name).sort();

  describe('before anyone is tied to a centre', () => {
    it('shows every centre to everyone', async () => {
      const mine = await t.ok<MyCentres>('frontDesk', 'GET', '/me/centres');
      expect(mine.all).toBe(true);
      expect(mine.items.map((c) => c.code).sort()).toEqual(['MAIN', 'NORTH']);
      const all = await t.ok<Page<StudentListItem>>('frontDesk', 'GET', '/students');
      expect(all.total).toBe(3);
    });

    it('lets the owner narrow lists to one centre', async () => {
      const northOnly = await t.ok<Page<StudentListItem>>(
        'owner',
        'GET',
        `/students?centreId=${north.id}`,
      );
      expect(names(northOnly)).toEqual(['Aarav Shah', 'Meera Iyer']);
      const mainOnly = await t.ok<Page<StudentListItem>>(
        'owner',
        'GET',
        `/students?centreId=${a.centre.id}`,
      );
      expect(names(mainOnly)).toEqual(['Kabir Rao']);
    });
  });

  describe('tying staff to centres', () => {
    it('is for the super admin, and only for front desk and teacher accounts', async () => {
      const url = `/users/${t.users.frontDesk.id}/centres`;
      expect((await t.call('frontDesk', 'PUT', url, { centreIds: [north.id] })).status).toBe(403);
      expect(
        (
          await t.call('superAdmin', 'PUT', `/users/${t.users.parent.id}/centres`, {
            centreIds: [north.id],
          })
        ).status,
      ).toBe(400);
      expect((await t.call('superAdmin', 'PUT', url, { centreIds: [99_999] })).status).toBe(400);
      const saved = await t.ok<StaffCentres>(
        'superAdmin',
        'PUT',
        url,
        { centreIds: [north.id] },
        200,
      );
      expect(saved.centreIds).toEqual([north.id]);
      expect(await t.ok<StaffCentres>('superAdmin', 'GET', url)).toEqual(saved);
    });

    it("shows the desk only North's students, batches, dues and enquiries", async () => {
      const mine = await t.ok<MyCentres>('frontDesk', 'GET', '/me/centres');
      expect(mine).toMatchObject({ all: false, items: [{ code: 'NORTH' }] });

      const students = await t.ok<Page<StudentListItem>>('frontDesk', 'GET', '/students');
      expect(names(students)).toEqual(['Aarav Shah', 'Meera Iyer']);
      expect((await t.call('frontDesk', 'GET', `/students/${kabir.id}`)).status).toBe(404);
      expect((await t.call('frontDesk', 'GET', `/students/${meera.id}`)).status).toBe(200);
      expect((await t.call('frontDesk', 'GET', `/students?centreId=${a.centre.id}`)).status).toBe(
        403,
      );

      const batches = await t.ok<{ items: Batch[] }>('frontDesk', 'GET', '/batches');
      expect(batches.items.map((b) => b.code)).toEqual(['JEE28-N']);

      const dues = await t.ok<DueRow[]>('frontDesk', 'GET', '/fees/dues?when=overdue');
      expect([...new Set(dues.map((d) => d.studentName))]).toEqual(['Aarav Shah']);

      // Walk-ins with no centre yet show at every desk.
      const enquiries = await t.ok<Page<Enquiry>>('frontDesk', 'GET', '/enquiries');
      expect(enquiries.items.map((e) => e.studentName).sort()).toEqual(['Ishan North', 'Walk In']);
    });

    it("gives the desk's home screen North's numbers", async () => {
      const desk = await t.ok<DashboardSummary>('frontDesk', 'GET', '/dashboard');
      expect(desk.people).toMatchObject({ activeStudents: 2, admissionsThisMonth: 1 });
      expect(desk.money).toMatchObject({
        collectedToday: rupees(10_000),
        collectedThisMonth: rupees(10_000),
        overdueStudents: 1,
      });
      const owner = await t.ok<DashboardSummary>('owner', 'GET', '/dashboard');
      expect(owner.people?.activeStudents).toBe(3);
      expect(owner.money?.overdueStudents).toBe(2);
    });
  });

  describe('comparing centres', () => {
    it('puts the month side by side for the owner', async () => {
      const o = await t.ok<CentreOverview>('owner', 'GET', '/centres/overview?month=2026-12');
      const byCode = Object.fromEntries(o.rows.map((r) => [r.code, r]));
      expect(byCode.NORTH).toMatchObject({
        activeStudents: 2,
        newAdmissions: 1,
        openEnquiries: 1,
        activeBatches: 1,
        collected: rupees(10_000),
        overdue: rupees(30_000 * 1.18 - 10_000),
      });
      expect(byCode.MAIN).toMatchObject({
        activeStudents: 1,
        collected: 0,
        overdue: rupees(30_000 * 1.18),
      });
      // The walk-in with no centre counts only in the total.
      expect(o.totals).toMatchObject({
        activeStudents: 3,
        openEnquiries: 3,
        collected: rupees(10_000),
      });
    });

    it('is for people who can see reports', async () => {
      expect((await t.call('frontDesk', 'GET', '/centres/overview')).status).toBe(403);
      expect((await t.call('teacher', 'GET', '/centres/overview')).status).toBe(403);
    });

    it('lets the owner untie the desk again', async () => {
      await t.ok(
        'superAdmin',
        'PUT',
        `/users/${t.users.frontDesk.id}/centres`,
        { centreIds: [] },
        200,
      );
      const all = await t.ok<Page<StudentListItem>>('frontDesk', 'GET', '/students');
      expect(all.total).toBe(3);
    });
  });
});
