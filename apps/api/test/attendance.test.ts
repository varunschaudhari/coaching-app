import type {
  AttendanceOverview,
  AttendanceReport,
  ClassSession,
  MyAttendance,
  SessionAttendance,
  Student,
  StudentAttendance,
  TimetableSlot,
} from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { PHONES } from './helpers';
import { seedAcademics, type AcademicsSeed } from './fixtures';

const consents = { whatsapp: true, photo: false, dataProcessing: true };

// The test clock starts on Saturday 2026-12-12 (15:30 in India).
describeDb('attendance: marking, absent alerts, reports', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kabir: Student;
  let aarav: Student;
  let today: ClassSession;
  let lastWeek: ClassSession;
  let monday: ClassSession;
  let evening: ClassSession;

  const sessionOn = async (date: string, subjectId: number) => {
    const { items } = await t.ok<{ items: ClassSession[] }>(
      'owner',
      'GET',
      `/timetable/sessions?from=${date}&to=${date}&batchId=${a.batch.id}`,
    );
    return items.find((s) => s.subjectId === subjectId)!;
  };

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    const slot = (weekday: number, subjectId: number, startTime: string, endTime: string) =>
      t.ok<TimetableSlot>('owner', 'POST', '/timetable/slots', {
        batchId: a.batch.id,
        subjectId,
        teacherId: t.users.teacher.id,
        roomId: a.room1.id,
        weekday,
        startTime,
        endTime,
        effectiveFrom: '2026-12-01',
      });
    await slot(6, a.physics.id, '09:00', '10:30');
    await slot(6, a.chemistry.id, '17:00', '18:00');
    await slot(1, a.physics.id, '09:00', '10:30');
    kabir = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Kabir Rao', phone: PHONES.student },
      guardians: [{ name: 'Sunita Rao', phone: PHONES.parent, relation: 'mother' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-01',
      consents,
    });
    aarav = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Aarav Shah' },
      guardians: [{ name: 'Nikhil Shah', phone: '9811111111', relation: 'father' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-01',
      consents,
    });
    // Listing the range creates the classes from the weekly slots.
    await t.ok(
      'owner',
      'GET',
      `/timetable/sessions?from=2026-12-01&to=2026-12-14&batchId=${a.batch.id}`,
    );
    today = await sessionOn('2026-12-12', a.physics.id);
    evening = await sessionOn('2026-12-12', a.chemistry.id);
    lastWeek = await sessionOn('2026-12-05', a.physics.id);
    monday = await sessionOn('2026-12-14', a.physics.id);
    // Admission welcomes go out first, so later checks only see attendance messages.
    await t.runJobs();
  });
  afterAll(async () => {
    await t?.close();
  });

  it("shows the class's students to its teacher", async () => {
    const sheet = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${today.id}`,
    );
    expect(sheet.students.map((s) => [s.name, s.status])).toEqual([
      ['Aarav Shah', null],
      ['Kabir Rao', null],
    ]);
    expect(sheet).toMatchObject({ editable: true, markedAt: null });
    const other = await t.newUser('Teacher Arjun', '+919833333333', 'teacher');
    expect((await t.call(other.token, 'GET', `/attendance/sessions/${today.id}`)).status).toBe(403);
    expect((await t.call('parent', 'GET', `/attendance/sessions/${today.id}`)).status).toBe(403);
  });

  it('refuses future classes and students from other batches', async () => {
    const entries = [{ studentId: kabir.id, status: 'present' }];
    expect(
      (await t.call('teacher', 'PUT', `/attendance/sessions/${monday.id}`, { entries })).status,
    ).toBe(400);
    expect(
      (
        await t.call('teacher', 'PUT', `/attendance/sessions/${today.id}`, {
          entries: [{ studentId: 99_999, status: 'present' }],
        })
      ).status,
    ).toBe(400);
  });

  it('lists past classes still waiting for attendance', async () => {
    const o = await t.ok<AttendanceOverview>(
      'owner',
      'GET',
      '/attendance/overview?date=2026-12-12',
    );
    expect(o.sessions.map((s) => [s.subjectName, s.marked, s.expected])).toEqual([
      ['Physics', false, 2],
      ['Chemistry', false, 2],
    ]);
    expect(o.unmarked.map((u) => [u.date, u.subjectName])).toEqual([
      ['2026-12-07', 'Physics'],
      ['2026-12-05', 'Physics'],
      ['2026-12-05', 'Chemistry'],
    ]);
  });

  it('marks a class and tells parents of an absence once', async () => {
    const res = await t.ok<SessionAttendance & { alerted: number }>(
      'teacher',
      'PUT',
      `/attendance/sessions/${today.id}`,
      {
        entries: [
          { studentId: kabir.id, status: 'absent' },
          { studentId: aarav.id, status: 'present' },
        ],
      },
      200,
    );
    expect(res.alerted).toBe(1);
    expect(res.counts).toMatchObject({ present: 1, absent: 1, total: 2, percent: 50 });
    expect(res.markedByName).toBe('Teacher Meera');
    await t.runJobs();
    const sent = t.providers.whatsapp.sent.filter((m) => m.template === 'attendance_absent');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ phone: PHONES.parent });
    expect(sent[0]!.text).toContain('Kabir Rao was absent for Physics on 12 Dec 2026');

    // Correcting and re-saving does not message the parent again.
    const again = await t.ok<{ alerted: number }>(
      'teacher',
      'PUT',
      `/attendance/sessions/${today.id}`,
      { entries: [{ studentId: kabir.id, status: 'absent', note: 'Unwell' }] },
      200,
    );
    expect(again.alerted).toBe(0);
    await t.runJobs();
    expect(
      t.providers.whatsapp.sent.filter((m) => m.template === 'attendance_absent'),
    ).toHaveLength(1);
  });

  it('lets teachers change attendance only for a few days', async () => {
    const entries = [
      { studentId: kabir.id, status: 'present' },
      { studentId: aarav.id, status: 'late' },
    ];
    // 12-05 is seven days ago; the default window is three days.
    expect(
      (await t.call('teacher', 'PUT', `/attendance/sessions/${lastWeek.id}`, { entries })).status,
    ).toBe(403);
    const sheet = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${lastWeek.id}`,
    );
    expect(sheet.editable).toBe(false);
    const res = await t.ok<{ alerted: number }>(
      'owner',
      'PUT',
      `/attendance/sessions/${lastWeek.id}`,
      { entries },
      200,
    );
    expect(res.alerted).toBe(0);
  });

  it('cannot mark a cancelled class', async () => {
    const cancelled = await sessionOn('2026-12-07', a.physics.id);
    await t.call('owner', 'POST', `/timetable/sessions/${cancelled.id}/cancel`, {
      reason: 'Teacher unwell',
      notify: false,
    });
    const res = await t.call('owner', 'PUT', `/attendance/sessions/${cancelled.id}`, {
      entries: [{ studentId: kabir.id, status: 'present' }],
    });
    expect(res.status).toBe(409);
  });

  it('reports attendance for a batch, lowest first, and as CSV', async () => {
    const r = await t.ok<AttendanceReport>(
      'teacher',
      'GET',
      `/attendance/report?batchId=${a.batch.id}&from=2026-12-01&to=2026-12-12`,
    );
    expect(r.sessions).toBe(2);
    expect(r.lowPercent).toBe(75);
    expect(r.rows.map((x) => [x.name, x.present, x.late, x.absent, x.percent])).toEqual([
      ['Kabir Rao', 1, 0, 1, 50],
      ['Aarav Shah', 1, 1, 0, 100],
    ]);
    expect(r.average).toBe(75);
    const file = await t.call(
      'owner',
      'GET',
      `/attendance/report.csv?batchId=${a.batch.id}&from=2026-12-01&to=2026-12-12`,
    );
    expect(file.status).toBe(200);
    expect(file.raw.startsWith('\uFEFF')).toBe(true);
    expect(file.headers['content-type']).toContain('text/csv');
    expect(file.raw).toContain('"Kabir Rao","ADM-2026-0001","1","0","1","0","50"');
    const stranger = await t.newUser('Teacher Neha', '+919844444444', 'teacher');
    expect(
      (
        await t.call(
          stranger.token,
          'GET',
          `/attendance/report?batchId=${a.batch.id}&from=2026-12-01&to=2026-12-12`,
        )
      ).status,
    ).toBe(403);
  });

  it("shows a student's attendance to the family and the teacher only", async () => {
    const mine = await t.ok<StudentAttendance>('parent', 'GET', `/students/${kabir.id}/attendance`);
    expect(mine.counts).toMatchObject({ present: 1, absent: 1, percent: 50 });
    expect(mine.recent[0]).toMatchObject({
      date: '2026-12-12',
      status: 'absent',
      note: 'Unwell',
      subjectName: 'Physics',
    });
    expect(mine.bySubject).toEqual([
      expect.objectContaining({ subjectName: 'Physics', percent: 50 }),
    ]);
    expect((await t.call('parent', 'GET', `/students/${aarav.id}/attendance`)).status).toBe(403);
    expect((await t.call('teacher', 'GET', `/students/${aarav.id}/attendance`)).status).toBe(200);
    const me = await t.ok<MyAttendance>('student', 'GET', '/me/attendance');
    expect(me.students).toEqual([expect.objectContaining({ name: 'Kabir Rao' })]);
  });

  it("nudges the teacher in the evening about today's unmarked class", async () => {
    await t.ok(
      'teacher',
      'POST',
      '/me/push-tokens',
      { token: 'ExponentPushToken[meera]', platform: 'android' },
      204,
    );
    t.clock.current = new Date('2026-12-12T14:00:00Z'); // 19:30 in India
    const before = t.providers.push.sent.length;
    await t.runJobs();
    await t.runJobs();
    const pushes = t.providers.push.sent
      .slice(before)
      .filter((p) => p.message.title === 'Attendance not marked');
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.message.body).toContain('1 of your classes');
    expect(pushes[0]!.tokens).toEqual(['ExponentPushToken[meera]']);
    const sheet = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${evening.id}`,
    );
    expect(sheet.markedAt).toBeNull();
  });
});
