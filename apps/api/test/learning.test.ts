import type {
  ClassSession,
  DashboardSummary,
  FileRef,
  HomeworkDetail,
  MyHomework,
  Notice,
  NoticeForMe,
  Student,
  SyllabusOverviewRow,
  SyllabusProgress,
  TimetableSlot,
} from '@coaching/types';
import ExcelJS from 'exceljs';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { modulesFor } from '../src/modules';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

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

// The test clock starts on Saturday 2026-12-12 at 15:30 in India.
describeDb('homework, files, syllabus, notices, dashboard and reports', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kabir: Student;
  let aarav: Student;
  let hw: HomeworkDetail;
  let worksheet: FileRef;
  let chapter: { id: number; topics: Array<{ id: number; name: string }> };

  const token = (as: string) => (t.tokens as Record<string, string>)[as] ?? as;
  const upload = async (as: string, name: string, mime: string, data: Buffer) => {
    const m = multipart(name, mime, data);
    const res = await t.app.inject({
      method: 'POST',
      url: '/files',
      payload: m.body,
      headers: { authorization: `Bearer ${token(as)}`, 'content-type': m.type },
    });
    return { status: res.statusCode, body: res.json() as FileRef & { message?: string } };
  };
  const download = (as: string, id: number) =>
    t.app.inject({
      method: 'GET',
      url: `/files/${id}`,
      headers: { authorization: `Bearer ${token(as)}` },
    });

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    chapter = await t.ok('owner', 'POST', '/chapters', {
      subjectId: a.physics.id,
      name: 'Kinematics',
      plannedHours: 6,
      topics: ['Motion in a line', 'Projectile motion', 'Relative velocity'],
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
    await t.ok(
      'parent',
      'POST',
      '/me/push-tokens',
      { token: 'ExponentPushToken[sunita]', platform: 'android' },
      204,
    );
    await t.runJobs();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('uploads files and checks what they really are', async () => {
    const ok = await upload('teacher', 'Kinematics worksheet.pdf', 'application/pdf', PDF);
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ name: 'Kinematics worksheet.pdf', mime: 'application/pdf' });
    worksheet = ok.body;

    const fake = await upload(
      'teacher',
      'virus.pdf',
      'application/pdf',
      Buffer.from('MZ not a pdf'),
    );
    expect(fake.status).toBe(400);
    const exe = await upload('teacher', 'app.exe', 'application/x-msdownload', PDF);
    expect(exe.status).toBe(400);
    const weird = await upload('student', '../../etc/passwd.png', 'image/png', PNG);
    expect(weird.status).toBe(201);
    expect(weird.body.name).not.toContain('/');

    // Before it is attached anywhere, only the uploader can open it.
    expect((await download('teacher', worksheet.id)).statusCode).toBe(200);
    expect((await download('parent', worksheet.id)).statusCode).toBe(403);
    // A file can be deleted by its uploader while it is not attached.
    expect((await t.call('teacher', 'DELETE', `/files/${weird.body.id}`)).status).toBe(403);
    expect((await t.call('student', 'DELETE', `/files/${weird.body.id}`)).status).toBe(204);
  });

  it('lets teachers give homework and tells families', async () => {
    const before = t.providers.push.sent.length;
    hw = await t.ok<HomeworkDetail>('teacher', 'POST', '/homework', {
      batchIds: [a.batch.id],
      subjectId: a.physics.id,
      title: 'Projectile problems 1 to 10',
      description: 'Show the working for each one.',
      dueDate: '2026-12-14',
      fileIds: [worksheet.id],
    });
    expect(hw).toMatchObject({
      subjectName: 'Physics',
      maxMarks: null,
      files: [expect.objectContaining({ id: worksheet.id })],
      counts: { students: 2, submitted: 0, late: 0, checked: 0 },
    });
    expect(hw.submissions.map((s) => [s.studentName, s.status])).toEqual([
      ['Aarav Shah', 'pending'],
      ['Kabir Rao', 'pending'],
    ]);
    await t.runJobs();
    const pushes = t.providers.push.sent
      .slice(before)
      .filter((p) => p.message.title === 'New homework');
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.message.body).toContain('Projectile problems');

    // Due dates can't be in the past; front desk does not set homework.
    const past = await t.call('teacher', 'POST', '/homework', {
      batchIds: [a.batch.id],
      subjectId: a.physics.id,
      title: 'Old',
      dueDate: '2026-12-01',
    });
    expect(past.status).toBe(400);
    expect((await t.call('frontDesk', 'GET', '/homework')).status).toBe(403);
    const other = await t.newUser('Teacher Arjun', '+919833333333', 'teacher');
    expect((await t.call(other.token, 'GET', `/homework/${hw.id}`)).status).toBe(403);
    expect((await t.call(other.token, 'GET', '/homework')).body).toEqual({ items: [] });

    // The worksheet is now open to the batch's families, and no longer deletable.
    expect((await download('parent', worksheet.id)).statusCode).toBe(200);
    const stranger = await t.newUser('Parent Elsewhere', '+919866666666', 'parent');
    expect((await download(stranger.token, worksheet.id)).statusCode).toBe(403);
    expect((await t.call('teacher', 'DELETE', `/files/${worksheet.id}`)).status).toBe(409);
  });

  it('lets students and parents hand in homework', async () => {
    const mine = await t.ok<MyHomework>('student', 'GET', '/me/homework');
    expect(mine.students).toEqual([
      expect.objectContaining({
        name: 'Kabir Rao',
        items: [
          expect.objectContaining({
            id: hw.id,
            submission: expect.objectContaining({ status: 'pending' }),
          }),
        ],
      }),
    ]);
    const photo = await upload('student', 'page1.png', 'image/png', PNG);
    const sub = await t.ok<{ status: string; files: FileRef[] }>(
      'student',
      'POST',
      `/homework/${hw.id}/submit`,
      { text: 'Done, see photo.', fileIds: [photo.body.id] },
      200,
    );
    expect(sub).toMatchObject({
      status: 'submitted',
      files: [expect.objectContaining({ name: 'page1.png' })],
    });
    expect(
      (await t.call('student', 'POST', `/homework/${hw.id}/submit`, { fileIds: [] })).status,
    ).toBe(400);
    // Another family's child is out of reach, and staff don't submit.
    expect(
      (
        await t.call('parent', 'POST', `/homework/${hw.id}/submit`, {
          studentId: aarav.id,
          text: 'x',
        })
      ).status,
    ).toBe(403);
    expect(
      (await t.call('teacher', 'POST', `/homework/${hw.id}/submit`, { text: 'x' })).status,
    ).toBe(403);
    // The teacher can open the submitted photo; another parent cannot.
    expect((await download('teacher', photo.body.id)).statusCode).toBe(200);
    const stranger = await t.newUser('Parent Stranger', '+919844444444', 'parent');
    expect((await download(stranger.token, photo.body.id)).statusCode).toBe(403);

    // After the due date it counts as late, while late work is allowed.
    t.clock.current = new Date('2026-12-15T06:00:00Z');
    const late = await t.ok<{ status: string }>(
      'parent',
      'POST',
      `/homework/${hw.id}/submit`,
      { studentId: kabir.id, text: 'Updated answers' },
      200,
    );
    expect(late.status).toBe('late');
    t.clock.current = new Date('2026-12-12T10:00:00Z');
  });

  it('lets the teacher check work, including work done on paper', async () => {
    const before = t.providers.push.sent.length;
    const bad = await t.call('teacher', 'POST', `/homework/${hw.id}/check`, {
      entries: [{ studentId: kabir.id }],
    });
    expect(bad.status).toBe(400);
    const checked = await t.ok<HomeworkDetail>(
      'teacher',
      'POST',
      `/homework/${hw.id}/check`,
      {
        entries: [
          { studentId: kabir.id, grade: 'A', remark: 'Neat working' },
          { studentId: aarav.id, grade: 'B', remark: 'Handed in on paper' },
        ],
      },
      200,
    );
    expect(checked.counts).toMatchObject({ checked: 2 });
    expect(checked.submissions.map((s) => [s.studentName, s.status, s.grade])).toEqual([
      ['Aarav Shah', 'checked', 'B'],
      ['Kabir Rao', 'checked', 'A'],
    ]);
    await t.runJobs();
    const pushes = t.providers.push.sent
      .slice(before)
      .filter((p) => p.message.title === 'Homework checked');
    expect(pushes).toHaveLength(1);
    expect(pushes[0]!.message.body).toContain(': A.');
    // Checked work can't be handed in again, and homework with work can't be deleted.
    expect(
      (await t.call('student', 'POST', `/homework/${hw.id}/submit`, { text: 'again' })).status,
    ).toBe(409);
    expect((await t.call('teacher', 'DELETE', `/homework/${hw.id}`)).status).toBe(409);

    const marked = await t.ok<HomeworkDetail>('teacher', 'POST', '/homework', {
      batchIds: [a.batch.id],
      subjectId: a.physics.id,
      title: 'Quick quiz',
      dueDate: '2026-12-13',
      maxMarks: 10,
      notify: false,
    });
    expect(
      (
        await t.call('teacher', 'POST', `/homework/${marked.id}/check`, {
          entries: [{ studentId: kabir.id, marks: 12 }],
        })
      ).status,
    ).toBe(400);
    expect((await t.call('teacher', 'DELETE', `/homework/${marked.id}`)).status).toBe(204);
  });

  it('tracks syllabus covered from classes and by hand', async () => {
    await t.ok<TimetableSlot>('owner', 'POST', '/timetable/slots', {
      batchId: a.batch.id,
      subjectId: a.physics.id,
      teacherId: t.users.teacher.id,
      roomId: a.room1.id,
      weekday: 6,
      startTime: '09:00',
      endTime: '10:30',
      effectiveFrom: '2026-12-01',
    });
    const { items } = await t.ok<{ items: ClassSession[] }>(
      'owner',
      'GET',
      `/timetable/sessions?from=2026-12-12&to=2026-12-12&batchId=${a.batch.id}`,
    );
    await t.ok(
      'teacher',
      'POST',
      `/timetable/sessions/${items[0]!.id}/complete`,
      {
        topicId: chapter.topics[0]!.id,
      },
      200,
    );
    const res = await t.ok<{ kept: number[]; progress: SyllabusProgress }>(
      'teacher',
      'POST',
      '/syllabus/mark',
      { batchId: a.batch.id, topicIds: [chapter.topics[1]!.id], covered: true },
      200,
    );
    const physics = res.progress.subjects.find((s) => s.subjectName === 'Physics')!;
    expect(physics).toMatchObject({
      topicsCovered: 2,
      topicsTotal: 3,
      percent: 67,
      hoursTaken: 1.5,
      hoursPlanned: 6,
    });
    expect(physics.chapters[0]!.topics.map((x) => [x.name, x.manual, x.classes])).toEqual([
      ['Motion in a line', false, 1],
      ['Projectile motion', true, 0],
      ['Relative velocity', false, 0],
    ]);
    // A topic taught in class stays covered even if unticked by hand.
    const undo = await t.ok<{ kept: number[] }>(
      'teacher',
      'POST',
      '/syllabus/mark',
      {
        batchId: a.batch.id,
        topicIds: [chapter.topics[0]!.id, chapter.topics[1]!.id],
        covered: false,
      },
      200,
    );
    expect(undo.kept).toEqual([chapter.topics[0]!.id]);
    expect(
      (
        await t.call('teacher', 'POST', '/syllabus/mark', {
          batchId: a.batch.id,
          topicIds: [chapter.topics[2]!.id],
          covered: true,
          date: '2026-12-20',
        })
      ).status,
    ).toBe(400);

    const overview = await t.ok<{ items: SyllabusOverviewRow[] }>('owner', 'GET', '/syllabus');
    expect(overview.items).toEqual([
      expect.objectContaining({ batchName: 'JEE 2028 Morning', percent: expect.any(Number) }),
    ]);
    // Families see their own batch's progress only.
    const fam = await t.ok<SyllabusProgress>('parent', 'GET', `/batches/${a.batch.id}/syllabus`);
    expect(fam.batch.name).toBe('JEE 2028 Morning');
    const stranger = await t.newUser('Student Other', '+919855555555', 'student');
    expect((await t.call(stranger.token, 'GET', `/batches/${a.batch.id}/syllabus`)).status).toBe(
      403,
    );
    expect((await t.call('parent', 'GET', '/syllabus')).status).toBe(403);
  });

  it('sends notices to the right people and tracks who read them', async () => {
    const preview = await t.ok<{ recipients: number }>(
      'frontDesk',
      'POST',
      '/notices/preview',
      { title: 'x', body: 'y', audience: 'batches', batchIds: [a.batch.id], toStudents: false },
      200,
    );
    expect(preview.recipients).toBe(2); // two parents
    const circular = await upload('frontDesk', 'Holiday list.pdf', 'application/pdf', PDF);
    const before = t.providers.whatsapp.sent.length;
    const n = await t.ok<Notice>('frontDesk', 'POST', '/notices', {
      title: 'Holiday on Monday',
      body: 'The institute is closed on Monday for the festival.',
      audience: 'batches',
      batchIds: [a.batch.id],
      pinned: true,
      fileIds: [circular.body.id],
    });
    expect(n).toMatchObject({
      audienceLabel: 'JEE 2028 Morning · students and parents',
      recipients: 3, // Kabir, his mother and Aarav's mother; Aarav has no login of his own
      reads: 0,
      pinned: true,
      files: [expect.objectContaining({ name: 'Holiday list.pdf' })],
    });
    await t.runJobs();
    expect(t.providers.whatsapp.sent.length - before).toBeGreaterThan(0);
    const [listed] = (await t.ok<{ items: Notice[] }>('owner', 'GET', '/notices')).items;
    expect(listed!.delivery.sent).toBeGreaterThan(0);

    const mine = await t.ok<{ items: NoticeForMe[]; unread: number }>(
      'parent',
      'GET',
      '/me/notices',
    );
    expect(mine.unread).toBe(1);
    expect(mine.items[0]).toMatchObject({ title: 'Holiday on Monday', read: false });
    expect((await download('parent', circular.body.id)).statusCode).toBe(200);
    await t.ok('parent', 'POST', `/me/notices/${n.id}/read`, undefined, 204);
    expect((await t.ok<{ unread: number }>('parent', 'GET', '/me/notices')).unread).toBe(0);
    expect(
      (await t.ok<Notice>('owner', 'POST', `/notices/${n.id}/pin`, { pinned: false }, 200)).pinned,
    ).toBe(false);

    const staff = await t.ok<Notice>('owner', 'POST', '/notices', {
      title: 'Staff meeting',
      body: 'Friday at 6 PM.',
      audience: 'staff',
      channels: ['push'],
    });
    expect(staff.recipients).toBe(5); // super admin, owner, front desk and two teachers
    expect(
      (await t.ok<{ items: NoticeForMe[] }>('parent', 'GET', '/me/notices')).items,
    ).toHaveLength(1);
    expect(
      (await t.call('teacher', 'POST', '/notices', { title: 'x', body: 'y', audience: 'staff' }))
        .status,
    ).toBe(403);
    expect((await t.call('owner', 'DELETE', `/notices/${staff.id}`)).status).toBe(204);
  });

  it('shows each role its own dashboard', async () => {
    const owner = await t.ok<DashboardSummary>('owner', 'GET', '/dashboard');
    expect(owner.today).toBe('2026-12-12');
    expect(owner.people).toMatchObject({ activeStudents: 2, admissionsThisMonth: 2 });
    expect(owner.money).toBeDefined();
    expect(owner.money!.byMonth).toHaveLength(6);
    expect(owner.money!.byMonth.at(-1)!.month).toBe('2026-12');
    expect(owner.classes.today).toEqual([
      expect.objectContaining({ subjectName: 'Physics', status: 'completed' }),
    ]);
    const teacher = await t.ok<DashboardSummary>('teacher', 'GET', '/dashboard');
    expect(teacher.people).toBeUndefined();
    expect(teacher.money).toBeUndefined();
    expect(teacher.classes.today).toHaveLength(1);
    expect((await t.call('parent', 'GET', '/dashboard')).status).toBe(403);
  });

  it('exports Excel reports for the owner', async () => {
    const list = await t.ok<{ items: Array<{ key: string }> }>('owner', 'GET', '/reports');
    expect(list.items.map((r) => r.key)).toContain('homework');
    expect((await t.call('frontDesk', 'GET', '/reports')).status).toBe(403);

    const preview = await t.ok<{
      sheets: Array<{ name: string; rows: unknown[][]; total: number }>;
    }>('owner', 'GET', '/reports/homework?from=2026-12-01&to=2026-12-31');
    expect(preview.sheets[0]!.total).toBe(2);
    expect(preview.sheets[0]!.rows.map((r) => r[6])).toEqual(['Aarav Shah', 'Kabir Rao']);

    for (const key of ['students', 'collections', 'dues', 'attendance', 'results', 'enquiries']) {
      expect((await t.call('owner', 'GET', `/reports/${key}`)).status).toBe(200);
    }
    expect((await t.call('owner', 'GET', '/reports/salaries')).status).toBe(400);

    const res = await t.app.inject({
      method: 'GET',
      url: '/reports/students/download',
      headers: { authorization: `Bearer ${t.tokens.owner}` },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    expect(res.headers['content-disposition']).toContain('students-2026-12-12.xlsx');
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    const ws = wb.getWorksheet('Students')!;
    expect(ws.getRow(2).getCell(2).value).toBe('Name');
    const names = [ws.getRow(3).getCell(2).value, ws.getRow(4).getCell(2).value];
    expect(names.sort()).toEqual(['Aarav Shah', 'Kabir Rao']);
  });

  it('clears out uploads that were never used', async () => {
    const stray = await upload('parent', 'stray.pdf', 'application/pdf', PDF);
    const files = modulesFor(t.services).files;
    expect(await files.cleanOrphans()).toBe(0);
    t.clock.advance(25 * 60 * 60_000);
    // The stray file, and Kabir's photo, which his mother's later resubmission replaced.
    expect(await files.cleanOrphans()).toBe(2);
    expect((await download('parent', stray.body.id)).statusCode).toBe(404);
    expect((await download('parent', worksheet.id)).statusCode).toBe(200);
  });
});
