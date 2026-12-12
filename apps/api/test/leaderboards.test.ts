import {
  istDateTime,
  type Leaderboard,
  type Student,
  type StudentEngagement,
} from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  attendance,
  classSessions,
  homework,
  homeworkSubmissions,
  practiceAnswers,
  practiceSets,
  questions,
  testResults,
  tests,
} from '../src/db/schema';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };

// The test clock is Saturday 2026-12-12, so this week runs Monday 7 to Sunday 13 December.
describeDb('leaderboards and badges', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kabir: Student;
  let aarav: Student;
  let diya: Student;
  let nikhil: { token: string };
  let questionId: number;

  const board = (who: string, scope = 'batch', week = '') =>
    t.ok<Leaderboard>(
      who,
      'GET',
      `/leaderboards?batchId=${a.batch.id}&scope=${scope}${week ? `&week=${week}` : ''}`,
    );

  async function present(date: string, marks: Array<[Student, 'present' | 'late' | 'absent']>) {
    const [res] = await t.db.insert(classSessions).values({
      batchId: a.batch.id,
      subjectId: a.physics.id,
      teacherId: t.users.teacher.id,
      date,
      startTime: '10:00',
      endTime: '11:00',
      status: 'completed',
      originDate: date,
    });
    for (const [st, status] of marks)
      await t.db.insert(attendance).values({ sessionId: res.insertId, studentId: st.id, status });
  }

  async function practise(st: Student, days: string[]) {
    for (const d of days) {
      const [set] = await t.db.insert(practiceSets).values({
        studentId: st.id,
        subjectId: a.physics.id,
        chapterIds: [],
        questionIds: [questionId],
      });
      await t.db.insert(practiceAnswers).values({
        setId: set.insertId,
        questionId,
        answer: ['A'] as never,
        correct: true,
        answeredAt: istDateTime(d, '18:00'),
      });
    }
  }

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    nikhil = await t.newUser('Nikhil Shah', '+919811111111', 'parent');
    const admit = (name: string, guardian: { name: string; phone: string }, phone?: string) =>
      t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: phone ? { name, phone } : { name },
        guardians: [{ ...guardian, relation: 'father' }],
        batchIds: [a.batch.id],
        joinedOn: '2026-12-01',
        consents,
      });
    kabir = await admit('Kabir Rao', { name: 'Sunita Rao', phone: PHONES.parent }, PHONES.student);
    aarav = await admit('Aarav Shah', { name: 'Nikhil Shah', phone: '+919811111111' });
    diya = await admit('Diya Kulkarni', { name: 'Mohan Kulkarni', phone: '+919822222222' });
    await t.runJobs();
    for (const who of ['student', 'parent'])
      await t.ok(
        who,
        'POST',
        '/me/push-tokens',
        { token: `ExponentPushToken[${who}]`, platform: 'android' },
        204,
      );

    const [q] = await t.db.insert(questions).values({
      subjectId: a.physics.id,
      type: 'single',
      text: 'Unit of force?',
      options: [
        { key: 'A', text: 'Newton' },
        { key: 'B', text: 'Joule' },
      ],
      correct: ['A'],
      tags: [],
    } as never);
    questionId = q.insertId;

    // Attendance: Kabir comes to both, Aarav is late once, Diya misses both.
    await present('2026-12-08', [
      [kabir, 'present'],
      [aarav, 'present'],
      [diya, 'absent'],
    ]);
    await present('2026-12-09', [
      [kabir, 'present'],
      [aarav, 'late'],
      [diya, 'absent'],
    ]);
    // Last week's class counts for last week only.
    await present('2026-12-01', [[diya, 'present']]);

    // Homework due Thursday: Kabir on time, Aarav a day late.
    const [hw] = await t.db.insert(homework).values({
      subjectId: a.physics.id,
      title: 'Laws of motion, set 1',
      assignedOn: '2026-12-07',
      dueDate: '2026-12-10',
    });
    await t.db.insert(homeworkSubmissions).values([
      {
        homeworkId: hw.insertId,
        studentId: kabir.id,
        status: 'submitted',
        submittedAt: istDateTime('2026-12-09', '20:00'),
      },
      {
        homeworkId: hw.insertId,
        studentId: aarav.id,
        status: 'late',
        submittedAt: istDateTime('2026-12-11', '08:00'),
      },
    ]);

    // Kabir practises seven days running, Sunday 6 to Saturday 12.
    await practise(kabir, [
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
    ]);

    // A published weekly test: Kabir full marks, Aarav 60%. An unpublished one counts for nothing.
    const [pub] = await t.db.insert(tests).values({
      name: 'Weekly test 3',
      date: '2026-12-10',
      status: 'published',
      publishedAt: t.clock.now(),
    } as never);
    const [draft] = await t.db.insert(tests).values({ name: 'Draft test', date: '2026-12-11' });
    await t.db.insert(testResults).values([
      { testId: pub.insertId, studentId: kabir.id, scores: {}, subjectRanks: {}, percent: 100 },
      { testId: pub.insertId, studentId: aarav.id, scores: {}, subjectRanks: {}, percent: 60 },
      { testId: draft.insertId, studentId: diya.id, scores: {}, subjectRanks: {}, percent: 95 },
    ]);
  });
  afterAll(async () => {
    await t?.close();
  });

  it('adds up the week and ranks the batch for staff', async () => {
    const res = await t.ok<{ rows: number; badges: number }>(
      'owner',
      'POST',
      '/engagement/sync',
      {
        full: true,
      },
      200,
    );
    expect(res.rows).toBeGreaterThan(10);

    const b = await board('owner');
    expect(b.week).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(b.total).toBe(3);
    // Kabir: 2 classes (20) + homework on time (15) + 6 practice days (30) + 7-day bonus (20)
    // + full marks (20). Aarav: 10 + 5 late + 5 late homework + 12 for 60%.
    expect(b.rows.map((r) => [r.rank, r.name, r.points])).toEqual([
      [1, 'Kabir Rao', 105],
      [2, 'Aarav Shah', 32],
      [3, 'Diya Kulkarni', 0],
    ]);

    // Last week Diya was the only one in class.
    const last = await board('owner', 'batch', '2026-12-02');
    expect(last.rows[0]).toMatchObject({ name: 'Diya Kulkarni', points: 10 });

    // The batch's own teacher sees it too.
    const teacher = await board('teacher');
    expect(teacher.rows).toHaveLength(3);
  });

  it('is the same after a second sync, so corrections never double count', async () => {
    await t.ok('owner', 'POST', '/engagement/sync', { full: true }, 200);
    await t.ok('owner', 'POST', '/engagement/sync', {}, 200);
    const b = await board('owner');
    expect(b.rows[0]!.points).toBe(105);
  });

  it('gives badges once and tells the family', async () => {
    await t.runJobs();
    const badgePushes = () =>
      t.providers.push.sent
        .filter((p) => p.message.title === 'New badge')
        .flatMap((p) => p.tokens.map((tok) => `${tok} ${p.message.body}`))
        .sort();
    // Two badges, each to Kabir and to his mother.
    expect(badgePushes()).toEqual([
      'ExponentPushToken[parent] Kabir Rao earned the 💯 Full marks badge: Scored 100% in a test.',
      'ExponentPushToken[parent] Kabir Rao earned the 🔥 On a roll badge: Practised 7 days in a row.',
      'ExponentPushToken[student] Kabir Rao earned the 💯 Full marks badge: Scored 100% in a test.',
      'ExponentPushToken[student] Kabir Rao earned the 🔥 On a roll badge: Practised 7 days in a row.',
    ]);
    const me = await t.ok<StudentEngagement>('student', 'GET', '/me/engagement');
    expect(me.studentId).toBe(kabir.id);
    expect(me.badges.map((x) => x.badge).sort()).toEqual(['full_marks', 'practice_streak_7']);
    expect(me.streak).toBe(7);
    expect(me.bestStreak).toBe(7);
    expect(me.weekPoints).toBe(105);
    expect(me.totalPoints).toBe(110);
    expect(me.recent[0]).toMatchObject({ day: '2026-12-12' });
    expect(me.boards.map((x) => x.scope)).toEqual(['batch', 'course']);

    // A second sync finds nothing new to award.
    const again = await t.ok<{ badges: number }>('owner', 'POST', '/engagement/sync', {}, 200);
    expect(again.badges).toBe(0);
    await t.runJobs();
    expect(badgePushes()).toHaveLength(4);
  });

  it('shows families the top of the board with short names, and lets a parent hide a name', async () => {
    const asAarav = await board(nikhil.token);
    expect(asAarav.rows.map((r) => r.name)).toEqual(['Kabir R.', 'Aarav Shah', 'Diya K.']);
    expect(asAarav.rows[1]!.isMe).toBe(true);
    expect(asAarav.rows[0]!.hidden).toBeUndefined();

    await t.ok('parent', 'PUT', `/students/${kabir.id}/leaderboard`, { hideName: true });
    const hidden = await board(nikhil.token);
    expect(hidden.rows[0]).toMatchObject({ name: 'A student', studentId: null, points: 105 });
    // Kabir's own family still sees his name, and staff see the flag.
    const own = await board('parent');
    expect(own.rows[0]).toMatchObject({ name: 'Kabir Rao', isMe: true });
    const staff = await board('owner');
    expect(staff.rows[0]).toMatchObject({ name: 'Kabir Rao', hidden: true });

    // Only the child's own parent may change it.
    await t.ok(nikhil.token, 'PUT', `/students/${kabir.id}/leaderboard`, { hideName: false }, 403);
    await t.ok('student', 'PUT', `/students/${kabir.id}/leaderboard`, { hideName: false }, 403);
  });

  it('keeps boards to the families of the batch and follows the settings', async () => {
    const stranger = await t.newUser('Other Parent', '+919833333333', 'parent');
    await t.ok(
      stranger.token,
      'GET',
      `/leaderboards?batchId=${a.batch.id}&scope=batch`,
      undefined,
      403,
    );

    await t.ok('owner', 'PUT', '/settings/engagement', {
      leaderboards: true,
      crossBatch: false,
      badgeAlerts: true,
    });
    await t.ok('parent', 'GET', `/leaderboards?batchId=${a.batch.id}&scope=course`, undefined, 403);
    // Staff can still look across batches.
    const course = await board('owner', 'course');
    expect(course.title).toContain('all batches');

    await t.ok('owner', 'PUT', '/settings/engagement', {
      leaderboards: false,
      crossBatch: false,
      badgeAlerts: true,
    });
    await t.ok('parent', 'GET', `/leaderboards?batchId=${a.batch.id}`, undefined, 403);
    const me = await t.ok<StudentEngagement>('parent', 'GET', '/me/engagement');
    expect(me.boards).toEqual([]);
    expect(me.badges.length).toBe(2);
  });

  it('lets staff open any student, and a teacher only their batches', async () => {
    const e = await t.ok<StudentEngagement>('owner', 'GET', `/students/${aarav.id}/engagement`);
    expect(e).toMatchObject({ name: 'Aarav Shah', weekPoints: 32, streak: 0 });
    await t.ok('teacher', 'GET', `/students/${diya.id}/engagement`);
    await t.ok(nikhil.token, 'GET', `/students/${diya.id}/engagement`, undefined, 403);
    const recent = await t.ok<{ items: Array<{ badge: string }> }>(
      'owner',
      'GET',
      '/engagement/badges',
    );
    expect(recent.items).toHaveLength(2);
  });
});
