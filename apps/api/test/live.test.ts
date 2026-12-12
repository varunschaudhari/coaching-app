import type {
  ClassSession,
  LiveClassDetail,
  LiveClassRow,
  LiveJoin,
  LiveLink,
  MyLibrary,
  SessionAttendance,
  TimetableSlot,
} from '@coaching/types';
import { detectProvider, liveLinkBodySchema } from '@coaching/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { login, PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
const MIN = 60_000;
const ZOOM = 'https://us06web.zoom.us/j/81234567890?pwd=abc';
const MEET = 'https://meet.google.com/abc-defg-hij';

describe('meeting links', () => {
  it('knows the service from the address', () => {
    expect(detectProvider(ZOOM)).toBe('zoom');
    expect(detectProvider(MEET)).toBe('meet');
    expect(detectProvider('https://www.youtube.com/live/abcdefghijk')).toBe('youtube');
    expect(detectProvider('https://teams.microsoft.com/l/meetup-join/x')).toBe('teams');
    expect(detectProvider('https://notzoom.us.example.com/j/1')).toBe('other');
  });

  it('wants a full https link and fills in the service', () => {
    expect(liveLinkBodySchema.safeParse({ url: 'zoom.us/j/1' }).success).toBe(false);
    expect(liveLinkBodySchema.safeParse({ url: 'http://zoom.us/j/1' }).success).toBe(false);
    expect(liveLinkBodySchema.parse({ url: ZOOM, passcode: '' })).toEqual({
      url: ZOOM,
      passcode: null,
      provider: 'zoom',
      autoAttendance: true,
    });
  });
});

// The test clock starts on Saturday 2026-12-12 at 15:30 in India.
describeDb('live classes', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let physicsSlot: TimetableSlot;
  let physics: ClassSession;
  let chemistry: ClassSession;
  let nextWeek: ClassSession;
  let kabirId: number;
  let aaravParent: string;

  const sessionOn = async (date: string, subjectId: number) => {
    const { items } = await t.ok<{ items: ClassSession[] }>(
      'owner',
      'GET',
      `/timetable/sessions?from=${date}&to=${date}&batchId=${a.batch.id}`,
    );
    return items.find((s) => s.subjectId === subjectId)!;
  };
  const liveTitles = (since: number) =>
    t.providers.push.sent.slice(since).filter((p) => p.message.title === 'Live class starting');

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    const slot = (subjectId: number, startTime: string, endTime: string) =>
      t.ok<TimetableSlot>('owner', 'POST', '/timetable/slots', {
        batchId: a.batch.id,
        subjectId,
        teacherId: t.users.teacher.id,
        roomId: a.room1.id,
        weekday: 6,
        startTime,
        endTime,
        effectiveFrom: '2026-12-01',
      });
    physicsSlot = await slot(a.physics.id, '16:00', '17:00');
    await slot(a.chemistry.id, '17:30', '18:30');
    const kabir = await t.ok<{ id: number }>('frontDesk', 'POST', '/admissions', {
      student: { name: 'Kabir Rao', phone: PHONES.student },
      guardians: [{ name: 'Sunita Rao', phone: PHONES.parent, relation: 'mother' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-01',
      consents,
    });
    kabirId = kabir.id;
    await t.ok('frontDesk', 'POST', '/admissions', {
      student: { name: 'Aarav Shah' },
      guardians: [{ name: 'Nikhil Shah', phone: '9811111111', relation: 'father' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-01',
      consents,
    });
    aaravParent = await login(t as never, '+919811111111');
    await t.ok(
      'owner',
      'GET',
      `/timetable/sessions?from=2026-12-12&to=2026-12-19&batchId=${a.batch.id}`,
    );
    physics = await sessionOn('2026-12-12', a.physics.id);
    chemistry = await sessionOn('2026-12-12', a.chemistry.id);
    nextWeek = await sessionOn('2026-12-19', a.physics.id);
    await t.ok(
      'student',
      'POST',
      '/me/push-tokens',
      { token: 'ExponentPushToken[student]', platform: 'android' },
      204,
    );
    // Admission welcomes go out first.
    await t.runJobs();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('lets the teacher put a weekly link on the slot, and only them', async () => {
    const other = await t.newUser('Teacher Arjun', '+919833333333', 'teacher');
    expect(
      (await t.call(other.token, 'PUT', `/timetable/slots/${physicsSlot.id}/live`, { url: ZOOM }))
        .status,
    ).toBe(403);
    expect(
      (await t.call('teacher', 'PUT', `/timetable/slots/${physicsSlot.id}/live`, { url: 'zoom' }))
        .status,
    ).toBe(400);
    const { link } = await t.ok<{ link: LiveLink }>(
      'teacher',
      'PUT',
      `/timetable/slots/${physicsSlot.id}/live`,
      { url: ZOOM, passcode: '4321' },
    );
    expect(link).toMatchObject({ provider: 'zoom', scope: 'weekly', passcode: '4321' });

    // Every physics class of the slot is now online; families see that, not the link.
    const { items } = await t.ok<{ items: ClassSession[] }>(
      'student',
      'GET',
      '/me/sessions?from=2026-12-12&to=2026-12-19',
    );
    const live = items.filter((s) => s.live);
    expect(live.map((s) => s.date)).toEqual(['2026-12-12', '2026-12-19']);
    expect(live[0]!.live).toEqual({ provider: 'zoom', autoAttendance: true, scope: 'weekly' });
    expect(JSON.stringify(items)).not.toContain('zoom.us');
  });

  it('gives one class its own link', async () => {
    const { link } = await t.ok<{ link: LiveLink }>(
      'owner',
      'PUT',
      `/sessions/${chemistry.id}/live`,
      { url: MEET, autoAttendance: true },
    );
    expect(link).toMatchObject({ provider: 'meet', scope: 'class', url: MEET });
    expect((await sessionOn('2026-12-12', a.chemistry.id)).live?.scope).toBe('class');
  });

  it('opens Join a few minutes before the start and logs who joined', async () => {
    const early = await t.call('student', 'POST', `/sessions/${physics.id}/live/join`, {});
    expect(early.status).toBe(409);
    expect((early.body as { error: { message: string } }).error.message).toContain(
      '15 minutes before',
    );

    t.clock.advance(20 * MIN); // 15:50, ten minutes before the class
    const since = t.providers.push.sent.length;
    await t.runJobs();
    expect(liveTitles(since).length).toBe(1);
    await t.runJobs();
    expect(liveTitles(since).length).toBe(1);

    const join = await t.ok<LiveJoin>(
      'student',
      'POST',
      `/sessions/${physics.id}/live/join`,
      {},
      200,
    );
    expect(join).toEqual({ url: ZOOM, passcode: '4321', provider: 'zoom' });
    // The parent on a shared phone counts for the same child.
    await t.ok('parent', 'POST', `/sessions/${physics.id}/live/join`, { studentId: kabirId }, 200);

    // Teachers of other batches' families can't join.
    const isha = await t.newUser('Isha Kulkarni', '+919844444444', 'student');
    expect((await t.call(isha.token, 'POST', `/sessions/${physics.id}/live/join`, {})).status).toBe(
      403,
    );
    // The teacher gets the link any time and is not counted.
    await t.ok('teacher', 'POST', `/sessions/${physics.id}/live/join`, {}, 200);

    t.clock.advance(25 * MIN); // 16:15, late
    await t.ok(aaravParent, 'POST', `/sessions/${physics.id}/live/join`, {}, 200);

    const d = await t.ok<LiveClassDetail>('teacher', 'GET', `/sessions/${physics.id}/live`);
    expect(d).toMatchObject({ joined: 2, roster: 2, autoMarkedAt: null });
    expect(d.attendees.map((x) => [x.name, x.joins, x.late])).toEqual([
      ['Kabir Rao', 2, false],
      ['Aarav Shah', 1, true],
    ]);
  });

  it('fills attendance from joins once the class is over, unless the teacher marked it', async () => {
    // The teacher marks chemistry themselves during the class.
    t.clock.advance(80 * MIN); // 17:35
    await t.ok('teacher', 'PUT', `/attendance/sessions/${chemistry.id}`, {
      entries: [{ studentId: kabirId, status: 'excused' }],
    });

    t.clock.advance(70 * MIN); // 18:45, both classes over
    await t.runJobs();
    const sheet = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${physics.id}`,
    );
    expect(sheet.students.map((s) => [s.name, s.status])).toEqual([
      ['Aarav Shah', 'late'],
      ['Kabir Rao', 'present'],
    ]);
    expect(sheet.students.find((s) => s.name === 'Kabir Rao')?.note).toMatch(
      /^Joined Zoom at 15:5\d$/,
    );
    expect(sheet.students.find((s) => s.name === 'Aarav Shah')?.note).toMatch(
      /^Joined Zoom at 16:/,
    );
    const chem = await t.ok<SessionAttendance>(
      'teacher',
      'GET',
      `/attendance/sessions/${chemistry.id}`,
    );
    expect(chem.students.map((s) => s.status)).toEqual([null, 'excused']);
    expect(
      (await t.ok<LiveClassDetail>('teacher', 'GET', `/sessions/${physics.id}/live`)).autoMarkedAt,
    ).not.toBeNull();

    const late = await t.call('student', 'POST', `/sessions/${physics.id}/live/join`, {});
    expect(late.status).toBe(409);
  });

  it('shares the recording with the batch in Study material', async () => {
    expect(
      (
        await t.call('teacher', 'POST', `/sessions/${physics.id}/live/recording`, {
          url: 'https://vimeo.com/123',
        })
      ).status,
    ).toBe(400);
    const { materialId } = await t.ok<{ materialId: number }>(
      'teacher',
      'POST',
      `/sessions/${physics.id}/live/recording`,
      { url: 'https://youtu.be/dQw4w9WgXcQ' },
    );
    const lib = await t.ok<MyLibrary>('student', 'GET', '/me/library');
    const rec = lib.students[0]!.items.find((m) => m.id === materialId);
    expect(rec).toMatchObject({
      kind: 'video',
      title: 'Physics class recording, 2026-12-12',
      video: { provider: 'youtube', durationMinutes: 60 },
    });
    // Sharing again replaces it rather than adding a second.
    const again = await t.ok<{ materialId: number }>(
      'teacher',
      'POST',
      `/sessions/${physics.id}/live/recording`,
      { url: 'https://youtu.be/aaaaaaaaaaa' },
    );
    expect(again.materialId).toBe(materialId);
  });

  it('lists online classes with how many joined', async () => {
    const { items } = await t.ok<{ items: LiveClassRow[] }>(
      'owner',
      'GET',
      '/live?from=2026-12-12&to=2026-12-19',
    );
    expect(
      items.map((r) => [r.subjectName, r.date, r.joined, r.roster, r.attendanceMarked]),
    ).toEqual([
      ['Physics', '2026-12-12', 2, 2, true],
      ['Chemistry', '2026-12-12', 0, 2, true],
      ['Physics', '2026-12-19', 0, 2, false],
    ]);
    expect(items[0]!.recordingMaterialId).not.toBeNull();
    expect((await t.call('student', 'GET', '/live?from=2026-12-12&to=2026-12-19')).status).toBe(
      403,
    );
  });

  it('takes the weekly link off', async () => {
    await t.ok('teacher', 'DELETE', `/timetable/slots/${physicsSlot.id}/live`, undefined, 204);
    expect((await sessionOn('2026-12-19', a.physics.id)).live).toBeNull();
    expect(nextWeek.id).toBeGreaterThan(0);
  });
});
