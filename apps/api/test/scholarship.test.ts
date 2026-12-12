import { createHmac } from 'node:crypto';
import type {
  AddedCandidate,
  Candidate,
  CandidateAttempt,
  CandidateSession,
  Enquiry,
  FeePlan,
  PublicCandidate,
  PublicScholarship,
  Question,
  ScholarshipAward,
  ScholarshipDetail,
  ScholarshipPaymentOrder,
  Student,
  StudentFee,
} from '@coaching/types';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { PaymentGateway } from '../src/modules/fees/gateway';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { seedAcademics, type AcademicsSeed } from './fixtures';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
const SLUG = 'talent-hunt-2027';
const pub = (path = '') => `/public/scholarships/${SLUG}${path}`;

describeDb('scholarship entrance test', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let bank: Question[];
  let test: ScholarshipDetail;

  /** Calls the public page's API with a candidate session. */
  async function as<T>(
    token: string | null,
    method: 'GET' | 'POST' | 'PUT',
    url: string,
    payload?: unknown,
  ): Promise<{ status: number; body: T; raw: string }> {
    const res = await t.app.inject({
      method,
      url,
      payload: payload as never,
      headers: token ? { 'x-candidate-token': token } : {},
    });
    return {
      status: res.statusCode,
      body: res.body ? JSON.parse(res.body) : undefined,
      raw: res.body,
    };
  }

  /** The latest access code given out for each number (any of a family's codes works). */
  const codes: Record<string, string> = {};

  async function signIn(phone: string, slug = SLUG) {
    const res = await as<CandidateSession>(null, 'POST', `/public/scholarships/${slug}/session`, {
      phone,
      code: codes[phone],
    });
    if (res.status !== 200) throw new Error(`session → ${res.status} ${res.raw}`);
    return res.body;
  }

  /** The office adds a candidate; the family gets the access code from the office. */
  async function add(
    phone: string,
    studentName: string,
    extra: object = {},
    scholarshipId = test.id,
  ) {
    const res = await t.call<AddedCandidate>(
      'frontDesk',
      'POST',
      `/scholarships/${scholarshipId}/candidates`,
      {
        studentName,
        parentName: `Parent of ${studentName}`,
        phone,
        classLevel: 'Class 10',
        ...extra,
      },
    );
    if (res.status === 201) codes[phone] = res.body.accessCode;
    return res;
  }

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    bank = [];
    for (let i = 0; i < 4; i++) {
      bank.push(
        await t.ok<Question>('teacher', 'POST', '/questions', {
          subjectId: a.physics.id,
          type: 'single',
          difficulty: 'medium',
          text: `Scholarship question ${i + 1}`,
          options: [
            { key: 'A', text: 'Right' },
            { key: 'B', text: 'Wrong' },
          ],
          correct: ['A'],
          marks: 4,
          negative: 1,
        }),
      );
    }
  });
  afterAll(async () => {
    await t?.close();
  });

  const body = () => ({
    name: 'Talent Hunt 2027',
    slug: SLUG,
    description: 'Win up to 50% off.',
    mode: 'online',
    classLevels: ['Class 10'],
    courseIds: [a.course.id],
    testDate: '2026-12-20',
    startTime: '10:00',
    endTime: '12:00',
    durationMinutes: 30,
    registrationCloses: '2026-12-18',
    feePaise: 20_000,
    questions: bank.map((q) => ({ questionId: q.id })),
    slabs: [
      { basis: 'rank', threshold: 1, percentOff: 50 },
      { basis: 'top_percent', threshold: 50, percentOff: 25 },
      { basis: 'score_percent', threshold: 40, percentOff: 10 },
    ],
    discountValidUntil: '2027-03-31',
  });

  it('is set up by the owner and stays private until opened', async () => {
    expect((await t.call('frontDesk', 'POST', '/scholarships', body())).status).toBe(403);
    const bad = await t.call('owner', 'POST', '/scholarships', { ...body(), questions: [] });
    expect(bad.status).toBe(400);
    test = await t.ok<ScholarshipDetail>('owner', 'POST', '/scholarships', body());
    expect(test).toMatchObject({
      status: 'draft',
      maxMarks: 16,
      questionCount: 4,
      feeTotal: 23_600,
      courseNames: ['JEE Main two-year'],
    });
    expect(test.slabs.map((s) => s.label)).toEqual(['Rank 1', 'Top 50%', 'Score 40% or more']);
    const dupe = await t.call('owner', 'POST', '/scholarships', body());
    expect(dupe.status).toBe(409);

    expect((await as(null, 'GET', pub())).status).toBe(404);
    await t.ok('owner', 'POST', `/scholarships/${test.id}/status`, { status: 'open' }, 200);
    const info = await as<PublicScholarship>(null, 'GET', pub());
    expect(info.status).toBe(200);
    expect(info.body).toMatchObject({
      registrationOpen: true,
      feeTotal: 23_600,
      questionCount: 4,
      slabs: [
        { label: 'Rank 1', percentOff: 50 },
        { label: 'Top 50%', percentOff: 25 },
        { label: 'Score 40% or more', percentOff: 10 },
      ],
    });
    // The front desk can see it; teachers cannot.
    await t.ok('frontDesk', 'GET', `/scholarships/${test.id}`);
    expect((await t.call('teacher', 'GET', '/scholarships')).status).toBe(403);
  });

  let s1: string;
  let s2: string;
  let s3: string;
  const ids = {} as Record<'aarav' | 'anaya' | 'bhavya' | 'chirag', number>;

  it('lets only the office add candidates, each with an access code, and makes each an enquiry', async () => {
    // Families cannot sign themselves up any more.
    expect(
      (
        await as(null, 'POST', pub('/candidates'), {
          studentName: 'Self Signup',
          parentName: 'P',
          classLevel: 'Class 10',
        })
      ).status,
    ).toBe(404);
    expect((await as(null, 'POST', pub('/otp'), { phone: '9876500001' })).status).toBe(404);
    const teacherAdd = await t.call('teacher', 'POST', `/scholarships/${test.id}/candidates`, {
      studentName: 'X',
      parentName: 'Y',
      phone: '9876500001',
      classLevel: 'Class 10',
    });
    expect(teacherAdd.status).toBe(403);

    expect((await add('9876500001', 'Young One', { classLevel: 'Class 9' })).status).toBe(400);
    const aarav = await add('9876500001', 'Aarav Shah', { school: 'City School' });
    expect(aarav.status).toBe(201);
    expect(aarav.body).toMatchObject({ rollNo: `S${test.id}-0001`, phone: '+919876500001' });
    expect(aarav.body.accessCode).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    const aaravCode = aarav.body.accessCode;
    ids.aarav = aarav.body.candidateId;
    const anaya = await add('9876500001', 'Anaya Shah');
    ids.anaya = anaya.body.candidateId;
    // Same child again: no second registration.
    expect((await add('9876500001', '  aarav   SHAH ')).status).toBe(409);

    // A wrong code gets a plain refusal; either child's code signs the family in.
    const wrong = await as(null, 'POST', pub('/session'), {
      phone: '9876500001',
      code: 'abcd-efgh-jkmn',
    });
    expect(wrong.status).toBe(401);
    const first = await as<CandidateSession>(null, 'POST', pub('/session'), {
      phone: '9876500001',
      code: aaravCode.toUpperCase(),
    });
    expect(first.status).toBe(200);
    s1 = first.body.token;
    expect(first.body.candidates.map((c) => c.rollNo)).toEqual([
      `S${test.id}-0001`,
      `S${test.id}-0002`,
    ]);
    expect(first.body.candidates[0]).toMatchObject({
      stage: 'payment_due',
      feeStatus: 'pending',
      canStart: false,
    });

    // Bhavya already walked in: the registration joins that enquiry.
    const walkIn = await t.ok<Enquiry>('frontDesk', 'POST', '/enquiries', {
      studentName: 'Bhavya Rao',
      phone: '9876500002',
      source: 'walk_in',
    });
    ids.bhavya = (await add('9876500002', 'Bhavya Rao')).body.candidateId;
    s2 = (await signIn('9876500002')).token;
    ids.chirag = (await add('9876500003', 'Chirag Iyer')).body.candidateId;
    s3 = (await signIn('9876500003')).token;

    // A lost code: the office gives a new one and the old one stops working.
    const fresh = await t.ok<AddedCandidate>(
      'frontDesk',
      'POST',
      `/scholarship-candidates/${ids.chirag}/access-code`,
      undefined,
      200,
    );
    expect(fresh.accessCode).not.toBe(codes['9876500003']);
    const old = await as(null, 'POST', pub('/session'), {
      phone: '9876500003',
      code: codes['9876500003'],
    });
    expect(old.status).toBe(401);
    codes['9876500003'] = fresh.accessCode;

    // A session for one number cannot see another's children.
    expect((await as(s1, 'POST', pub(`/candidates/${ids.chirag}/pay`))).status).toBe(403);
    expect((await as('forged.token', 'GET', pub('/me'))).status).toBe(401);

    const list = await t.ok<{ items: Enquiry[] }>(
      'frontDesk',
      'GET',
      '/enquiries?source=scholarship_test',
    );
    expect(list.items.map((e) => e.studentName).sort()).toEqual([
      'Aarav Shah',
      'Anaya Shah',
      'Chirag Iyer',
    ]);
    const bhavya = await t.ok<Enquiry>('frontDesk', 'GET', `/enquiries/${walkIn.id}`);
    expect(bhavya.notes).toContain('Registered for the scholarship test "Talent Hunt 2027"');

    await t.runJobs();
    expect(
      t.providers.whatsapp.sent.filter((m) =>
        m.text.includes('is registered for Talent Hunt 2027'),
      ),
    ).toHaveLength(4);
  });

  it('takes the test fee online, at the desk, or through the webhook', async () => {
    // The test cannot start before the fee is paid.
    expect((await as(s1, 'POST', pub(`/candidates/${ids.aarav}/start`))).raw).toContain(
      'pay the test fee',
    );
    const order = await as<ScholarshipPaymentOrder>(
      s1,
      'POST',
      pub(`/candidates/${ids.aarav}/pay`),
    );
    expect(order.status).toBe(201);
    expect(order.body).toMatchObject({ amount: 23_600, testMode: true });
    const bad = await as(s1, 'POST', pub(`/candidates/${ids.aarav}/pay/verify`), {
      orderId: order.body.orderId,
      paymentId: 'pay_x',
      signature: 'nope',
    });
    expect(bad.status).toBe(400);
    const paid = await as<{ candidates: PublicCandidate[] }>(
      s1,
      'POST',
      pub(`/candidates/${ids.aarav}/pay/test`),
    );
    expect(paid.status).toBe(200);
    expect(paid.body.candidates.find((c) => c.id === ids.aarav)).toMatchObject({
      feeStatus: 'paid',
      feePaid: 23_600,
      feeReceiptNo: 'STF-00001',
      stage: 'ready',
    });

    // Cash at the desk.
    expect(
      (await t.call('teacher', 'POST', `/scholarship-candidates/${ids.bhavya}/fee`, {})).status,
    ).toBe(403);
    const cash = await t.ok<Candidate>(
      'frontDesk',
      'POST',
      `/scholarship-candidates/${ids.bhavya}/fee`,
      { mode: 'cash' },
      200,
    );
    expect(cash).toMatchObject({ feeStatus: 'paid', feeReceiptNo: 'STF-00002' });
    expect(
      (await t.call('frontDesk', 'POST', `/scholarship-candidates/${ids.bhavya}/fee`, {})).status,
    ).toBe(409);

    await as(s3, 'POST', pub(`/candidates/${ids.chirag}/pay`));
    await as(s3, 'POST', pub(`/candidates/${ids.chirag}/pay/test`));

    // Anaya's payment is confirmed by Razorpay's webhook.
    const anayaOrder = await as<ScholarshipPaymentOrder>(
      s1,
      'POST',
      pub(`/candidates/${ids.anaya}/pay`),
    );
    const raw = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: 'pay_hook_1', order_id: anayaOrder.body.orderId } } },
    });
    const hook = await t.app.inject({
      method: 'POST',
      url: '/webhooks/razorpay',
      payload: raw,
      headers: {
        'content-type': 'application/json',
        'x-razorpay-signature': createHmac('sha256', PaymentGateway.STUB_SECRET)
          .update(raw)
          .digest('hex'),
      },
    });
    expect(hook.json()).toEqual({ ok: true });
    const me = await as<{ candidates: PublicCandidate[] }>(s1, 'GET', pub('/me'));
    expect(me.body.candidates.find((c) => c.id === ids.anaya)?.feeStatus).toBe('paid');
  });

  it('runs the online test in its window and scores it', async () => {
    expect((await as(s1, 'POST', pub(`/candidates/${ids.aarav}/start`))).raw).toContain(
      'The test opens on',
    );
    // Test day, 10:10 in India. The old sessions have expired.
    t.clock.current = new Date('2026-12-20T04:40:00Z');
    expect((await as(s1, 'GET', pub('/me'))).status).toBe(401);
    s1 = (await signIn('9876500001')).token;
    s2 = (await signIn('9876500002')).token;
    s3 = (await signIn('9876500003')).token;

    const me = await as<{ candidates: PublicCandidate[] }>(s1, 'GET', pub('/me'));
    expect(me.body.candidates.find((c) => c.id === ids.aarav)?.canStart).toBe(true);

    const attempt = await as<CandidateAttempt>(s1, 'POST', pub(`/candidates/${ids.aarav}/start`));
    expect(attempt.status).toBe(200);
    expect(attempt.body.questions).toHaveLength(4);
    expect(attempt.raw).not.toContain('"correct"');
    expect(attempt.raw).not.toContain('Because');
    const all = bank.map((q) => ({ questionId: q.id, answer: ['A'] }));
    await as(s1, 'PUT', pub(`/candidates/${ids.aarav}/answers`), { answers: all });
    const done = await as<CandidateAttempt>(s1, 'POST', pub(`/candidates/${ids.aarav}/submit`));
    expect(done.body.submittedAt).not.toBeNull();
    expect(
      (await as(s1, 'PUT', pub(`/candidates/${ids.aarav}/answers`), { answers: all })).status,
    ).toBe(409);

    // Bhavya: two right, one wrong, and lets the time run out.
    await as(s2, 'POST', pub(`/candidates/${ids.bhavya}/start`));
    await as(s2, 'PUT', pub(`/candidates/${ids.bhavya}/answers`), {
      answers: [
        { questionId: bank[0]!.id, answer: ['A'] },
        { questionId: bank[1]!.id, answer: ['A'] },
        { questionId: bank[2]!.id, answer: ['B'] },
      ],
    });
    // Chirag: three right.
    await as(s3, 'POST', pub(`/candidates/${ids.chirag}/start`));
    await as(s3, 'PUT', pub(`/candidates/${ids.chirag}/answers`), {
      answers: bank.slice(0, 3).map((q) => ({ questionId: q.id, answer: ['A'] })),
    });
    await as(s3, 'POST', pub(`/candidates/${ids.chirag}/submit`));

    // Results cannot go out while the window is open.
    expect((await t.call('owner', 'POST', `/scholarships/${test.id}/publish`)).status).toBe(409);

    t.clock.current = new Date('2026-12-20T06:35:00Z'); // 12:05
    await t.runJobs();
    const list = await t.ok<{ items: Candidate[] }>(
      'frontDesk',
      'GET',
      `/scholarships/${test.id}/candidates`,
    );
    const by = (id: number) => list.items.find((c) => c.id === id)!;
    expect(by(ids.aarav)).toMatchObject({ score: 16, stage: 'submitted' });
    expect(by(ids.bhavya)).toMatchObject({ score: 7, stage: 'submitted' });
    expect(by(ids.chirag)).toMatchObject({ score: 12 });
    expect(by(ids.anaya)).toMatchObject({ score: null, stage: 'absent' });
  });

  let aaravStudent: Student;

  it('ranks, awards slabs, follows up enquiries and tells parents', async () => {
    const preview = await t.ok<{
      appeared: number;
      rows: Array<{ candidateId: number; rank: number; percentOff: number | null }>;
      slabs: Array<{ label: string; count: number }>;
    }>('owner', 'GET', `/scholarships/${test.id}/results`);
    expect(preview.appeared).toBe(3);
    expect(preview.rows.map((r) => [r.candidateId, r.rank, r.percentOff])).toEqual([
      [ids.aarav, 1, 50],
      [ids.chirag, 2, 25],
      [ids.bhavya, 3, 10],
    ]);
    expect(preview.slabs.map((s) => s.count)).toEqual([1, 1, 1]);

    expect((await t.call('frontDesk', 'POST', `/scholarships/${test.id}/publish`)).status).toBe(
      403,
    );
    const before = t.providers.whatsapp.sent.length;
    await t.ok('owner', 'POST', `/scholarships/${test.id}/publish`, undefined, 200);
    await t.runJobs();
    const results = t.providers.whatsapp.sent.slice(before);
    expect(results).toHaveLength(3);
    expect(results.find((m) => m.text.includes('Aarav'))?.text).toContain(
      'rank 1 of 3, and earned 50% off the course fee',
    );

    const me = await as<{ candidates: PublicCandidate[] }>(s1, 'GET', pub('/me'));
    expect(me.body.candidates.find((c) => c.id === ids.aarav)).toMatchObject({
      stage: 'result',
      result: { score: 16, maxMarks: 16, rank: 1, outOf: 3, percentOff: 50, slabLabel: 'Rank 1' },
    });
    expect(me.body.candidates.find((c) => c.id === ids.anaya)).toMatchObject({
      stage: 'absent',
      result: null,
    });

    const enquiries = await t.ok<{ items: Enquiry[] }>(
      'frontDesk',
      'GET',
      '/enquiries?source=scholarship_test',
    );
    const aarav = enquiries.items.find((e) => e.studentName === 'Aarav Shah')!;
    expect((await t.ok<Enquiry>('frontDesk', 'GET', `/enquiries/${aarav.id}`)).notes).toContain(
      'rank 1 of 3, 50% scholarship (Rank 1)',
    );

    // Taking results back and publishing again does not message parents twice.
    await t.ok('owner', 'POST', `/scholarships/${test.id}/unpublish`, undefined, 200);
    await t.ok('owner', 'POST', `/scholarships/${test.id}/publish`, undefined, 200);
    await t.runJobs();
    expect(t.providers.whatsapp.sent.length - before).toBe(3);

    // Admission from the enquiry carries the award to the fee.
    aaravStudent = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Aarav Shah', classLevel: 'Class 10' },
      guardians: [{ name: 'Parent of Aarav Shah', phone: '9876500001', relation: 'father' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-21',
      enquiryId: aarav.id,
      consents,
    });
    const awards = await t.ok<{ items: ScholarshipAward[] }>(
      'frontDesk',
      'GET',
      `/students/${aaravStudent.id}/scholarships`,
    );
    expect(awards.items).toHaveLength(1);
    expect(awards.items[0]).toMatchObject({
      candidateId: ids.aarav,
      percentOff: 50,
      valid: true,
      reason: 'Scholarship test: Talent Hunt 2027, rank 1 (50% off)',
    });
    expect(
      (await t.call('teacher', 'GET', `/students/${aaravStudent.id}/scholarships`)).status,
    ).toBe(403);

    const plan = await t.ok<FeePlan>('owner', 'POST', '/fee-plans', {
      name: 'JEE two-year',
      courseId: a.course.id,
      instalments: [
        { label: 'First', dueOn: '2027-01-10', amount: 6_000_000 },
        { label: 'Second', dueOn: '2027-04-10', amount: 4_000_000 },
      ],
    });
    const fee = {
      planId: plan.id,
      discount: 5_000_000,
      discountReason: awards.items[0]!.reason,
    };
    // Half off is above the front desk's 10% limit on its own…
    expect(
      (await t.call('frontDesk', 'POST', `/students/${aaravStudent.id}/fees`, fee)).status,
    ).toBe(403);
    // …and someone else's award does not count.
    expect(
      (
        await t.call('frontDesk', 'POST', `/students/${aaravStudent.id}/fees`, {
          ...fee,
          scholarshipCandidateId: ids.chirag,
        })
      ).status,
    ).toBe(400);
    const assigned = await t.ok<StudentFee>(
      'frontDesk',
      'POST',
      `/students/${aaravStudent.id}/fees`,
      { ...fee, scholarshipCandidateId: ids.aarav },
    );
    expect(assigned).toMatchObject({ gross: 10_000_000, discount: 5_000_000 });

    const list = await t.ok<{ items: Array<{ counts: { admitted: number; awarded: number } }> }>(
      'owner',
      'GET',
      '/scholarships',
    );
    expect(list.items[0]!.counts).toMatchObject({ admitted: 1, awarded: 3 });
    expect((await t.call('owner', 'DELETE', `/scholarships/${test.id}`)).status).toBe(409);
  });

  it('runs a centre test with marks entered by staff', async () => {
    const centre = await t.ok<ScholarshipDetail>('owner', 'POST', '/scholarships', {
      name: 'Centre Scholarship',
      mode: 'centre',
      centreIds: [a.centre.id],
      testDate: '2026-12-27',
      startTime: '09:00',
      durationMinutes: 90,
      registrationCloses: '2026-12-26',
      maxMarks: 100,
      slabs: [{ basis: 'score_percent', threshold: 75, percentOff: 30 }],
    });
    expect(centre).toMatchObject({ slug: 'centre-scholarship', feeTotal: 0, maxMarks: 100 });
    await t.ok('owner', 'POST', `/scholarships/${centre.id}/status`, { status: 'open' }, 200);

    const noCentre = await add('9876500004', 'Dev Kumar', {}, centre.id);
    expect(noCentre.status).toBe(400);
    const dev = await add('9876500004', 'Dev Kumar', { centreId: a.centre.id }, centre.id);
    const diya = await add('9876500004', 'Diya Kumar', { centreId: a.centre.id }, centre.id);
    const session = await signIn('9876500004', 'centre-scholarship');
    expect(session.candidates[0]).toMatchObject({ stage: 'ready', feeStatus: 'not_needed' });

    const url = `/scholarships/${centre.id}/marks`;
    expect(
      (
        await t.call('frontDesk', 'PUT', url, {
          marks: [{ candidateId: dev.body.candidateId, score: 120 }],
        })
      ).status,
    ).toBe(400);
    await t.ok('teacher', 'PUT', url, {
      marks: [
        { candidateId: dev.body.candidateId, score: 82 },
        { candidateId: diya.body.candidateId, absent: true },
      ],
    });
    const out = await t.ok<{ rows: Array<{ rank: number; percentOff: number | null }> }>(
      'owner',
      'POST',
      `/scholarships/${centre.id}/publish`,
      undefined,
      200,
    );
    expect(out.rows).toEqual([expect.objectContaining({ rank: 1, percentOff: 30 })]);
    // Online tests do not take marks by hand.
    expect(
      (
        await t.call('frontDesk', 'PUT', `/scholarships/${test.id}/marks`, {
          marks: [{ candidateId: ids.anaya, score: 3 }],
        })
      ).status,
    ).toBe(409);
  });
});
