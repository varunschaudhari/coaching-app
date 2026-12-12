import type { QrScanResult, QrWindowState, SessionAttendance, Student } from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { classSessions } from '../src/db/schema';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
/** 15:30 in India on Saturday 12 December. */
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, 12, h! - 5, m! - 30));
};

describeDb('QR attendance', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kabir: Student;
  let aarav: Student;
  let diya: Student;
  let aaravToken: string;
  let otherToken: string;
  let classId: number;
  let laterId: number;

  async function session(start: string, end: string, teacherId = t.users.teacher.id) {
    const [res] = await t.db.insert(classSessions).values({
      batchId: a.batch.id,
      subjectId: a.physics.id,
      teacherId,
      date: '2026-12-12',
      startTime: start,
      endTime: end,
      status: 'scheduled',
      originDate: '2026-12-12',
    });
    return res.insertId;
  }

  const qrState = () => t.ok<QrWindowState>('teacher', 'GET', `/attendance/sessions/${classId}/qr`);
  const scan = (who: string, text: string, status = 200, deviceId?: string) =>
    t.ok<QrScanResult>(who, 'POST', '/me/qr-attendance', { text, deviceId }, status);

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    aaravToken = (await t.newUser('Aarav Shah', '+919811111111', 'student')).token;
    const admit = (name: string, phone: string | undefined, guardianPhone: string) =>
      t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: phone ? { name, phone } : { name },
        guardians: [{ name: `${name} parent`, phone: guardianPhone, relation: 'mother' }],
        batchIds: [a.batch.id],
        joinedOn: '2026-12-01',
        consents,
      });
    kabir = await admit('Kabir Rao', PHONES.student, PHONES.parent);
    aarav = await admit('Aarav Shah', '+919811111111', '+919822222222');
    diya = await admit('Diya Kulkarni', undefined, '+919833333333');
    // A student of another batch, with their own login.
    const other = await t.newUser('Zoya Khan', '+919844444444', 'student');
    otherToken = other.token;
    classId = await session('15:25', '16:30');
    laterId = await session('18:00', '19:00');
    await t.runJobs();
    t.clock.current = at('15:30');
  });
  afterAll(async () => {
    await t?.close();
  });

  it("opens only on the day, shortly before the class, for the class's teacher", async () => {
    await t.ok('teacher', 'POST', `/attendance/sessions/${laterId}/qr`, {}, 400);
    await t.ok('student', 'POST', `/attendance/sessions/${classId}/qr`, {}, 403);
    const other = await t.newUser('Teacher Arjun', '+919855555555', 'teacher');
    t.clock.current = at('15:30');
    await t.ok(other.token, 'POST', `/attendance/sessions/${classId}/qr`, {}, 403);

    const state = await t.ok<QrWindowState>(
      'teacher',
      'POST',
      `/attendance/sessions/${classId}/qr`,
      {},
    );
    expect(state.open).toBe(true);
    expect(state.code).toMatch(/^\d{6}$/);
    expect(state.payload).toBe(`CATT1:${classId}:${state.code}`);
    expect(state.rosterCount).toBe(3);
    expect(state.refreshInMs).toBeGreaterThan(0);
    expect(state.refreshInMs).toBeLessThanOrEqual(20_000);
    // Open until 10 minutes after the class ends.
    expect(state.closesAt).toBe(at('16:40').toISOString());
  });

  it('marks a student present from a scan, once', async () => {
    const { payload } = await qrState();
    const res = await scan('student', payload!, 200, 'phone-kabir');
    expect(res).toMatchObject({
      sessionId: classId,
      status: 'present',
      already: false,
      subjectName: 'Physics',
    });
    const again = await scan('student', payload!);
    expect(again.already).toBe(true);

    const sheet = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${classId}`,
    );
    const k = sheet.students.find((x) => x.studentId === kabir.id)!;
    expect(k.status).toBe('present');
    expect(k.note).toBe('Scanned the QR at 15:30');
  });

  it('refuses an old code, a stranger, a parent and nonsense', async () => {
    const old = (await qrState()).payload!;
    // 20 seconds later the previous code still works; 40 seconds later it does not.
    t.clock.current = new Date(at('15:30').getTime() + 41_000);
    await scan(aaravToken, old, 400);
    await scan(otherToken, (await qrState()).payload!, 403);
    await scan('parent', (await qrState()).payload!, 403);
    await scan(aaravToken, 'hello', 400);
  });

  it('takes the six digits typed in, and counts a late scan as late', async () => {
    t.clock.current = at('15:45');
    const { code } = await qrState();
    const res = await scan(
      aaravToken,
      ` ${code!.slice(0, 3)} ${code!.slice(3)} `,
      200,
      'phone-kabir',
    );
    expect(res).toMatchObject({ sessionId: classId, status: 'late' });

    const state = await qrState();
    expect(state.scans.map((s) => [s.name, s.status])).toEqual([
      ['Kabir Rao', 'present'],
      ['Aarav Shah', 'late'],
    ]);
    // Both scanned from the same phone, so the teacher sees it.
    expect(state.scans[1]!.sameDeviceAs).toBe('Kabir Rao');
    expect(state.scans[0]!.sameDeviceAs).toBe('Aarav Shah');
  });

  it('closes, marking everyone who did not scan absent and telling their parents', async () => {
    await t.runJobs();
    const before = t.providers.whatsapp.sent.length;
    const res = await t.ok<{ markedAbsent: number }>(
      'teacher',
      'POST',
      `/attendance/sessions/${classId}/qr/close`,
      { markAbsent: true },
      200,
    );
    expect(res.markedAbsent).toBe(1);
    const sheet = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${classId}`,
    );
    expect(sheet.markedAt).not.toBeNull();
    expect(Object.fromEntries(sheet.students.map((x) => [x.name, x.status]))).toEqual({
      'Aarav Shah': 'late',
      'Diya Kulkarni': 'absent',
      'Kabir Rao': 'present',
    });
    await t.runJobs();
    const sent = t.providers.whatsapp.sent.slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.phone).toBe('+919833333333');

    const state = await qrState();
    expect(state).toMatchObject({ open: false, code: null, payload: null });
    await scan('student', `CATT1:${classId}:123456`, 400);
  });

  it('closes by itself when time is up', async () => {
    t.clock.current = at('17:50');
    await t.ok('teacher', 'POST', `/attendance/sessions/${laterId}/qr`, { minutes: 5 });
    const { code } = await t.ok<QrWindowState>(
      'teacher',
      'GET',
      `/attendance/sessions/${laterId}/qr`,
    );
    await scan('student', code!);
    t.clock.current = at('17:56');
    await t.runJobs();
    const sheet = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${laterId}`,
    );
    expect(sheet.counts).toMatchObject({ present: 1, absent: 2 });
    expect(diya.id).toBeGreaterThan(0);
    expect(aarav.id).toBeGreaterThan(0);
  });
});
