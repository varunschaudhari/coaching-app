import type { Batch, ClassSession, Course, TimetableSlot } from '@coaching/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';

// The test clock starts on Saturday 2026-12-12 (15:30 in India).
describeDb('academics: courses, batches and the timetable', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
  });
  afterAll(async () => {
    await t?.close();
  });

  describe('setup', () => {
    it('lists courses with their subjects and batch count', async () => {
      const { items } = await t.ok<{ items: Course[] }>('owner', 'GET', '/courses');
      expect(items).toHaveLength(1);
      expect(items[0]).toMatchObject({ code: 'JEE2Y', batchCount: 1 });
      expect(items[0]!.subjects.map((s) => s.name)).toEqual(['Chemistry', 'Physics']);
    });

    it('rejects duplicate codes and keeps only one current year', async () => {
      const dup = await t.call('owner', 'POST', '/subjects', { name: 'Phy 2', code: 'PHY' });
      expect(dup.status).toBe(409);
      await t.ok('owner', 'POST', '/academic-years', {
        name: '2027-28',
        startsOn: '2027-04-01',
        endsOn: '2028-03-31',
        isCurrent: true,
      });
      const { items } = await t.ok<{ items: Array<{ name: string; isCurrent: boolean }> }>(
        'owner',
        'GET',
        '/academic-years',
      );
      expect(items.filter((y) => y.isCurrent).map((y) => y.name)).toEqual(['2027-28']);
    });

    it('keeps chapters and topics in order', async () => {
      const ch = await t.ok<{ id: number; topics: Array<{ name: string }> }>(
        'owner',
        'POST',
        '/chapters',
        {
          subjectId: a.physics.id,
          name: 'Kinematics',
          level: '11',
          plannedHours: 12,
          topics: ['Motion in a straight line', 'Projectile motion'],
        },
      );
      expect(ch.topics.map((x) => x.name)).toEqual([
        'Motion in a straight line',
        'Projectile motion',
      ]);
      const { items } = await t.ok<{ items: Array<{ chapterCount: number; code: string }> }>(
        'teacher',
        'GET',
        '/subjects',
      );
      expect(items.find((s) => s.code === 'PHY')?.chapterCount).toBe(1);
    });

    it('validates batch references and teachers', async () => {
      const bad = await t.call('owner', 'POST', '/batches', {
        name: 'X',
        code: 'x',
        courseId: a.course.id,
        centreId: a.centre.id,
        academicYearId: a.year.id,
        startsOn: '2026-06-01',
        endsOn: '2027-03-31',
        teachers: [{ subjectId: a.physics.id, teacherId: t.users.student.id }],
      });
      expect(bad.status).toBe(400);
      const backwards = await t.call('owner', 'POST', '/batches', {
        name: 'X',
        code: 'x',
        courseId: a.course.id,
        centreId: a.centre.id,
        academicYearId: a.year.id,
        startsOn: '2027-06-01',
        endsOn: '2027-03-31',
      });
      expect(backwards.status).toBe(400);
    });

    it('stops teachers and students from changing setup', async () => {
      expect(
        (await t.call('teacher', 'POST', '/subjects', { name: 'Bio', code: 'bio' })).status,
      ).toBe(403);
      expect((await t.call('student', 'GET', '/courses')).status).toBe(200);
      expect((await t.call('student', 'POST', '/courses', { name: 'Y', code: 'y' })).status).toBe(
        403,
      );
    });
  });

  describe('weekly timetable', () => {
    let slot: TimetableSlot;
    let teacher2: number;
    let batch2: Batch;

    beforeAll(async () => {
      teacher2 = (await t.newUser('Teacher Imran', '+919800000101', 'teacher')).user.id;
      batch2 = await t.ok<Batch>('owner', 'POST', '/batches', {
        name: 'JEE 2028 Evening',
        code: 'jee28-e',
        courseId: a.course.id,
        centreId: a.centre.id,
        academicYearId: a.year.id,
        startsOn: '2026-06-01',
        endsOn: '2027-03-31',
        teachers: [{ subjectId: a.chemistry.id, teacherId: teacher2 }],
      });
    });

    it('adds a Monday physics class', async () => {
      slot = await t.ok<TimetableSlot>('owner', 'POST', '/timetable/slots', {
        batchId: a.batch.id,
        subjectId: a.physics.id,
        teacherId: t.users.teacher.id,
        roomId: a.room1.id,
        weekday: 1,
        startTime: '09:00',
        endTime: '10:30',
        effectiveFrom: '2026-12-01',
      });
      expect(slot).toMatchObject({
        batchName: 'JEE 2028 Morning',
        teacherName: 'Teacher Meera',
        roomName: 'Room 1',
      });
    });

    it('refuses teacher, room and batch clashes with clear messages', async () => {
      const base = {
        batchId: batch2.id,
        subjectId: a.chemistry.id,
        teacherId: teacher2,
        roomId: a.room2.id,
        weekday: 1,
        startTime: '10:00',
        endTime: '11:00',
        effectiveFrom: '2026-12-01',
      };
      // Same room.
      const room = await t.call<{ error: { code: string; details: Array<{ kind: string }> } }>(
        'owner',
        'POST',
        '/timetable/slots',
        { ...base, roomId: a.room1.id },
      );
      expect(room.status).toBe(409);
      expect(room.body.error.code).toBe('timetable_clash');
      expect(room.body.error.details.map((d) => d.kind)).toEqual(['room']);
      // Same teacher.
      const teacher = await t.ok<{ clashes: Array<{ kind: string; description: string }> }>(
        'owner',
        'POST',
        '/timetable/slots/check',
        { ...base, teacherId: t.users.teacher.id },
        200,
      );
      expect(teacher.clashes[0]).toMatchObject({ kind: 'teacher' });
      expect(teacher.clashes[0]!.description).toContain('Teacher Meera');
      // Same batch.
      const batch = await t.call('owner', 'POST', '/timetable/slots', {
        ...base,
        batchId: a.batch.id,
        teacherId: teacher2,
      });
      expect(batch.status).toBe(409);
      // Back to back is fine, and so is a slot that ended before.
      await t.ok('owner', 'POST', '/timetable/slots', {
        ...base,
        startTime: '10:30',
        endTime: '11:30',
        roomId: a.room1.id,
      });
      const ended = await t.ok<{ clashes: unknown[] }>(
        'owner',
        'POST',
        '/timetable/slots/check',
        { ...base, roomId: a.room1.id, effectiveFrom: '2026-01-01', effectiveTo: '2026-11-30' },
        200,
      );
      expect(ended.clashes).toEqual([]);
    });

    it('refuses a room from another centre', async () => {
      const other = await t.ok<{ id: number }>('owner', 'POST', '/centres', {
        name: 'Kothrud',
        code: 'kot',
      });
      const room = await t.ok<{ id: number }>('owner', 'POST', '/rooms', {
        centreId: other.id,
        name: 'K1',
      });
      const res = await t.call('owner', 'POST', '/timetable/slots', {
        batchId: a.batch.id,
        subjectId: a.physics.id,
        teacherId: t.users.teacher.id,
        roomId: room.id,
        weekday: 3,
        startTime: '09:00',
        endTime: '10:00',
        effectiveFrom: '2026-12-01',
      });
      expect(res.status).toBe(400);
    });

    it('turns slots into dated classes, once', async () => {
      const q = `/timetable/sessions?from=2026-12-14&to=2026-12-27&batchId=${a.batch.id}`;
      const first = await t.ok<{ items: ClassSession[] }>('owner', 'GET', q);
      expect(first.items.map((s) => s.date)).toEqual(['2026-12-14', '2026-12-21']);
      expect(first.items[0]).toMatchObject({
        startTime: '09:00',
        subjectName: 'Physics',
        status: 'scheduled',
      });
      await t.ok('owner', 'GET', q);
      expect(await t.count('class_sessions')).toBe(4); // two batches × two Mondays
      // The cron fills the next four weeks.
      await t.runJobs();
      expect(await t.count('class_sessions')).toBe(8);
    });

    it('shows a teacher only their own classes', async () => {
      const { items } = await t.ok<{ items: ClassSession[] }>(
        'teacher',
        'GET',
        '/timetable/sessions?from=2026-12-14&to=2026-12-20',
      );
      expect(items.every((s) => s.teacherName === 'Teacher Meera')).toBe(true);
      expect(items).toHaveLength(1);
      const mine = await t.ok<{ items: ClassSession[] }>(
        'teacher',
        'GET',
        '/me/sessions?from=2026-12-14&to=2026-12-20',
      );
      expect(mine.items).toHaveLength(1);
      expect(
        (await t.call('student', 'GET', '/timetable/sessions?from=2026-12-14&to=2026-12-20'))
          .status,
      ).toBe(403);
      expect(
        (await t.call('owner', 'GET', '/timetable/sessions?from=2026-01-01&to=2026-12-31')).status,
      ).toBe(400);
    });

    it('shows the super admin and owner every class in the teacher app', async () => {
      const week = '/me/sessions?from=2026-12-14&to=2026-12-20';
      const all = await t.ok<{ items: ClassSession[] }>(
        'owner',
        'GET',
        '/timetable/sessions?from=2026-12-14&to=2026-12-20',
      );
      expect(all.items.length).toBeGreaterThan(1);
      for (const who of ['superAdmin', 'owner'] as const) {
        const mine = await t.ok<{ items: ClassSession[] }>(who, 'GET', week);
        expect(mine.items.map((s) => s.id).sort()).toEqual(all.items.map((s) => s.id).sort());
      }
      const one = await t.ok<{ items: ClassSession[] }>(
        'superAdmin',
        'GET',
        `${week}&batchId=${a.batch.id}`,
      );
      expect(one.items.length).toBeGreaterThan(0);
      expect(one.items.every((s) => s.batchId === a.batch.id)).toBe(true);
      // The front desk is not a teacher-app user and still sees no classes of its own here.
      const desk = await t.ok<{ items: ClassSession[] }>('frontDesk', 'GET', week);
      expect(desk.items).toHaveLength(0);
    });

    it('moves future classes when a slot changes but keeps past ones', async () => {
      await t.ok(
        'owner',
        'GET',
        `/timetable/sessions?from=2026-12-07&to=2026-12-07&batchId=${a.batch.id}`,
      );
      await t.ok('owner', 'PUT', `/timetable/slots/${slot.id}`, {
        batchId: a.batch.id,
        subjectId: a.physics.id,
        teacherId: t.users.teacher.id,
        roomId: a.room2.id,
        weekday: 1,
        startTime: '08:00',
        endTime: '09:00',
        effectiveFrom: '2026-12-01',
      });
      const { items } = await t.ok<{ items: ClassSession[] }>(
        'owner',
        'GET',
        `/timetable/sessions?from=2026-12-07&to=2026-12-21&batchId=${a.batch.id}`,
      );
      expect(items.map((s) => `${s.date} ${s.startTime} ${s.roomName}`)).toEqual([
        '2026-12-07 09:00 Room 1',
        '2026-12-14 08:00 Room 2',
        '2026-12-21 08:00 Room 2',
      ]);
    });

    it('cancels, reschedules and completes classes', async () => {
      const { items } = await t.ok<{ items: ClassSession[] }>(
        'owner',
        'GET',
        `/timetable/sessions?from=2026-12-14&to=2026-12-21&batchId=${a.batch.id}`,
      );
      const [first, second] = items as [ClassSession, ClassSession];
      const cancelled = await t.ok<ClassSession & { notified: number }>(
        'owner',
        'POST',
        `/timetable/sessions/${first.id}/cancel`,
        { reason: 'Teacher unwell' },
        200,
      );
      expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason: 'Teacher unwell' });
      expect(
        (
          await t.call('owner', 'POST', `/timetable/sessions/${first.id}/cancel`, {
            reason: 'again',
          })
        ).status,
      ).toBe(409);

      // Moving into the evening batch's slot for the same teacher is fine; into its room at the same time is not.
      const clash = await t.call<{ error: { code: string } }>(
        'owner',
        'POST',
        `/timetable/sessions/${second.id}/reschedule`,
        {
          date: '2026-12-21',
          startTime: '10:30',
          endTime: '11:00',
          roomId: a.room1.id,
        },
      );
      expect(clash.status).toBe(409);
      const moved = await t.ok<ClassSession>(
        'owner',
        'POST',
        `/timetable/sessions/${second.id}/reschedule`,
        {
          date: '2026-12-22',
          startTime: '16:00',
          endTime: '17:00',
        },
        200,
      );
      expect(moved).toMatchObject({ date: '2026-12-22', startTime: '16:00' });
      // The cron does not bring the Monday copy back.
      await t.runJobs();
      const after = await t.ok<{ items: ClassSession[] }>(
        'owner',
        'GET',
        `/timetable/sessions?from=2026-12-21&to=2026-12-22&batchId=${a.batch.id}`,
      );
      expect(after.items.map((s) => s.date)).toEqual(['2026-12-22']);

      // Completing: not before it happens, and only by its teacher.
      expect(
        (await t.call('teacher', 'POST', `/timetable/sessions/${second.id}/complete`, {})).status,
      ).toBe(400);
      const past = await t.ok<{ items: ClassSession[] }>(
        'owner',
        'GET',
        `/timetable/sessions?from=2026-12-07&to=2026-12-07&batchId=${a.batch.id}`,
      );
      const pastId = past.items[0]!.id;
      const other = await t.newUser('Teacher Other', '+919800000102', 'teacher');
      expect(
        (await t.call(other.token, 'POST', `/timetable/sessions/${pastId}/complete`, {})).status,
      ).toBe(403);
      const chapters = await t.ok<{ items: Array<{ topics: Array<{ id: number }> }> }>(
        'teacher',
        'GET',
        `/subjects/${a.physics.id}/chapters`,
      );
      const topicId = chapters.items[0]!.topics[0]!.id;
      const done = await t.ok<ClassSession>(
        'teacher',
        'POST',
        `/timetable/sessions/${pastId}/complete`,
        { topicId, notes: 'Covered basics' },
        200,
      );
      expect(done).toMatchObject({ status: 'completed', topicName: 'Motion in a straight line' });
    });

    it('adds an extra class only where it does not clash', async () => {
      const body = {
        batchId: a.batch.id,
        subjectId: a.physics.id,
        teacherId: t.users.teacher.id,
        roomId: a.room1.id,
        date: '2026-12-26',
        startTime: '11:00',
        endTime: '12:00',
      };
      const extra = await t.ok<ClassSession>('owner', 'POST', '/timetable/sessions', body);
      expect(extra.slotId).toBeNull();
      expect(
        (
          await t.call('owner', 'POST', '/timetable/sessions', {
            ...body,
            startTime: '11:30',
            endTime: '12:30',
          })
        ).status,
      ).toBe(409);
    });

    it('ends a slot that has history instead of deleting it', async () => {
      await t.ok('owner', 'DELETE', `/timetable/slots/${slot.id}`, undefined, 204);
      const { items } = await t.ok<{ items: TimetableSlot[] }>(
        'owner',
        'GET',
        `/timetable/slots?batchId=${a.batch.id}`,
      );
      expect(items.find((s) => s.id === slot.id)?.effectiveTo).toBe('2026-12-12');
      const future = await t.ok<{ items: ClassSession[] }>(
        'owner',
        'GET',
        `/timetable/sessions?from=2026-12-28&to=2027-01-10&batchId=${a.batch.id}`,
      );
      expect(future.items).toEqual([]);
    });

    it('records changes in the audit log', async () => {
      const { items } = await t.ok<{ items: Array<{ action: string }> }>(
        'owner',
        'GET',
        '/audit-logs?entity=class_session',
      );
      expect(items.map((i) => i.action)).toEqual(
        expect.arrayContaining(['session.cancel', 'session.reschedule', 'session.create']),
      );
    });
  });

  it('serves the lookups for the forms', async () => {
    const res = await t.ok<{ teachers: unknown[]; batches: unknown[]; rooms: unknown[] }>(
      'frontDesk',
      'GET',
      '/academics/lookups',
    );
    expect(res.teachers.length).toBeGreaterThanOrEqual(2);
    expect(res.batches).toHaveLength(2);
    expect(res.rooms.length).toBeGreaterThanOrEqual(2);
  });
});
