import type {
  Batch,
  Doubt,
  DoubtDetail,
  DoubtStats,
  FileRef,
  Material,
  MaterialViews,
  MyDoubts,
  MyLibrary,
  SimilarDoubt,
  Student,
  VideoPlayback,
} from '@coaching/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VdoCipher } from '../src/modules/library/vdocipher';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { login, PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const VOICE = Buffer.from('fake m4a voice note');

function multipart(name: string, mime: string, data: Buffer) {
  const boundary = `----coaching${Math.random().toString(16).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${mime}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return {
    body: Buffer.concat([head, data, tail]),
    type: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('VdoCipher', () => {
  it('hands out a stub token without a secret, and refuses in production', async () => {
    const dev = new VdoCipher({ vdocipher: {}, isProduction: false });
    expect(dev.enabled).toBe(true);
    expect(await dev.playback('a'.repeat(32), 'Kabir')).toMatchObject({ testMode: true });
    expect(new VdoCipher({ vdocipher: {}, isProduction: true }).enabled).toBe(false);
  });

  it('asks for a one-time token with the watermark', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ otp: 'otp123', playbackInfo: 'info456' }));
    };
    const vdo = new VdoCipher(
      { vdocipher: { apiSecret: 'sekret' }, isProduction: true },
      fetchImpl as never,
    );
    const p = await vdo.playback('b'.repeat(32), 'Kabir Rao · ••••3210');
    expect(p).toEqual({ otp: 'otp123', playbackInfo: 'info456', testMode: false });
    expect(calls[0]!.url).toBe(`https://dev.vdocipher.com/api/videos/${'b'.repeat(32)}/otp`);
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe(
      'Apisecret sekret',
    );
    const body = JSON.parse(calls[0]!.init.body as string) as { annotate: string; ttl: number };
    expect(JSON.parse(body.annotate)[0]).toMatchObject({
      type: 'rtext',
      text: 'Kabir Rao · ••••3210',
    });
  });
});

// The test clock starts on Saturday 2026-12-12 at 15:30 in India.
describeDb('study material, recorded lectures and doubts', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let other: Batch;
  let chapter: { id: number };
  let notes: Material;
  let lecture: Material;
  let doubt: DoubtDetail;
  /** Signed in as the parent of a student in the other batch. */
  let isha: string;

  const token = (as: string) => (t.tokens as Record<string, string>)[as] ?? as;
  const upload = async (as: string, name: string, mime: string, data: Buffer) => {
    const m = multipart(name, mime, data);
    const res = await t.app.inject({
      method: 'POST',
      url: '/files',
      payload: m.body,
      headers: { authorization: `Bearer ${token(as)}`, 'content-type': m.type },
    });
    expect(res.statusCode).toBe(201);
    return res.json<FileRef>();
  };
  const download = (as: string, id: number) =>
    t.app.inject({
      method: 'GET',
      url: `/files/${id}`,
      headers: { authorization: `Bearer ${token(as)}` },
    });
  const pushes = (since: number, title: string) =>
    t.providers.push.sent.slice(since).filter((p) => p.message.title === title);
  const playPath = (url: string) => url.replace('http://api.test', '');

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    chapter = await t.ok('owner', 'POST', '/chapters', {
      subjectId: a.physics.id,
      name: 'Laws of motion',
      plannedHours: 8,
      topics: ['Newton’s laws', 'Friction'],
    });
    other = await t.ok<Batch>('owner', 'POST', '/batches', {
      name: 'NEET 2028 Evening',
      code: 'neet28-e',
      courseId: a.course.id,
      centreId: a.centre.id,
      academicYearId: a.year.id,
      defaultRoomId: a.room2.id,
      startsOn: '2026-06-01',
      endsOn: '2027-03-31',
      capacity: 40,
      teachers: [],
    });
    const admit = (
      name: string,
      extra: Record<string, unknown>,
      guardianPhone: string,
      batchId: number,
    ) =>
      t.ok<Student>('frontDesk', 'POST', '/admissions', {
        student: { name, ...extra },
        guardians: [{ name: `Parent of ${name}`, phone: guardianPhone, relation: 'mother' }],
        batchIds: [batchId],
        joinedOn: '2026-12-01',
        consents,
      });
    await admit('Kabir Rao', { phone: PHONES.student }, PHONES.parent, a.batch.id);
    await admit('Aarav Shah', {}, '9811111111', a.batch.id);
    await admit('Isha Kulkarni', {}, '9822222222', other.id);
    for (const as of ['parent', 'teacher'] as const)
      await t.ok(
        as,
        'POST',
        '/me/push-tokens',
        { token: `ExponentPushToken[${as}]`, platform: 'android' },
        204,
      );
    isha = await login(t as never, '+919822222222');
    await t.runJobs();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('shares notes with a batch and tells the families', async () => {
    const pdf = await upload('teacher', 'Newton notes.pdf', 'application/pdf', PDF);
    const before = t.providers.push.sent.length;
    notes = await t.ok<Material>('teacher', 'POST', '/materials', {
      subjectId: a.physics.id,
      chapterId: chapter.id,
      title: 'Newton’s laws: class notes',
      kind: 'notes',
      batchIds: [a.batch.id],
      fileIds: [pdf.id],
    });
    expect(notes).toMatchObject({
      kind: 'notes',
      chapterName: 'Laws of motion',
      subjectName: 'Physics',
      batches: [{ id: a.batch.id, name: 'JEE 2028 Morning' }],
      files: [expect.objectContaining({ id: pdf.id })],
      createdByName: 'Teacher Meera',
    });
    await t.runJobs();
    expect(pushes(before, 'New study material')).toHaveLength(1);

    // Kabir's family sees it and can open the file; a family in another batch can't.
    const lib = await t.ok<MyLibrary>('parent', 'GET', '/me/library');
    expect(lib.students[0]!.items.map((m) => m.title)).toEqual(['Newton’s laws: class notes']);
    expect((await download('parent', pdf.id)).statusCode).toBe(200);
    expect((await download(isha, pdf.id)).statusCode).toBe(403);
    expect((await t.ok<MyLibrary>(isha, 'GET', '/me/library')).students[0]!.items).toEqual([]);
  });

  it('checks what teachers may share', async () => {
    const noFile = await t.call('teacher', 'POST', '/materials', {
      subjectId: a.physics.id,
      title: 'DPP 1',
      kind: 'dpp',
      batchIds: [a.batch.id],
    });
    expect(noFile.status).toBe(400);
    const foreign = await t.call('teacher', 'POST', '/materials', {
      subjectId: a.physics.id,
      title: 'Useful link',
      kind: 'link',
      url: 'https://ncert.nic.in/textbook.php',
      batchIds: [other.id],
    });
    expect(foreign.status).toBe(403);
    const wrongChapter = await t.call('owner', 'POST', '/materials', {
      subjectId: a.chemistry.id,
      chapterId: chapter.id,
      title: 'Link',
      kind: 'link',
      url: 'https://ncert.nic.in/',
      batchIds: [other.id],
    });
    expect(wrongChapter.status).toBe(400);
    expect((await t.call('frontDesk', 'GET', '/materials')).status).toBe(403);

    // A draft stays hidden from families until it is published.
    const draft = await t.ok<Material>('owner', 'POST', '/materials', {
      subjectId: a.physics.id,
      title: 'Formula sheet (draft)',
      kind: 'link',
      url: 'https://example.org/formulas',
      batchIds: [a.batch.id],
      published: false,
    });
    const lib = await t.ok<MyLibrary>('student', 'GET', '/me/library');
    expect(lib.students[0]!.items.some((m) => m.id === draft.id)).toBe(false);
    const before = t.providers.push.sent.length;
    await t.ok('owner', 'PUT', `/materials/${draft.id}`, {
      subjectId: a.physics.id,
      title: 'Formula sheet',
      kind: 'link',
      url: 'https://example.org/formulas',
      batchIds: [a.batch.id],
      published: true,
    });
    await t.runJobs();
    expect(pushes(before, 'New study material')).toHaveLength(1);
    const after = await t.ok<MyLibrary>('student', 'GET', '/me/library');
    expect(after.students[0]!.items.some((m) => m.id === draft.id)).toBe(true);
    await t.ok('owner', 'DELETE', `/materials/${draft.id}`, undefined, 204);

    const list = await t.ok<{ items: Material[] }>(
      'teacher',
      'GET',
      `/materials?chapterId=${chapter.id}`,
    );
    expect(list.items.map((m) => m.id)).toEqual([notes.id]);
  });

  it('plays a recorded lecture with the viewer’s name over it and saves progress', async () => {
    lecture = await t.ok<Material>('teacher', 'POST', '/materials', {
      subjectId: a.physics.id,
      chapterId: chapter.id,
      title: 'Friction, lecture 3',
      kind: 'video',
      video: { provider: 'youtube', ref: 'https://youtu.be/dQw4w9WgXcQ', durationMinutes: 10 },
      batchIds: [a.batch.id],
    });
    expect(lecture.video).toEqual({ provider: 'youtube', ref: 'dQw4w9WgXcQ', durationMinutes: 10 });

    // Families don't get the raw video id, only a player link.
    const mine = await t.ok<MyLibrary>('student', 'GET', '/me/library');
    const item = mine.students[0]!.items.find((m) => m.id === lecture.id)!;
    expect(item.video).toMatchObject({ provider: 'youtube', ref: null });
    expect(item.progress).toBeNull();

    const play = await t.ok<VideoPlayback>('student', 'GET', `/materials/${lecture.id}/play`);
    expect(play.playerUrl).toMatch(/^http:\/\/api\.test\/play\//);
    const page = await t.app.inject({ method: 'GET', url: playPath(play.playerUrl) });
    expect(page.statusCode).toBe(200);
    expect(page.headers['content-security-policy']).toContain("connect-src 'self'");
    expect(page.headers['content-security-policy']).toContain('frame-ancestors');
    expect(page.body).toContain('"dQw4w9WgXcQ"');
    expect(page.body).toContain('Kabir Rao · ••••');

    const progress = (body: unknown) =>
      t.app.inject({
        method: 'POST',
        url: `${playPath(play.playerUrl)}/progress`,
        payload: body as never,
      });
    let res = await progress({ positionSeconds: 120, watchedSeconds: 120, durationSeconds: 600 });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ percent: 20, completed: false });
    // Reports can't claim more than ten minutes at once.
    res = await progress({ positionSeconds: 590, watchedSeconds: 900 });
    expect(res.statusCode).toBe(400);
    res = await progress({ positionSeconds: 560, watchedSeconds: 440 });
    expect(res.json()).toMatchObject({ percent: 93, completed: true });

    const views = await t.ok<MaterialViews>('teacher', 'GET', `/materials/${lecture.id}/views`);
    expect(views).toMatchObject({ durationSeconds: 600, watched: 1, started: 1 });
    expect(views.students.map((s) => [s.studentName, s.percent])).toEqual([
      ['Aarav Shah', 0],
      ['Kabir Rao', 93],
    ]);
    const again = await t.ok<VideoPlayback>('parent', 'GET', `/materials/${lecture.id}/play`);
    expect(again.startAt).toBe(560);

    // A tampered or old link stops working.
    const bad = await t.app.inject({ method: 'GET', url: `${playPath(play.playerUrl)}x` });
    expect(bad.statusCode).toBe(403);
    t.clock.advance(5 * 60 * 60_000);
    expect((await progress({ positionSeconds: 1, watchedSeconds: 1 })).statusCode).toBe(403);
  });

  it('lets staff preview without saving progress, and keeps other families out', async () => {
    const preview = await t.ok<VideoPlayback>('teacher', 'GET', `/materials/${lecture.id}/play`);
    const res = await t.app.inject({
      method: 'POST',
      url: `${playPath(preview.playerUrl)}/progress`,
      payload: { positionSeconds: 30, watchedSeconds: 30 },
    });
    expect(res.statusCode).toBe(204);
    expect((await t.call(isha, 'GET', `/materials/${lecture.id}/play`)).status).toBe(403);
    expect((await t.call('student', 'GET', `/materials/${notes.id}/play`)).status).toBe(400);
  });

  it('shows a test-mode screen for VdoCipher lectures until it is set up', async () => {
    const drm = await t.ok<Material>('owner', 'POST', '/materials', {
      subjectId: a.physics.id,
      title: 'Friction, DRM copy',
      kind: 'video',
      video: { provider: 'vdocipher', ref: 'c'.repeat(32) },
      batchIds: [a.batch.id],
      notify: false,
    });
    const play = await t.ok<VideoPlayback>('student', 'GET', `/materials/${drm.id}/play`);
    const page = await t.app.inject({ method: 'GET', url: playPath(play.playerUrl) });
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Test mode');
  });

  it('sends a doubt to the subject teacher, who answers it', async () => {
    const photo = await upload('student', 'question 7.png', 'image/png', PNG);
    const before = t.providers.push.sent.length;
    doubt = await t.ok<DoubtDetail>('student', 'POST', '/doubts', {
      subjectId: a.physics.id,
      chapterId: chapter.id,
      text: 'Why is the friction force on a block on an incline mg sin θ when it does not move?',
      fileIds: [photo.id],
    });
    expect(doubt).toMatchObject({
      studentName: 'Kabir Rao',
      batchName: 'JEE 2028 Morning',
      subjectName: 'Physics',
      chapterName: 'Laws of motion',
      status: 'open',
      assignedToName: 'Teacher Meera',
      hasFiles: true,
      messages: 1,
    });
    await t.runJobs();
    expect(pushes(before, 'New doubt')).toHaveLength(1);

    // The teacher's inbox has it; the front desk can't answer doubts.
    const inbox = await t.ok<{ items: Doubt[] }>('teacher', 'GET', '/doubts');
    expect(inbox.items.map((d) => d.id)).toEqual([doubt.id]);
    expect((await t.call('frontDesk', 'GET', '/doubts')).status).toBe(403);
    expect((await download('teacher', photo.id)).statusCode).toBe(200);
    expect((await download('parent', photo.id)).statusCode).toBe(200);

    t.clock.advance(40 * 60_000);
    const voice = await upload('teacher', 'answer.m4a', 'audio/mp4', VOICE);
    const sent = t.providers.push.sent.length;
    const answered = await t.ok<DoubtDetail>(
      'teacher',
      'POST',
      `/doubts/${doubt.id}/reply`,
      {
        body: 'At rest, friction balances the component of gravity along the slope.',
        fileIds: [voice.id],
      },
      200,
    );
    expect(answered.status).toBe('answered');
    expect(answered.thread.map((m) => [m.fromStaff, m.files.length])).toEqual([
      [false, 1],
      [true, 1],
    ]);
    await t.runJobs();
    expect(pushes(sent, 'Doubt answered')).toHaveLength(1);
    expect((await download('student', voice.id)).statusCode).toBe(200);

    // A follow-up puts it back in the queue; then the student marks it resolved.
    const follow = await t.ok<DoubtDetail>(
      'student',
      'POST',
      `/doubts/${doubt.id}/reply`,
      {
        body: 'And when it starts sliding?',
      },
      200,
    );
    expect(follow.status).toBe('open');
    await t.ok('teacher', 'POST', `/doubts/${doubt.id}/reply`, { body: 'Then it is μ N.' }, 200);
    const done = await t.ok<DoubtDetail>('student', 'POST', `/doubts/${doubt.id}/resolve`, {}, 200);
    expect(done.status).toBe('resolved');
    expect(done.firstAnsweredAt).toBe(answered.firstAnsweredAt);

    const mine = await t.ok<MyDoubts>('parent', 'GET', '/me/doubts');
    expect(mine.students[0]!.items[0]).toMatchObject({
      id: doubt.id,
      status: 'resolved',
      messages: 4,
    });
  });

  it('finds similar doubts answered before', async () => {
    const res = await t.ok<{ items: SimilarDoubt[] }>(
      'student',
      'POST',
      '/doubts/similar',
      {
        subjectId: a.physics.id,
        chapterId: chapter.id,
        text: 'friction on block kept on incline',
      },
      200,
    );
    expect(res.items[0]).toMatchObject({
      id: doubt.id,
      answer: 'At rest, friction balances the component of gravity along the slope.',
      answerHasFiles: true,
      answeredByName: 'Teacher Meera',
    });
    const none = await t.ok<{ items: SimilarDoubt[] }>(
      'student',
      'POST',
      '/doubts/similar',
      {
        subjectId: a.physics.id,
        text: 'balancing redox equations',
      },
      200,
    );
    expect(none.items).toEqual([]);

    const second = await t.ok<DoubtDetail>('student', 'POST', '/doubts', {
      subjectId: a.physics.id,
      text: 'Friction force on a block on an incline: which way does it act?',
    });
    const forTeacher = await t.ok<DoubtDetail>('teacher', 'GET', `/doubts/${second.id}`);
    expect(forTeacher.similar?.map((s) => s.id)).toEqual([doubt.id]);
    // Unanswered doubts can be taken back; answered ones can't.
    await t.ok('student', 'DELETE', `/doubts/${second.id}`, undefined, 204);
    expect((await t.call('student', 'DELETE', `/doubts/${doubt.id}`)).status).toBe(409);
  });

  it('routes doubts with no subject teacher to the batch, and lets the owner reassign', async () => {
    const chem = await t.ok<DoubtDetail>('student', 'POST', '/doubts', {
      subjectId: a.chemistry.id,
      text: 'How do I balance a redox equation in acid?',
    });
    expect(chem.assignedToId).toBeNull();
    // Unclaimed doubts in the teacher's batches show in their inbox.
    const inbox = await t.ok<{ items: Doubt[] }>('teacher', 'GET', '/doubts?status=open');
    expect(inbox.items.map((d) => d.id)).toEqual([chem.id]);
    expect(
      (await t.call('teacher', 'POST', `/doubts/${chem.id}/assign`, { teacherId: null })).status,
    ).toBe(403);
    const given = await t.ok<DoubtDetail>(
      'owner',
      'POST',
      `/doubts/${chem.id}/assign`,
      {
        teacherId: t.users.teacher.id,
      },
      200,
    );
    expect(given.assignedToName).toBe('Teacher Meera');
    const notTeacher = await t.call('owner', 'POST', `/doubts/${chem.id}/assign`, {
      teacherId: t.users.frontDesk.id,
    });
    expect(notTeacher.status).toBe(400);
    // Another family can't read it.
    expect((await t.call(isha, 'GET', `/doubts/${chem.id}`)).status).toBe(403);
  });

  it('shows the owner how quickly teachers answer', async () => {
    expect((await t.call('teacher', 'GET', '/doubts/stats')).status).toBe(403);
    const stats = await t.ok<DoubtStats>('owner', 'GET', '/doubts/stats');
    expect(stats.open).toBe(1);
    expect(stats.teachers).toEqual([
      {
        teacherId: t.users.teacher.id,
        name: 'Teacher Meera',
        open: 1,
        answered: 1,
        avgFirstAnswerMinutes: 40,
      },
    ]);
  });
});
