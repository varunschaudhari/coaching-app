import type {
  Attempt,
  MarksSheet,
  MyTests,
  Question,
  ReportCard,
  Student,
  StudentChapters,
  TestDetail,
  TestResults,
} from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };

// The test clock starts on Saturday 2026-12-12 at 15:30 in India.
describeDb('tests: question bank, marks, ranks, online tests, report cards', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kabir: Student;
  let aarav: Student;
  let diya: Student;
  let chapter: { id: number };
  let mcq: Question;
  let numeric: Question;
  let multi: Question;
  let written: Question;
  let paper: TestDetail;
  let online: TestDetail;

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    chapter = await t.ok<{ id: number }>('owner', 'POST', '/chapters', {
      subjectId: a.physics.id,
      name: 'Kinematics',
      topics: ['Projectile motion'],
    });
    const admit = (name: string, extra: Record<string, unknown>, guardianPhone: string) =>
      t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: { name, ...extra },
        guardians: [{ name: `Parent of ${name}`, phone: guardianPhone, relation: 'mother' }],
        batchIds: [a.batch.id],
        joinedOn: '2026-12-01',
        consents,
      });
    kabir = await admit('Kabir Rao', { phone: PHONES.student }, PHONES.parent);
    aarav = await admit('Aarav Shah', {}, '9811111111');
    diya = await admit('Diya Patil', {}, '9822222222');
    await t.runJobs();
  });
  afterAll(async () => {
    await t?.close();
  });

  const question = (body: Record<string, unknown>) =>
    t.call<Question>('teacher', 'POST', '/questions', {
      subjectId: a.physics.id,
      difficulty: 'medium',
      ...body,
    });

  it('keeps a question bank with maths, answers and checks', async () => {
    const first = await question({
      chapterId: chapter.id,
      type: 'single',
      text: 'A ball is thrown at $45^\\circ$ with speed $u$. Its range is',
      options: [
        { key: 'A', text: '$u^2/g$' },
        { key: 'B', text: '$u^2/2g$' },
        { key: 'C', text: '$2u^2/g$' },
        { key: 'D', text: '$u/g$' },
      ],
      correct: ['A'],
      tags: ['JEE', 'Projectile'],
      solution: 'Use $R = u^2 \\sin 2\\theta / g$.',
    });
    expect(first.status).toBe(201);
    mcq = first.body;
    expect(mcq).toMatchObject({
      subjectName: 'Physics',
      chapterName: 'Kinematics',
      tags: ['jee', 'projectile'],
      marks: 4,
      negative: 1,
      createdByName: 'Teacher Meera',
    });

    numeric = (
      await question({
        type: 'numeric',
        text: 'Take $g$ in m/s².',
        numericAnswer: 9.8,
        tolerance: 0.1,
      })
    ).body;
    multi = (
      await question({
        subjectId: a.chemistry.id,
        type: 'multiple',
        difficulty: 'hard',
        text: 'Which are noble gases?',
        options: [
          { key: 'A', text: 'Neon' },
          { key: 'B', text: 'Argon' },
          { key: 'C', text: 'Nitrogen' },
        ],
        correct: ['B', 'A'],
        negative: 2,
      })
    ).body;
    expect(multi.correct).toEqual(['A', 'B']);
    written = (await question({ type: 'subjective', text: 'Derive the range formula.' })).body;
    expect(written.options).toEqual([]);

    const bad = [
      {
        type: 'single',
        text: 'x',
        options: [
          { key: 'A', text: '1' },
          { key: 'B', text: '2' },
        ],
        correct: ['A', 'B'],
      },
      {
        type: 'single',
        text: 'x',
        options: [
          { key: 'A', text: '1' },
          { key: 'B', text: '2' },
        ],
        correct: ['C'],
      },
      { type: 'multiple', text: 'x', options: [{ key: 'A', text: '1' }], correct: ['A'] },
      { type: 'numeric', text: 'x' },
      {
        type: 'single',
        text: 'x',
        chapterId: 99_999,
        options: [
          { key: 'A', text: '1' },
          { key: 'B', text: '2' },
        ],
        correct: ['A'],
      },
    ];
    for (const body of bad) expect((await question(body)).status).toBe(400);
    // A chapter of another subject.
    expect(
      (
        await question({
          subjectId: a.chemistry.id,
          chapterId: chapter.id,
          type: 'subjective',
          text: 'x',
        })
      ).status,
    ).toBe(400);
    expect((await t.call('frontDesk', 'GET', '/questions')).status).toBe(403);

    const list = await t.ok<{ items: Question[]; total: number }>(
      'teacher',
      'GET',
      `/questions?subjectId=${a.physics.id}&type=single`,
    );
    expect(list.items.map((q) => q.id)).toEqual([mcq.id]);
    const found = await t.ok<{ items: Question[] }>('teacher', 'GET', '/questions?q=noble');
    expect(found.items.map((q) => q.id)).toEqual([multi.id]);
    const tagged = await t.ok<{ items: Question[] }>('teacher', 'GET', '/questions?tag=JEE');
    expect(tagged.items.map((q) => q.id)).toEqual([mcq.id]);

    await t.ok('teacher', 'POST', `/questions/${written.id}/active`, { active: false }, 200);
    const active = await t.ok<{ total: number }>('teacher', 'GET', '/questions');
    expect(active.total).toBe(3);
  });

  it('runs a paper test from marks entry to ranks and messages', async () => {
    paper = await t.ok<TestDetail>('teacher', 'POST', '/tests', {
      name: 'Weekly test 7',
      kind: 'weekly',
      mode: 'offline',
      batchIds: [a.batch.id],
      date: '2026-12-12',
      subjects: [
        { subjectId: a.physics.id, maxMarks: 100 },
        { subjectId: a.chemistry.id, maxMarks: 100 },
      ],
    });
    expect(paper).toMatchObject({ status: 'draft', maxMarks: 200, candidates: 3, entered: 0 });
    const other = await t.newUser('Teacher Arjun', '+919833333333', 'teacher');
    expect((await t.call(other.token, 'GET', `/tests/${paper.id}`)).status).toBe(403);
    expect(
      (
        await t.call(other.token, 'POST', '/tests', {
          name: 'x',
          batchIds: [a.batch.id],
          date: '2026-12-12',
          subjects: [{ subjectId: a.physics.id, maxMarks: 10 }],
        })
      ).status,
    ).toBe(403);

    const entries = (p: number, c: number, studentId: number) => ({
      studentId,
      scores: [
        { subjectId: a.physics.id, marks: p },
        { subjectId: a.chemistry.id, marks: c },
      ],
    });
    expect(
      (
        await t.call('teacher', 'PUT', `/tests/${paper.id}/marks`, {
          entries: [entries(80, 70, kabir.id)],
        })
      ).status,
    ).toBe(409);
    await t.ok('teacher', 'POST', `/tests/${paper.id}/schedule`, {}, 200);
    expect(
      (
        await t.call('teacher', 'PUT', `/tests/${paper.id}/marks`, {
          entries: [entries(101, 70, kabir.id)],
        })
      ).status,
    ).toBe(400);
    const sheet = await t.ok<MarksSheet>(
      'teacher',
      'PUT',
      `/tests/${paper.id}/marks`,
      { entries: [entries(80, 70, kabir.id), entries(90, 60, aarav.id)] },
      200,
    );
    expect(sheet.rows.map((r) => [r.name, r.scores[a.physics.id]])).toEqual([
      ['Aarav Shah', 90],
      ['Diya Patil', null],
      ['Kabir Rao', 80],
    ]);

    // Diya has no marks yet.
    expect((await t.call('teacher', 'POST', `/tests/${paper.id}/publish`, {})).status).toBe(409);
    const before = t.providers.whatsapp.sent.length;
    const pub = await t.ok<{ notified: number }>(
      'teacher',
      'POST',
      `/tests/${paper.id}/publish`,
      { markMissingAbsent: true },
      200,
    );
    expect(pub.notified).toBe(2);
    await t.runJobs();
    const results = () =>
      t.providers.whatsapp.sent.slice(before).filter((m) => m.template === 'test_result');
    // Kabir, his mother and Aarav's mother; Diya was absent.
    expect(
      results()
        .map((m) => m.phone)
        .sort(),
    ).toEqual([PHONES.student, PHONES.parent, '+919811111111'].sort());
    const msg = results().find((m) => m.phone === PHONES.parent);
    expect(msg?.text).toBe(
      'Result for Weekly test 7: Kabir Rao scored 150/200 (rank 1 of 2). See the full report in the app.',
    );

    let r = await t.ok<TestResults>('teacher', 'GET', `/tests/${paper.id}/results`);
    // A tie shares first place.
    expect(r.rows.map((x) => [x.name, x.total, x.rank, x.absent])).toEqual([
      ['Aarav Shah', 150, 1, false],
      ['Kabir Rao', 150, 1, false],
      ['Diya Patil', null, null, true],
    ]);
    expect(r.rows[1]!.subjects[a.physics.id]).toEqual({ marks: 80, rank: 2 });

    // Teachers can't change published marks; the owner can, and nobody is messaged twice.
    expect(
      (
        await t.call('teacher', 'PUT', `/tests/${paper.id}/marks`, {
          entries: [entries(90, 61, aarav.id)],
        })
      ).status,
    ).toBe(403);
    await t.ok(
      'owner',
      'PUT',
      `/tests/${paper.id}/marks`,
      { entries: [entries(90, 61, aarav.id)] },
      200,
    );
    await t.runJobs();
    expect(results()).toHaveLength(3);
    r = await t.ok<TestResults>('owner', 'GET', `/tests/${paper.id}/results`);
    expect(r.rows.map((x) => [x.name, x.total, x.percent, x.rank])).toEqual([
      ['Aarav Shah', 151, 75.5, 1],
      ['Kabir Rao', 150, 75, 2],
      ['Diya Patil', null, null, null],
    ]);
    expect(r.stats).toMatchObject({
      appeared: 2,
      absent: 1,
      average: 150.5,
      highest: 151,
      median: 150.5,
    });
    expect(r.stats.distribution.find((d) => d.label === '75 to 90%')?.count).toBe(2);
    expect(r.stats.bySubject.map((x) => [x.subjectName, x.average])).toEqual([
      ['Physics', 85],
      ['Chemistry', 65.5],
    ]);
    const file = await t.call('owner', 'GET', `/tests/${paper.id}/results.csv`);
    expect(file.raw.startsWith('\uFEFF')).toBe(true);
    expect(file.raw).toContain(
      '"1","Aarav Shah","ADM-2026-0002","JEE 2028 Morning","90","61","151","75.5"',
    );
    expect(file.raw).toContain('"Absent","Diya Patil"');
    expect((await t.call('owner', 'DELETE', `/tests/${paper.id}`)).status).toBe(409);
  });

  it('runs an online test with negative marking and closes it when time is up', async () => {
    const body = {
      name: 'Online quiz 1',
      kind: 'class',
      mode: 'online',
      batchIds: [a.batch.id],
      date: '2026-12-12',
      startTime: '16:00',
      durationMinutes: 60,
      questions: [{ questionId: mcq.id }, { questionId: numeric.id }, { questionId: multi.id }],
    };
    expect(
      (
        await t.call('teacher', 'POST', '/tests', {
          ...body,
          questions: [...body.questions, { questionId: written.id }],
        })
      ).status,
    ).toBe(400);
    online = await t.ok<TestDetail>('teacher', 'POST', '/tests', body);
    expect(online.subjects.map((s) => [s.subjectName, s.maxMarks])).toEqual([
      ['Physics', 8],
      ['Chemistry', 4],
    ]);
    expect(online.questionCount).toBe(3);
    await t.ok('teacher', 'POST', `/tests/${online.id}/schedule`, {}, 200);

    const upcoming = await t.ok<MyTests>('student', 'GET', '/me/tests');
    expect(upcoming.students[0]!.upcoming.map((u) => [u.name, u.open])).toEqual([
      ['Online quiz 1', false],
    ]);
    expect((await t.call('student', 'POST', `/tests/${online.id}/attempt`)).status).toBe(409);

    t.clock.current = new Date('2026-12-12T10:35:00Z'); // 16:05
    expect((await t.call('parent', 'POST', `/tests/${online.id}/attempt`)).status).toBe(403);
    const attempt = await t.ok<Attempt>(
      'student',
      'POST',
      `/tests/${online.id}/attempt`,
      undefined,
      200,
    );
    expect(attempt.questions.map((q) => q.questionId)).toEqual([mcq.id, numeric.id, multi.id]);
    expect(attempt.endsAt).toBe('2026-12-12T11:30:00.000Z');
    // The paper never carries the answers.
    expect(JSON.stringify(attempt)).not.toContain('correct');
    // Starting again returns the same attempt.
    const again = await t.ok<Attempt>(
      'student',
      'POST',
      `/tests/${online.id}/attempt`,
      undefined,
      200,
    );
    expect(again.id).toBe(attempt.id);

    await t.ok(
      'student',
      'PUT',
      `/attempts/${attempt.id}/answers`,
      {
        answers: [
          { questionId: mcq.id, answer: ['A'] },
          { questionId: numeric.id, answer: 9.75, review: true },
          { questionId: multi.id, answer: ['A'] },
        ],
      },
      200,
    );
    expect(
      (
        await t.call('student', 'PUT', `/attempts/${attempt.id}/answers`, {
          answers: [{ questionId: written.id, answer: null }],
        })
      ).status,
    ).toBe(400);
    const saved = await t.ok<Attempt>('student', 'GET', `/attempts/${attempt.id}`);
    expect(saved.answers[numeric.id]).toBe(9.75);
    expect(saved.review).toEqual([numeric.id]);
    expect((await t.call('owner', 'POST', `/tests/${online.id}/publish`, {})).status).toBe(409);

    // Time runs out; the attempt is submitted with what was saved.
    t.clock.current = new Date('2026-12-12T11:31:00Z');
    expect(
      (
        await t.call('student', 'PUT', `/attempts/${attempt.id}/answers`, {
          answers: [{ questionId: multi.id, answer: ['A', 'B'] }],
        })
      ).status,
    ).toBe(409);
    const done = await t.ok<Attempt>(
      'student',
      'POST',
      `/attempts/${attempt.id}/submit`,
      undefined,
      200,
    );
    expect(done.submittedAt).toBe('2026-12-12T11:30:00.000Z');

    await t.ok('owner', 'POST', `/tests/${online.id}/publish`, {}, 200);
    const r = await t.ok<TestResults>('owner', 'GET', `/tests/${online.id}/results`);
    expect(r.rows.map((x) => [x.name, x.total, x.rank])).toEqual([
      ['Kabir Rao', 6, 1],
      ['Aarav Shah', null, null],
      ['Diya Patil', null, null],
    ]);
    expect(r.rows[0]!.subjects[a.chemistry.id]?.marks).toBe(-2);
    expect(r.questions.map((q) => [q.order, q.correctPercent])).toEqual([
      [1, 100],
      [2, 100],
      [3, 0],
    ]);
  });

  it('gives families results and a report card, and no one else', async () => {
    const mine = await t.ok<MyTests>('parent', 'GET', '/me/tests');
    expect(mine.students.map((s) => s.name)).toEqual(['Kabir Rao']);
    expect(mine.students[0]!.results.map((r) => [r.name, r.total, r.rank, r.outOf])).toEqual([
      ['Online quiz 1', 6, 1, 1],
      ['Weekly test 7', 150, 2, 2],
    ]);
    expect(mine.students[0]!.results[1]!.classAverage).toBe(75.25);

    const card = await t.ok<ReportCard>(
      'parent',
      'GET',
      `/students/${kabir.id}/report-card?from=2026-12-01&to=2026-12-31`,
    );
    expect(card.student).toMatchObject({
      name: 'Kabir Rao',
      batches: ['JEE 2028 Morning'],
      course: 'JEE Main two-year',
    });
    expect(card.tests.map((x) => x.name)).toEqual(['Online quiz 1', 'Weekly test 7']);
    expect(card.bySubject.map((s) => [s.subjectName, s.marks, s.maxMarks, s.trend])).toEqual([
      ['Chemistry', 68, 104, [70, -50]],
      ['Physics', 88, 108, [80, 100]],
    ]);
    expect(card.overall).toMatchObject({
      testsTaken: 2,
      testsMissed: 0,
      bestRank: 1,
      strongest: 'Physics',
      weakest: 'Chemistry',
    });
    // 156 of 212 across both tests.
    expect(card.overall.percent).toBe(73.58);
    expect((await t.call('parent', 'GET', `/students/${aarav.id}/report-card`)).status).toBe(403);
    expect((await t.call('teacher', 'GET', `/students/${diya.id}/tests`)).status).toBe(200);
  });

  it('deletes an unused draft and protects questions in use', async () => {
    const draft = await t.ok<TestDetail>('teacher', 'POST', '/tests', {
      name: 'Spare',
      batchIds: [a.batch.id],
      date: '2026-12-20',
      subjects: [{ subjectId: a.physics.id, maxMarks: 50 }],
    });
    expect((await t.call('teacher', 'DELETE', `/tests/${draft.id}`)).status).toBe(204);
    const changed = await t.call('teacher', 'PUT', `/questions/${mcq.id}`, {
      subjectId: a.physics.id,
      type: 'numeric',
      text: 'x',
      numericAnswer: 1,
    });
    expect(changed.status).toBe(409);
  });

  it('counts online test answers in the chapter analytics', async () => {
    const ch = await t.ok<StudentChapters>('student', 'GET', `/students/${kabir.id}/chapters`);
    expect(ch.chapters.reduce((n, c) => n + c.attempted, 0)).toBe(3);
    expect(ch.chapters.map((c) => c.subjectName).sort()).toEqual([
      'Chemistry',
      'Physics',
      'Physics',
    ]);
  });
});
