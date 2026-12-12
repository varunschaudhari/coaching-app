import type {
  PtmEvent,
  PtmEventDetail,
  PtmFamilyEvent,
  PtmSlot,
  PtmTeacherDay,
  Student,
} from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';
import { PHONES } from './helpers';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
/** A time in India on a December 2026 day. */
const at = (day: number, hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(2026, 11, day, h! - 5, m! - 30));
};

describeDb('Parent-teacher meetings', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kabir: Student;
  let aarav: Student;
  let aaravParent: string;
  let maths: { user: { id: number }; token: string };
  let event: PtmEventDetail;

  const body = (over: Record<string, unknown> = {}) => ({
    title: 'December parent meeting',
    date: '2026-12-14',
    startTime: '16:00',
    endTime: '17:00',
    slotMinutes: 15,
    mode: 'in_person',
    location: 'Room 2',
    batchIds: [a.batch.id],
    teacherIds: [t.users.teacher.id, maths.user.id],
    ...over,
  });
  const family = (who: string) => t.ok<PtmFamilyEvent[]>(who, 'GET', '/me/ptm');
  const slotOf = (teacherId: number, start: string) =>
    event.slots.find((s) => s.teacherId === teacherId && s.startTime === start)!;
  const book = (who: string, slot: PtmSlot, studentId: number, status = 201) =>
    t.ok<PtmSlot>(
      who,
      'POST',
      '/me/ptm/bookings',
      { slotId: slot.id, studentId, note: 'Physics marks' },
      status,
    );

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    maths = await t.newUser('Meera Iyer', '+919866666666', 'teacher');
    const admit = (name: string, phone: string, guardianPhone: string) =>
      t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: { name, phone },
        guardians: [{ name: `${name} parent`, phone: guardianPhone, relation: 'mother' }],
        batchIds: [a.batch.id],
        joinedOn: '2026-12-01',
        consents,
      });
    kabir = await admit('Kabir Rao', PHONES.student, PHONES.parent);
    aaravParent = (await t.newUser('Aarav parent', '+919822222222', 'parent')).token;
    aarav = await admit('Aarav Shah', '+919811111111', '+919822222222');
    await t.runJobs();
  });
  afterAll(async () => {
    await t?.close();
  });

  it('lets the office set up a meeting day, split into slots per teacher', async () => {
    await t.ok('frontDesk', 'POST', '/ptm/events', body({ endTime: '15:00' }), 400);
    await t.ok('frontDesk', 'POST', '/ptm/events', body({ date: '2026-12-01' }), 400);
    await t.ok('frontDesk', 'POST', '/ptm/events', body({ teacherIds: [t.users.owner.id] }), 400);
    await t.ok('teacher', 'POST', '/ptm/events', body(), 403);

    event = await t.ok<PtmEventDetail>('frontDesk', 'POST', '/ptm/events', body());
    expect(event).toMatchObject({ status: 'draft', slotCount: 8, bookedCount: 0 });
    expect(
      event.slots.filter((s) => s.teacherId === maths.user.id).map((s) => s.startTime),
    ).toEqual(['16:00', '16:15', '16:30', '16:45']);
    // A draft is hidden from families.
    expect(await family('parent')).toEqual([]);

    // Changing the times keeps the slots in step.
    event = await t.ok<PtmEventDetail>(
      'frontDesk',
      'PUT',
      `/ptm/events/${event.id}`,
      body({ endTime: '17:30' }),
      200,
    );
    expect(event.slotCount).toBe(12);

    const list = await t.ok<PtmEvent[]>('frontDesk', 'GET', '/ptm/events');
    expect(list.map((e) => e.id)).toContain(event.id);
  });

  it('tells every family in the batch once booking opens', async () => {
    const before = t.providers.whatsapp.sent.length;
    const res = await t.ok<{ notified: number }>(
      'frontDesk',
      'POST',
      `/ptm/events/${event.id}/publish`,
      {},
      200,
    );
    expect(res.notified).toBe(4); // two students and two parents
    await t.ok('frontDesk', 'POST', `/ptm/events/${event.id}/publish`, {}, 409);
    await t.runJobs();
    const phones = t.providers.whatsapp.sent.slice(before).map((m) => m.phone);
    expect(phones).toEqual(expect.arrayContaining([PHONES.parent, '+919822222222']));

    const [mine] = await family('parent');
    expect(mine!.students).toEqual([{ id: kabir.id, name: 'Kabir Rao' }]);
    const physicsTeacher = mine!.teachers.find((x) => x.id === t.users.teacher.id)!;
    expect(physicsTeacher.subjects).toEqual(['Physics']);
    expect(physicsTeacher.slots).toHaveLength(6);
    expect(physicsTeacher.slots.every((s) => s.free)).toBe(true);
  });

  it('books one time per teacher for each child, with no clashes', async () => {
    const p1600 = slotOf(t.users.teacher.id, '16:00');
    const m1600 = slotOf(maths.user.id, '16:00');
    const p1615 = slotOf(t.users.teacher.id, '16:15');

    await book('student', p1600, kabir.id, 403);
    await book('parent', p1600, aarav.id, 403);
    const slot = await book('parent', p1600, kabir.id);
    expect(slot).toMatchObject({
      status: 'booked',
      studentName: 'Kabir Rao',
      note: 'Physics marks',
      batchName: a.batch.name,
    });
    await book(aaravParent, p1600, aarav.id, 409); // already taken
    await book('parent', p1615, kabir.id, 409); // second time with the same teacher
    await book('parent', m1600, kabir.id, 409); // clashes with the physics meeting
    await book(aaravParent, m1600, aarav.id);

    const [mine] = await family('parent');
    expect(mine!.bookings.map((b) => b.id)).toEqual([p1600.id]);
    const free = mine!.teachers.find((x) => x.id === t.users.teacher.id)!.slots;
    expect(free.find((s) => s.id === p1600.id)!.free).toBe(false);

    const schedule = await t.ok<PtmTeacherDay[]>('teacher', 'GET', '/me/ptm/schedule');
    expect(schedule[0]!.slots.find((s) => s.id === p1600.id)).toMatchObject({
      studentName: 'Kabir Rao',
      note: 'Physics marks',
    });
    await t.ok('parent', 'GET', '/me/ptm/schedule', undefined, 403);
    await t.ok('teacher', 'GET', `/ptm/events/${event.id}`, undefined, 200);
    await t.ok('parent', 'GET', `/ptm/events/${event.id}`, undefined, 403);
  });

  it('lets a teacher block a free time and a parent give a time back', async () => {
    const p1700 = slotOf(t.users.teacher.id, '17:00');
    await t.ok(maths.token, 'PUT', `/ptm/slots/${p1700.id}/block`, { blocked: true }, 403);
    const blocked = await t.ok<PtmSlot>(
      'teacher',
      'PUT',
      `/ptm/slots/${p1700.id}/block`,
      { blocked: true },
      200,
    );
    expect(blocked.status).toBe('blocked');
    const [mine] = await family('parent');
    expect(
      mine!.teachers.find((x) => x.id === t.users.teacher.id)!.slots.map((s) => s.id),
    ).not.toContain(p1700.id);
    await book('parent', p1700, kabir.id, 409);

    const p1600 = slotOf(t.users.teacher.id, '16:00');
    await t.ok('teacher', 'PUT', `/ptm/slots/${p1600.id}/block`, { blocked: true }, 409);
    await t.ok(aaravParent, 'POST', `/ptm/slots/${p1600.id}/release`, {}, 403);
    const freed = await t.ok<PtmSlot>('parent', 'POST', `/ptm/slots/${p1600.id}/release`, {}, 200);
    expect(freed).toMatchObject({ status: 'open', studentId: null });
    await book(aaravParent, p1600, aarav.id, 409); // Aarav already has 16:00 with maths
    const p1615 = slotOf(t.users.teacher.id, '16:15');
    await book(aaravParent, p1615, aarav.id);
    await book('parent', p1600, kabir.id);
  });

  it("won't move the day once parents have booked", async () => {
    await t.ok('frontDesk', 'PUT', `/ptm/events/${event.id}`, body({ date: '2026-12-15' }), 409);
    const renamed = await t.ok<PtmEventDetail>(
      'frontDesk',
      'PUT',
      `/ptm/events/${event.id}`,
      body({ endTime: '17:30', title: 'Term 1 parent meeting', location: 'Hall' }),
      200,
    );
    expect(renamed).toMatchObject({ title: 'Term 1 parent meeting', bookedCount: 3 });
  });

  it('reminds each family the evening before, once', async () => {
    t.clock.current = at(13, '17:00');
    let before = t.providers.whatsapp.sent.length;
    await t.runJobs();
    expect(
      t.providers.whatsapp.sent.slice(before).filter((m) => m.text.includes('Reminder')),
    ).toHaveLength(0);

    t.clock.current = at(13, '18:05');
    before = t.providers.whatsapp.sent.length;
    await t.runJobs();
    await t.runJobs();
    const reminders = t.providers.whatsapp.sent
      .slice(before)
      .filter((m) => m.text.includes('Reminder'));
    expect(reminders.map((m) => m.phone).sort()).toEqual(
      [PHONES.parent, '+919822222222', '+919822222222'].sort(),
    );
    expect(reminders.find((m) => m.phone === PHONES.parent)!.text).toContain(
      'about Kabir Rao is on 14 Dec 2026 at 4:00 pm, Hall.',
    );
  });

  it('lets the teacher note how each meeting went, once it starts', async () => {
    const p1600 = slotOf(t.users.teacher.id, '16:00');
    const note = { attended: true, outcome: 'Revise numericals; check again in January.' };
    await t.ok('teacher', 'PUT', `/ptm/slots/${p1600.id}/outcome`, note, 409);
    t.clock.current = at(14, '16:20');
    await t.ok(maths.token, 'PUT', `/ptm/slots/${p1600.id}/outcome`, note, 403);
    const saved = await t.ok<PtmSlot>(
      'teacher',
      'PUT',
      `/ptm/slots/${p1600.id}/outcome`,
      note,
      200,
    );
    expect(saved).toMatchObject(note);
    const [mine] = await family('parent');
    expect(mine!.bookings[0]).toMatchObject({ attended: true, outcome: null });
    // Past times can't be booked or given back by parents.
    await book(aaravParent, slotOf(t.users.teacher.id, '16:00'), aarav.id, 409);
    await t.ok('parent', 'POST', `/ptm/slots/${p1600.id}/release`, {}, 409);
  });

  it('tells booked families and teachers when a meeting is cancelled', async () => {
    t.clock.current = at(13, '10:00');
    const other = await t.ok<PtmEventDetail>(
      'frontDesk',
      'POST',
      '/ptm/events',
      body({ date: '2026-12-20', teacherIds: [maths.user.id] }),
    );
    await t.ok('frontDesk', 'POST', `/ptm/events/${other.id}/publish`, {}, 200);
    await t.ok(
      'parent',
      'POST',
      '/me/ptm/bookings',
      { slotId: other.slots[0]!.id, studentId: kabir.id },
      201,
    );
    await t.runJobs();
    const before = t.providers.whatsapp.sent.length;
    const cancelled = await t.ok<PtmEvent>(
      'frontDesk',
      'POST',
      `/ptm/events/${other.id}/cancel`,
      { reason: 'The centre is closed for a local holiday' },
      200,
    );
    expect(cancelled.status).toBe('cancelled');
    await t.runJobs();
    const sent = t.providers.whatsapp.sent.slice(before);
    expect(sent.map((m) => m.phone).sort()).toEqual([PHONES.parent, '+919866666666'].sort());
    expect(sent[0]!.text).toContain('closed for a local holiday.');
    expect((await family('parent')).map((e) => e.id)).not.toContain(other.id);
  });
});
