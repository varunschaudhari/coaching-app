import type {
  BatchChapters,
  GeneratedPaper,
  ImportResult,
  MyPractice,
  PracticeFeedback,
  PracticeSet,
  Question,
  QuestionSource,
  Student,
  StudentChapters,
  TestDetail,
} from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };

function csvOf(rows: string[][]) {
  return rows
    .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(','))
    .join('\n');
}

describeDb('papers, import, chapter analytics and practice', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kinematics: { id: number };
  let optics: { id: number };
  let kabir: Student;
  let bank: Question[];

  const header = [
    'subject',
    'chapter',
    'type',
    'difficulty',
    'question',
    'option_a',
    'option_b',
    'answer',
    'solution',
    'source',
  ];
  const rows: string[][] = [];
  const diff = [
    'easy',
    'easy',
    'easy',
    'easy',
    'medium',
    'medium',
    'medium',
    'medium',
    'hard',
    'hard',
  ];
  diff.forEach((d, i) =>
    rows.push([
      'Physics',
      'Kinematics',
      'single',
      d,
      `Kinematics question ${i + 1}, with $v = u + at$`,
      'Right',
      'Wrong',
      'A',
      'Because',
      i < 3 ? 'JEE Main 2023' : '',
    ]),
  );
  for (let i = 0; i < 3; i++)
    rows.push([
      'Physics',
      'Optics',
      'mcq',
      'medium',
      `Optics question ${i + 1}`,
      'Right',
      'Wrong',
      'a',
      '',
      '',
    ]);
  rows.push(['Physics', 'Optics', 'numeric', 'easy', 'Optics question 1', '', '', '2', '', '']); // same text as a row above
  rows.push(['Biology', '', 'single', 'easy', 'Cells?', 'x', 'y', 'A', '', '']);
  const file = csvOf([header, ...rows]);

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    kinematics = await t.ok('owner', 'POST', '/chapters', {
      subjectId: a.physics.id,
      name: 'Kinematics',
    });
    optics = await t.ok('owner', 'POST', '/chapters', { subjectId: a.physics.id, name: 'Optics' });
    kabir = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Kabir Rao', phone: PHONES.student },
      guardians: [{ name: 'Parent of Kabir', phone: PHONES.parent, relation: 'mother' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-01',
      consents,
    });
    await t.runJobs();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('imports questions from CSV after a check, and skips duplicates', async () => {
    const tpl = await t.call('teacher', 'GET', '/questions/import-template.csv');
    expect(tpl.status).toBe(200);
    expect(tpl.raw).toContain('subject,chapter,topic,type,difficulty,question');

    expect((await t.call('frontDesk', 'POST', '/questions/import', { csv: file })).status).toBe(
      403,
    );
    const check = await t.ok<ImportResult>(
      'teacher',
      'POST',
      '/questions/import',
      { csv: file },
      200,
    );
    expect(check).toMatchObject({ valid: 13, invalid: 1, duplicates: 1, created: 0 });
    expect(check.rows.at(-1)).toMatchObject({
      row: 16,
      ok: false,
      errors: ['Subject "Biology" is not set up'],
    });
    expect(check.rows[0]!.preview).toMatchObject({
      subject: 'Physics',
      chapter: 'Kinematics',
      type: 'single',
    });
    expect((await t.ok<{ total: number }>('teacher', 'GET', '/questions')).total).toBe(0);

    const done = await t.ok<ImportResult>(
      'teacher',
      'POST',
      '/questions/import',
      { csv: file, dryRun: false },
      200,
    );
    expect(done.created).toBe(13);
    const again = await t.ok<ImportResult>(
      'teacher',
      'POST',
      '/questions/import',
      { csv: file },
      200,
    );
    expect(again).toMatchObject({ valid: 0, duplicates: 14 });
    bank = (await t.ok<{ items: Question[] }>('teacher', 'GET', '/questions', undefined)).items;
    expect(bank).toHaveLength(13);
    expect(bank.find((q) => q.text.startsWith('Optics question 2'))).toMatchObject({
      correct: ['A'],
      chapterId: optics.id,
    });

    const bad = await t.call('teacher', 'POST', '/questions/import', { csv: 'name,phone\nx,y' });
    expect(bad.status).toBe(400);
  });

  it('lists previous-year sources and generates a paper from a blueprint', async () => {
    const sources = await t.ok<{ items: QuestionSource[] }>('teacher', 'GET', '/questions/sources');
    expect(sources.items).toEqual([{ source: 'JEE Main 2023', count: 3, subjects: ['Physics'] }]);

    const blueprint = {
      rules: [{ subjectId: a.physics.id, chapterIds: [kinematics.id], count: 6 }],
      seed: 11,
    };
    const p = await t.ok<GeneratedPaper>('teacher', 'POST', '/papers/generate', blueprint, 200);
    expect(p.questions).toHaveLength(6);
    expect(p.totalMarks).toBe(24);
    expect(p.shortfalls).toEqual([]);
    expect(p.questions.every((q) => q.chapterId === kinematics.id)).toBe(true);
    expect(p.questions[0]!.difficulty).toBe('easy');
    const same = await t.ok<GeneratedPaper>('teacher', 'POST', '/papers/generate', blueprint, 200);
    expect(same.questions.map((q) => q.id)).toEqual(p.questions.map((q) => q.id));

    const short = await t.ok<GeneratedPaper>(
      'teacher',
      'POST',
      '/papers/generate',
      {
        rules: [{ subjectId: a.physics.id, chapterIds: [optics.id], count: 5 }],
      },
      200,
    );
    expect(short.shortfalls).toEqual([
      { subjectId: a.physics.id, subjectName: 'Physics', wanted: 5, found: 3 },
    ]);

    const pyq = await t.ok<GeneratedPaper>(
      'teacher',
      'POST',
      '/papers/generate',
      {
        rules: [{ subjectId: a.physics.id, count: 10 }],
        previousYearOnly: true,
      },
      200,
    );
    expect(pyq.questions.map((q) => q.source)).toEqual([
      'JEE Main 2023',
      'JEE Main 2023',
      'JEE Main 2023',
    ]);

    // Questions used in a recent test are left out.
    const used = p.questions.slice(0, 2).map((q) => q.id);
    await t.ok<TestDetail>('teacher', 'POST', '/tests', {
      name: 'Kinematics quiz',
      mode: 'online',
      batchIds: [a.batch.id],
      date: '2026-12-10',
      startTime: '10:00',
      durationMinutes: 30,
      questions: used.map((questionId) => ({ questionId })),
    });
    const fresh = await t.ok<GeneratedPaper>(
      'teacher',
      'POST',
      '/papers/generate',
      {
        rules: [{ subjectId: a.physics.id, count: 13 }],
      },
      200,
    );
    expect(fresh.questions).toHaveLength(11);
    expect(fresh.questions.some((q) => used.includes(q.id))).toBe(false);
    const any = await t.ok<GeneratedPaper>(
      'teacher',
      'POST',
      '/papers/generate',
      {
        rules: [{ subjectId: a.physics.id, count: 13 }],
        avoidUsedDays: 0,
      },
      200,
    );
    expect(any.questions).toHaveLength(13);
    expect((await t.call('teacher', 'POST', '/papers/generate', { rules: [] })).status).toBe(400);
  });

  it('lets a student practise a chapter, checks each answer at once and finds weak chapters', async () => {
    const empty = await t.ok<MyPractice>('student', 'GET', '/me/practice');
    expect(empty.students[0]).toMatchObject({ id: kabir.id, weak: [], recent: [] });
    expect(empty.students[0]!.subjects.map((s) => s.name)).toEqual(['Chemistry', 'Physics']);

    const biology = await t.ok<{ id: number }>('owner', 'POST', '/subjects', {
      name: 'Biology',
      code: 'BIO',
    });
    expect(
      (await t.call('student', 'POST', '/me/practice', { subjectId: biology.id })).status,
    ).toBe(403);
    expect(
      (await t.call('student', 'POST', '/me/practice', { subjectId: a.chemistry.id })).status,
    ).toBe(409);

    const set = await t.ok<PracticeSet>('student', 'POST', '/me/practice', {
      subjectId: a.physics.id,
      chapterIds: [kinematics.id],
      count: 5,
    });
    expect(set.questions).toHaveLength(5);
    expect(set.chapterNames).toEqual(['Kinematics']);
    expect(JSON.stringify(set.questions)).not.toMatch(/"correct(Options)?"|"solution"/);

    expect((await t.call('teacher', 'GET', `/practice/${set.id}`)).status).toBe(403);
    const q0 = set.questions[0]!;
    expect(
      (
        await t.call('student', 'POST', `/practice/${set.id}/answer`, {
          questionId: q0.id,
          answer: null,
        })
      ).status,
    ).toBe(400);
    const outsider = bank.find((q) => !set.questions.some((x) => x.id === q.id))!;
    expect(
      (
        await t.call('student', 'POST', `/practice/${set.id}/answer`, {
          questionId: outsider.id,
          answer: ['A'],
        })
      ).status,
    ).toBe(400);

    // Wrong every time: B is never the answer.
    for (const q of set.questions) {
      const f = await t.ok<PracticeFeedback>(
        'student',
        'POST',
        `/practice/${set.id}/answer`,
        { questionId: q.id, answer: ['B'] },
        200,
      );
      expect(f).toMatchObject({ correct: false, correctOptions: ['A'], solution: 'Because' });
    }
    // A second answer does not change the first.
    const again = await t.ok<PracticeFeedback>(
      'parent',
      'POST',
      `/practice/${set.id}/answer`,
      { questionId: q0.id, answer: ['A'] },
      200,
    );
    expect(again.correct).toBe(false);
    const finished = await t.ok<PracticeSet>('parent', 'GET', `/practice/${set.id}`);
    expect(finished).toMatchObject({ answered: 5, correct: 0 });
    expect(finished.completedAt).not.toBeNull();
    expect(finished.questions[0]!.answered).toMatchObject({ answer: ['B'], correct: false });

    const chapters = await t.ok<StudentChapters>('parent', 'GET', `/students/${kabir.id}/chapters`);
    expect(chapters.weak.map((c) => [c.chapterName, c.attempted, c.accuracy])).toEqual([
      ['Kinematics', 5, 0],
    ]);
    expect((await t.call('frontDesk', 'GET', `/batches/${a.batch.id}/chapters`)).status).toBe(403);
    const batch = await t.ok<BatchChapters>('teacher', 'GET', `/batches/${a.batch.id}/chapters`);
    expect(batch.rows).toHaveLength(1);
    expect(batch.rows[0]).toMatchObject({ chapterName: 'Kinematics', students: 1, weak: true });
    expect(batch.rows[0]!.weakStudents).toEqual([{ id: kabir.id, name: 'Kabir Rao', accuracy: 0 }]);

    const mine = await t.ok<MyPractice>('student', 'GET', '/me/practice');
    expect(mine.students[0]!.weak.map((w) => w.chapterName)).toEqual(['Kinematics']);
    expect(mine.students[0]!.recent[0]).toMatchObject({
      id: set.id,
      total: 5,
      answered: 5,
      correct: 0,
    });

    // The next set prefers questions not practised in the last 30 days.
    const next = await t.ok<PracticeSet>('parent', 'POST', '/me/practice', {
      studentId: kabir.id,
      subjectId: a.physics.id,
      chapterIds: [kinematics.id],
      count: 5,
    });
    expect(next.questions.some((q) => set.questions.some((x) => x.id === q.id))).toBe(false);
  });
});
