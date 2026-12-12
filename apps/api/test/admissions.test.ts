import type {
  Batch,
  ChildSummary,
  ClassSession,
  Enquiry,
  EnquiryDetail,
  FunnelReport,
  Page,
  NewLogin,
  Student,
  StudentListItem,
  TimetableSlot,
} from '@coaching/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { PHONES } from './helpers';
import { seedAcademics, type AcademicsSeed } from './fixtures';

const consents = { whatsapp: true, photo: false, dataProcessing: true };

// The test clock starts on Saturday 2026-12-12 (15:30 in India).
describeDb('admissions: enquiries, demos, students and guardians', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let monday: ClassSession;
  let small: Batch;

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    await t.ok<TimetableSlot>('owner', 'POST', '/timetable/slots', {
      batchId: a.batch.id,
      subjectId: a.physics.id,
      teacherId: t.users.teacher.id,
      roomId: a.room1.id,
      weekday: 1,
      startTime: '09:00',
      endTime: '10:30',
      effectiveFrom: '2026-12-01',
    });
    const { items } = await t.ok<{ items: ClassSession[] }>(
      'owner',
      'GET',
      `/timetable/sessions?from=2026-12-14&to=2026-12-14&batchId=${a.batch.id}`,
    );
    monday = items[0]!;
    small = await t.ok<Batch>('owner', 'POST', '/batches', {
      name: 'Foundation Evening',
      code: 'fnd-e',
      courseId: a.course.id,
      centreId: a.centre.id,
      academicYearId: a.year.id,
      startsOn: '2026-06-01',
      endsOn: '2027-03-31',
      capacity: 1,
      teachers: [],
    });
  });
  afterAll(async () => {
    await t?.close();
  });

  describe('enquiries', () => {
    let enquiry: EnquiryDetail;

    it('records a walk-in and assigns it to whoever took it', async () => {
      enquiry = await t.ok<EnquiryDetail>('frontDesk', 'POST', '/enquiries', {
        studentName: 'Aarav Shah',
        parentName: 'Nikhil Shah',
        phone: '9811111111',
        classLevel: '11',
        courseId: a.course.id,
        source: 'walk_in',
      });
      expect(enquiry).toMatchObject({
        status: 'new',
        phone: '+919811111111',
        assignedName: 'Desk Ravi',
        nextFollowUpOn: '2026-12-12',
        courseName: 'JEE Main two-year',
      });
      expect((await t.call('teacher', 'GET', '/enquiries')).status).toBe(403);
    });

    it('spots a repeat enquiry from the same number', async () => {
      const second = await t.ok<EnquiryDetail>('owner', 'POST', '/enquiries', {
        studentName: 'Aarav S',
        phone: '+919811111111',
        source: 'phone',
      });
      expect(second.duplicates).toEqual([
        expect.objectContaining({ kind: 'enquiry', id: enquiry.id, name: 'Aarav Shah' }),
      ]);
      const check = await t.ok<{ duplicates: unknown[] }>(
        'frontDesk',
        'GET',
        '/enquiries/check-phone?phone=9811111111',
      );
      expect(check.duplicates).toHaveLength(2);
      await t.ok('owner', 'POST', `/enquiries/${second.id}/lost`, { reason: 'Duplicate' }, 200);
    });

    it('logs a follow-up and moves the enquiry forward', async () => {
      enquiry = await t.ok<EnquiryDetail>(
        'frontDesk',
        'POST',
        `/enquiries/${enquiry.id}/follow-ups`,
        {
          channel: 'call',
          outcome: 'Wants a demo of physics',
          nextFollowUpOn: '2026-12-13',
        },
      );
      expect(enquiry.status).toBe('contacted');
      expect(enquiry.nextFollowUpOn).toBe('2026-12-13');
      expect(enquiry.followUps[0]).toMatchObject({
        outcome: 'Wants a demo of physics',
        byName: 'Desk Ravi',
      });
    });

    it('books a demo into a real class and tells the parent on WhatsApp', async () => {
      const before = t.providers.whatsapp.sent.length;
      enquiry = await t.ok<EnquiryDetail>('frontDesk', 'POST', `/enquiries/${enquiry.id}/demos`, {
        sessionId: monday.id,
      });
      expect(enquiry.status).toBe('demo_booked');
      expect(enquiry.nextFollowUpOn).toBe('2026-12-15');
      expect(enquiry.demos[0]).toMatchObject({
        sessionId: monday.id,
        date: '2026-12-14',
        status: 'booked',
      });
      await t.runJobs();
      const sent = t.providers.whatsapp.sent.slice(before);
      expect(sent).toHaveLength(1);
      expect(sent[0]).toMatchObject({ phone: '+919811111111', template: 'demo_booked' });
      // Booking the same class twice is refused.
      const again = await t.call('frontDesk', 'POST', `/enquiries/${enquiry.id}/demos`, {
        sessionId: monday.id,
      });
      expect(again.status).toBe(409);
    });

    it('shows the demo student on the class list and marks attendance', async () => {
      const list = await t.ok<{ demos: Array<{ id: number; name: string }> }>(
        'teacher',
        'GET',
        `/timetable/sessions/${monday.id}/students`,
      );
      expect(list.demos.map((d) => d.name)).toEqual(['Aarav Shah']);
      enquiry = await t.ok<EnquiryDetail>('frontDesk', 'PUT', `/demos/${list.demos[0]!.id}`, {
        status: 'attended',
        feedback: 'Asked good questions',
      });
      expect(enquiry.status).toBe('demo_done');
    });

    it('filters the list and counts what is due', async () => {
      const res = await t.ok<Page<Enquiry> & { counts: Record<string, number> }>(
        'frontDesk',
        'GET',
        '/enquiries?status=open&assignedTo=me',
      );
      expect(res.items.map((e) => e.studentName)).toEqual(['Aarav Shah']);
      expect(res.counts).toMatchObject({ open: 1, lost: 1 });
      const search = await t.ok<Page<Enquiry>>('owner', 'GET', '/enquiries?q=nikhil');
      expect(search.items).toHaveLength(1);
    });

    it('takes website enquiries without sign-in and ignores bots', async () => {
      await t.ok(null, 'POST', '/public/enquiries', {
        studentName: 'Web Kid',
        phone: '9822222222',
      });
      await t.ok(null, 'POST', '/public/enquiries', {
        studentName: 'Bot',
        phone: '9833333333',
        website: '',
      });
      const bot = await t.call(null, 'POST', '/public/enquiries', {
        studentName: 'Bot',
        phone: '9833333333',
        website: 'spam.example',
      });
      expect(bot.status).toBe(400);
      const { items } = await t.ok<Page<Enquiry>>('owner', 'GET', '/enquiries?source=website');
      expect(items.map((e) => e.studentName).sort()).toEqual(['Bot', 'Web Kid']);
      for (let i = 0; i < 3; i++) {
        await t.call(null, 'POST', '/public/enquiries', {
          studentName: 'Again',
          phone: '9844444444',
        });
      }
      const limited = await t.call(null, 'POST', '/public/enquiries', {
        studentName: 'Again',
        phone: '9844444444',
      });
      expect(limited.status).toBe(429);
    });

    it('sends each staff member a morning digest of follow-ups', async () => {
      await t.ok('frontDesk', 'POST', `/enquiries/${enquiry.id}/follow-ups`, {
        outcome: 'Liked the demo, will discuss fees tomorrow',
        status: 'negotiating',
        nextFollowUpOn: '2026-12-13',
      });
      // 09:01 IST on Sunday the 13th, when that follow-up is due.
      t.clock.current = new Date('2026-12-13T03:31:00Z');
      const before = t.providers.push.sent.length;
      await t.ok(
        'owner',
        'POST',
        '/me/push-tokens',
        { token: 'ExponentPushToken[owner]', platform: 'android' },
        204,
      );
      await t.ok(
        'frontDesk',
        'POST',
        '/me/push-tokens',
        { token: 'ExponentPushToken[desk]', platform: 'android' },
        204,
      );
      await t.runJobs();
      await t.runJobs();
      const digests = t.providers.push.sent
        .slice(before)
        .filter((p) => p.message.title === 'Follow-ups due');
      // Only Ravi has an open follow-up due; the owner's own enquiry was closed.
      expect(digests.map((d) => d.tokens[0])).toEqual(['ExponentPushToken[desk]']);
      // Only once a day.
      await t.runJobs();
      expect(
        t.providers.push.sent.slice(before).filter((p) => p.message.title === 'Follow-ups due'),
      ).toHaveLength(1);
    });

    it('admits from the enquiry and reports the funnel', async () => {
      const student = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: { name: 'Aarav Shah', classLevel: '11' },
        guardians: [{ name: 'Nikhil Shah', phone: '9811111111', relation: 'father' }],
        batchIds: [a.batch.id],
        joinedOn: '2026-12-13',
        enquiryId: enquiry.id,
        consents,
      });
      expect(student.enquiryId).toBe(enquiry.id);
      const after = await t.ok<EnquiryDetail>('owner', 'GET', `/enquiries/${enquiry.id}`);
      expect(after).toMatchObject({
        status: 'converted',
        studentId: student.id,
        nextFollowUpOn: null,
      });
      const again = await t.call('superAdmin', 'POST', '/admissions', {
        student: { name: 'Aarav Shah' },
        guardians: [{ name: 'Nikhil Shah', phone: '9811111111' }],
        joinedOn: '2026-12-13',
        enquiryId: enquiry.id,
        consents,
      });
      expect(again.status).toBe(409);

      const funnel = await t.ok<FunnelReport>(
        'owner',
        'GET',
        '/enquiries/funnel?from=2026-12-01&to=2026-12-31',
      );
      // Aarav twice, three from the website form (two let through before the limit) and one more.
      expect(funnel.total).toBe(6);
      expect(funnel.byStatus).toMatchObject({ converted: 1, lost: 1, new: 4 });
      expect(funnel.conversionRate).toBe(16.7);
      expect(funnel.demoShowRate).toBe(100);
      expect(funnel.bySource.find((s) => s.source === 'walk_in')).toMatchObject({
        total: 1,
        converted: 1,
      });
    });
  });

  describe('students', () => {
    let kabir: Student;

    it('admits a student, reusing existing accounts, with an admission number', async () => {
      kabir = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: { name: 'Kabir Rao', phone: PHONES.student, dob: '2010-05-04', gender: 'male' },
        guardians: [
          { name: 'Sunita Rao', phone: PHONES.parent, relation: 'mother' },
          { name: 'Vikram Rao', phone: '9855555555', relation: 'father', isPrimary: true },
        ],
        batchIds: [a.batch.id],
        joinedOn: '2026-12-12',
        consents: { ...consents, whatsapp: false },
      });
      expect(kabir.admissionNo).toBe('ADM-2026-0002');
      expect(kabir.userId).toBe(t.users.student.id);
      expect(kabir.consents).toMatchObject({ whatsapp: false, dataProcessing: true });
      expect(kabir.guardians.map((g) => [g.name, g.isPrimary])).toEqual(
        expect.arrayContaining([
          ['Parent Sunita', false],
          ['Vikram Rao', true],
        ]),
      );
      expect(kabir.guardians.find((g) => g.name === 'Parent Sunita')?.userId).toBe(
        t.users.parent.id,
      );
      expect(kabir.enrollments).toEqual([
        expect.objectContaining({ batchId: a.batch.id, status: 'active', startsOn: '2026-12-12' }),
      ]);
      // Only the new father gets a login; existing accounts keep their password.
      const { logins } = kabir as Student & { logins: NewLogin[] };
      expect(logins).toEqual([
        expect.objectContaining({ name: 'Vikram Rao', role: 'parent', phone: '+919855555555' }),
      ]);
      expect(logins[0]!.oneTimePassword).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
      const first = await t.app.inject({
        method: 'POST',
        url: '/auth/login',
        payload: { phone: '9855555555', password: logins[0]!.oneTimePassword },
      });
      expect(first.json().user).toMatchObject({ role: 'parent', mustChangePassword: true });
    });

    it('leaves admissions, and the logins they make, to the super admin', async () => {
      for (const as of ['owner', 'frontDesk'] as const) {
        expect((await t.call(as, 'POST', '/admissions', {})).status, as).toBe(403);
      }
    });

    it('sends the welcome by SMS when WhatsApp was not allowed', async () => {
      const before = t.providers.whatsapp.sent.length;
      const smsBefore = t.sms.texts.length;
      await t.runJobs();
      expect(
        t.providers.whatsapp.sent.slice(before).some((m) => m.text.includes('Kabir Rao')),
      ).toBe(false);
      const texts = t.sms.texts.slice(smsBefore).filter((m) => m.text.includes('Kabir Rao'));
      expect(texts.map((m) => m.phone).sort()).toEqual(
        [PHONES.student, PHONES.parent, '+919855555555'].sort(),
      );
    });

    it('needs data consent and different numbers for guardians', async () => {
      const noConsent = await t.call('superAdmin', 'POST', '/admissions', {
        student: { name: 'X' },
        guardians: [{ name: 'Y', phone: '9866666666' }],
        joinedOn: '2026-12-12',
        consents: { dataProcessing: false },
      });
      expect(noConsent.status).toBe(400);
      const sameNumber = await t.call('superAdmin', 'POST', '/admissions', {
        student: { name: 'X', phone: '9866666666' },
        guardians: [{ name: 'Y', phone: '9866666666' }],
        joinedOn: '2026-12-12',
        consents,
      });
      expect(sameNumber.status).toBe(400);
      const staffNumber = await t.call('superAdmin', 'POST', '/admissions', {
        student: { name: 'X' },
        guardians: [{ name: 'Y', phone: PHONES.teacher }],
        joinedOn: '2026-12-12',
        consents,
      });
      expect(staffNumber.status).toBe(409);
      expect((await t.call('teacher', 'POST', '/admissions', {})).status).toBe(403);
    });

    it('links a sibling to the same parent login', async () => {
      const sister = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: { name: 'Anaya Rao' },
        guardians: [{ name: 'Sunita Rao', phone: PHONES.parent, relation: 'mother' }],
        batchIds: [small.id],
        joinedOn: '2026-12-12',
        consents,
        sendWelcome: false,
      });
      expect(sister.userId).toBeNull();
      const { items } = await t.ok<{ items: ChildSummary[] }>('parent', 'GET', '/me/children');
      expect(items.map((c) => c.name).sort()).toEqual(['Anaya Rao', 'Kabir Rao']);
    });

    it('keeps batches within capacity unless told otherwise', async () => {
      const full = await t.call('superAdmin', 'POST', '/admissions', {
        student: { name: 'Late Comer' },
        guardians: [{ name: 'LC Parent', phone: '9877777777' }],
        batchIds: [small.id],
        joinedOn: '2026-12-12',
        consents,
      });
      expect(full.status).toBe(409);
      const over = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: { name: 'Late Comer' },
        guardians: [{ name: 'LC Parent', phone: '9877777777' }],
        batchIds: [small.id],
        joinedOn: '2026-12-12',
        consents,
        allowOverCapacity: true,
        sendWelcome: false,
      });
      expect(over.enrollments).toHaveLength(1);
      const b = await t.ok<Batch>('owner', 'GET', `/batches/${small.id}`);
      expect(b.studentCount).toBe(2);
    });

    it('lists and searches students by name, number and batch', async () => {
      const all = await t.ok<Page<StudentListItem>>('frontDesk', 'GET', '/students');
      expect(all.total).toBe(4);
      const byPhone = await t.ok<Page<StudentListItem>>('frontDesk', 'GET', '/students?q=98555');
      expect(byPhone.items.map((s) => s.name)).toEqual(['Kabir Rao']);
      expect(byPhone.items[0]!.primaryGuardian).toEqual({
        name: 'Vikram Rao',
        phone: '+919855555555',
      });
      const byBatch = await t.ok<Page<StudentListItem>>(
        'owner',
        'GET',
        `/students?batchId=${small.id}`,
      );
      expect(byBatch.items.map((s) => s.name).sort()).toEqual(['Anaya Rao', 'Late Comer']);
      const byAdm = await t.ok<Page<StudentListItem>>('owner', 'GET', '/students?q=ADM-2026-0001');
      expect(byAdm.items.map((s) => s.name)).toEqual(['Aarav Shah']);
    });

    it('lets families and teachers see only their own students', async () => {
      expect((await t.call('parent', 'GET', `/students/${kabir.id}`)).status).toBe(200);
      expect((await t.call('student', 'GET', `/students/${kabir.id}`)).status).toBe(200);
      expect((await t.call('teacher', 'GET', `/students/${kabir.id}`)).status).toBe(200);
      const other = await t.ok<Page<StudentListItem>>('owner', 'GET', '/students?q=Late');
      expect((await t.call('parent', 'GET', `/students/${other.items[0]!.id}`)).status).toBe(403);
      expect((await t.call('teacher', 'GET', `/students/${other.items[0]!.id}`)).status).toBe(403);
      expect((await t.call('student', 'GET', '/students')).status).toBe(403);
    });

    it('shows students and parents their classes and cancellations', async () => {
      const mine = await t.ok<{ items: ClassSession[] }>(
        'student',
        'GET',
        '/me/sessions?from=2026-12-14&to=2026-12-20',
      );
      expect(mine.items.map((s) => s.date)).toEqual(['2026-12-14']);
      const theirs = await t.ok<{ items: ClassSession[] }>(
        'parent',
        'GET',
        '/me/sessions?from=2026-12-14&to=2026-12-20',
      );
      expect(theirs.items).toHaveLength(1);
      await t.ok(
        'student',
        'POST',
        '/me/push-tokens',
        { token: 'ExponentPushToken[kabir]', platform: 'ios' },
        204,
      );
      const before = t.providers.push.sent.length;
      await t.ok(
        'owner',
        'POST',
        `/timetable/sessions/${monday.id}/cancel`,
        { reason: 'Unwell', notify: true },
        200,
      );
      await t.runJobs();
      const pushes = t.providers.push.sent
        .slice(before)
        .filter((p) => p.message.title === 'Class cancelled');
      expect(pushes.flatMap((p) => p.tokens)).toContain('ExponentPushToken[kabir]');
    });

    it('edits the profile and moves batches', async () => {
      kabir = await t.ok<Student>('frontDesk', 'PUT', `/students/${kabir.id}`, {
        name: 'Kabir V. Rao',
        phone: PHONES.student,
        status: 'active',
        city: 'Pune',
        pincode: '411001',
        consents: { whatsapp: true },
      });
      expect(kabir).toMatchObject({ name: 'Kabir V. Rao', city: 'Pune' });
      expect(kabir.consents.whatsapp).toBe(true);
      const enrol = kabir.enrollments[0]!;
      kabir = await t.ok<Student>('frontDesk', 'PUT', `/enrollments/${enrol.id}`, {
        status: 'dropped',
      });
      expect(kabir.enrollments[0]).toMatchObject({ status: 'dropped', endsOn: '2026-12-13' });
      kabir = await t.ok<Student>('owner', 'POST', `/students/${kabir.id}/enrollments`, {
        batchId: a.batch.id,
        startsOn: '2026-12-14',
      });
      expect(kabir.enrollments[0]).toMatchObject({
        status: 'active',
        endsOn: null,
        startsOn: '2026-12-14',
      });
    });

    it('adds and removes a guardian but keeps at least one', async () => {
      const anaya = (await t.ok<Page<StudentListItem>>('owner', 'GET', '/students?q=Anaya'))
        .items[0]!;
      let s = await t.ok<Student>('superAdmin', 'POST', `/students/${anaya.id}/guardians`, {
        name: 'Vikram Rao',
        phone: '9855555555',
        relation: 'father',
      });
      expect(s.guardians).toHaveLength(2);
      const mother = s.guardians.find((g) => g.relation === 'mother')!;
      expect(mother.isPrimary).toBe(true);
      s = await t.ok<Student>(
        'frontDesk',
        'DELETE',
        `/students/${anaya.id}/guardians/${mother.id}`,
        undefined,
        200,
      );
      expect(s.guardians).toEqual([
        expect.objectContaining({ name: 'Vikram Rao', isPrimary: true }),
      ]);
      const last = await t.call(
        'frontDesk',
        'DELETE',
        `/students/${anaya.id}/guardians/${s.guardians[0]!.id}`,
      );
      expect(last.status).toBe(409);
    });

    it('ends enrolments when a student leaves, and audits it', async () => {
      const late = (await t.ok<Page<StudentListItem>>('owner', 'GET', '/students?q=Late'))
        .items[0]!;
      const s = await t.ok<Student>('owner', 'PUT', `/students/${late.id}`, {
        name: 'Late Comer',
        status: 'left',
      });
      expect(s.leftOn).toBe('2026-12-13');
      expect(s.enrollments[0]).toMatchObject({ status: 'dropped' });
      const log = await t.ok<{ items: Array<{ action: string }> }>(
        'owner',
        'GET',
        '/audit-logs?entity=student',
      );
      expect(log.items.map((l) => l.action)).toEqual(
        expect.arrayContaining([
          'student.admit',
          'student.status',
          'student.enroll',
          'student.guardian.remove',
        ]),
      );
    });
  });
});
