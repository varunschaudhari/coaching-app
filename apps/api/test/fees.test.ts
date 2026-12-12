import { createHmac } from 'node:crypto';
import type {
  CollectionReport,
  DueRow,
  FeePlan,
  MyFees,
  OnlineOrder,
  Payment,
  Receipt,
  Refund,
  Student,
  StudentFee,
} from '@coaching/types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PaymentGateway } from '../src/modules/fees/gateway';
import { createApiTestContext, describeDb, type ApiTestContext } from './db';
import { PHONES } from './helpers';
import { seedAcademics, type AcademicsSeed } from './fixtures';

const consents = { whatsapp: true, photo: false, dataProcessing: true };
const rupees = (n: number) => n * 100;

// The test clock starts on Saturday 2026-12-12 (15:30 in India).
describeDb('fees: plans, GST, collection, receipts, refunds and online payment', () => {
  let t: ApiTestContext;
  let a: AcademicsSeed;
  let kabir: Student;
  let plan: FeePlan;
  let fee: StudentFee;
  let cashPayment: Payment;
  let upiPayment: Payment;

  beforeAll(async () => {
    t = await createApiTestContext();
    a = await seedAcademics(t);
    kabir = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
      student: { name: 'Kabir Rao', phone: PHONES.student },
      guardians: [{ name: 'Sunita Rao', phone: PHONES.parent, relation: 'mother' }],
      batchIds: [a.batch.id],
      joinedOn: '2026-12-01',
      consents,
    });
  });
  afterAll(async () => {
    await t?.close();
  });

  describe('fee plans', () => {
    it('lets the owner set up a plan, and not the front desk', async () => {
      const body = {
        name: 'JEE two-year',
        courseId: a.course.id,
        instalments: [
          { label: 'Admission', dueOn: '2026-12-01', amount: rupees(30_000) },
          { label: 'Term 2', dueOn: '2026-12-15', amount: rupees(30_000) },
          { label: 'Term 3', dueOn: '2027-03-01', amount: rupees(40_000) },
        ],
      };
      expect((await t.call('frontDesk', 'POST', '/fee-plans', body)).status).toBe(403);
      plan = await t.ok<FeePlan>('owner', 'POST', '/fee-plans', body);
      expect(plan).toMatchObject({
        total: rupees(100_000),
        courseName: 'JEE Main two-year',
        isActive: true,
      });
    });

    it('rejects instalments out of date order', async () => {
      const res = await t.call('owner', 'POST', '/fee-plans', {
        name: 'Bad',
        instalments: [
          { label: 'B', dueOn: '2027-01-01', amount: 100 },
          { label: 'A', dueOn: '2026-12-01', amount: 100 },
        ],
      });
      expect(res.status).toBe(400);
    });
  });

  describe('giving a student fees', () => {
    it('needs the owner for discounts above the front-desk limit', async () => {
      const res = await t.call('frontDesk', 'POST', `/students/${kabir.id}/fees`, {
        planId: plan.id,
        discount: rupees(20_000),
        discountReason: 'Topper',
      });
      expect(res.status).toBe(403);
      const noReason = await t.call('frontDesk', 'POST', `/students/${kabir.id}/fees`, {
        planId: plan.id,
        discount: rupees(5_000),
      });
      expect(noReason.status).toBe(400);
    });

    it('spreads the discount and adds 18% GST to each instalment', async () => {
      fee = await t.ok<StudentFee>('frontDesk', 'POST', `/students/${kabir.id}/fees`, {
        planId: plan.id,
        discount: rupees(10_000),
        discountReason: 'Sibling discount',
      });
      expect(fee).toMatchObject({
        title: 'JEE two-year',
        gross: rupees(100_000),
        gstRatePercent: 18,
      });
      expect(fee.instalments.map((i) => [i.taxable, i.gst, i.total])).toEqual([
        [rupees(27_000), rupees(4_860), rupees(31_860)],
        [rupees(27_000), rupees(4_860), rupees(31_860)],
        [rupees(36_000), rupees(6_480), rupees(42_480)],
      ]);
      expect(fee.total).toBe(rupees(106_200));
      expect(fee.instalments[0]).toMatchObject({ status: 'due', overdue: true });
      expect(fee.instalments[1]).toMatchObject({ overdue: false });
    });

    it('shows the overdue instalment on the dues list', async () => {
      const overdue = await t.ok<DueRow[]>('frontDesk', 'GET', '/fees/dues?when=overdue');
      expect(overdue).toEqual([
        expect.objectContaining({
          studentName: 'Kabir Rao',
          label: 'Admission',
          balance: rupees(31_860),
          daysOverdue: 11,
          guardianName: 'Parent Sunita',
          batches: [a.batch.name],
        }),
      ]);
      const upcoming = await t.ok<DueRow[]>('frontDesk', 'GET', '/fees/dues?when=upcoming&days=10');
      expect(upcoming.map((r) => r.label)).toEqual(['Term 2']);
    });
  });

  describe('collecting fees', () => {
    it('takes a part payment, fills instalments in order and issues a GST receipt', async () => {
      const res = await t.ok<{ payment: Payment; receiptId: number }>(
        'frontDesk',
        'POST',
        '/payments',
        {
          studentFeeId: fee.id,
          amount: rupees(40_000),
          mode: 'cash',
          receivedOn: '2026-12-12',
        },
      );
      cashPayment = res.payment;
      expect(cashPayment).toMatchObject({
        status: 'success',
        receiptNo: 'RCPT/2026-27/00001',
        receivedByName: 'Desk Ravi',
      });
      const receipt = await t.ok<Receipt>('frontDesk', 'GET', `/receipts/${res.receiptId}`);
      expect(receipt.total).toBe(rupees(40_000));
      expect(receipt.taxable + receipt.cgst + receipt.sgst).toBe(rupees(40_000));
      expect(receipt.cgst).toBeGreaterThan(0);
      expect(receipt.igst).toBe(0);
      expect(receipt.amountInWords).toMatch(/Forty Thousand/i);
      expect(receipt.sacCode).toBe('999293');
      expect(receipt.lines).toEqual([
        { label: 'JEE two-year: Admission', amount: rupees(31_860) },
        { label: 'JEE two-year: Term 2', amount: rupees(8_140) },
      ]);
      const after = await t.ok<{ fees: StudentFee[] }>(
        'frontDesk',
        'GET',
        `/students/${kabir.id}/fees`,
      );
      expect(after.fees[0]!.instalments.map((i) => i.status)).toEqual(['paid', 'partial', 'due']);
      expect(after.fees[0]!.paid).toBe(rupees(40_000));
    });

    it('tells the family on WhatsApp', async () => {
      await t.runJobs();
      const msg = t.providers.whatsapp.sent.find((m) => m.template === 'fee_paid');
      expect(msg?.text).toContain('RCPT/2026-27/00001');
      expect(msg?.text).toContain('Kabir Rao');
    });

    it('refuses more than the balance, future dates and cheques without a number', async () => {
      const base = { studentFeeId: fee.id, receivedOn: '2026-12-12' };
      expect(
        (
          await t.call('frontDesk', 'POST', '/payments', {
            ...base,
            amount: rupees(70_000),
            mode: 'cash',
          })
        ).status,
      ).toBe(400);
      expect(
        (
          await t.call('frontDesk', 'POST', '/payments', {
            ...base,
            amount: 100,
            mode: 'cash',
            receivedOn: '2026-12-13',
          })
        ).status,
      ).toBe(400);
      expect(
        (await t.call('frontDesk', 'POST', '/payments', { ...base, amount: 100, mode: 'cheque' }))
          .status,
      ).toBe(400);
      expect(
        (await t.call('teacher', 'POST', '/payments', { ...base, amount: 100, mode: 'cash' }))
          .status,
      ).toBe(403);
    });

    it('lets families see their own receipts only', async () => {
      expect((await t.call('parent', 'GET', `/receipts/${cashPayment.receiptId}`)).status).toBe(
        200,
      );
      expect((await t.call('student', 'GET', `/receipts/${cashPayment.receiptId}`)).status).toBe(
        200,
      );
      const other = await t.newUser('Other Parent', '+919877777777', 'parent');
      expect((await t.call(other.token, 'GET', `/receipts/${cashPayment.receiptId}`)).status).toBe(
        403,
      );
      expect((await t.call('teacher', 'GET', `/students/${kabir.id}/fees`)).status).toBe(403);
      const mine = await t.ok<MyFees>('parent', 'GET', '/me/fees');
      expect(mine.students[0]).toMatchObject({
        name: 'Kabir Rao',
        dueNow: rupees(31_860 - 8_140),
      });
      expect(mine.students[0]!.receipts).toHaveLength(1);
      expect(mine.onlineEnabled).toBe(true);
    });

    it('lets only the owner void a payment, which reopens the instalments', async () => {
      expect(
        (
          await t.call('frontDesk', 'POST', `/payments/${cashPayment.id}/void`, {
            reason: 'Wrong student',
          })
        ).status,
      ).toBe(403);
      const voided = await t.ok<Payment>(
        'owner',
        'POST',
        `/payments/${cashPayment.id}/void`,
        { reason: 'Counted twice' },
        200,
      );
      expect(voided.status).toBe('void');
      const receipt = await t.ok<Receipt>('owner', 'GET', `/receipts/${cashPayment.receiptId}`);
      expect(receipt.cancelled).toBe(true);
      const after = await t.ok<{ fees: StudentFee[] }>(
        'frontDesk',
        'GET',
        `/students/${kabir.id}/fees`,
      );
      expect(after.fees[0]!.paid).toBe(0);
      expect(
        (await t.call('owner', 'POST', `/payments/${cashPayment.id}/void`, { reason: 'again' }))
          .status,
      ).toBe(409);
    });

    it('numbers the next receipt in sequence', async () => {
      const res = await t.ok<{ payment: Payment }>('frontDesk', 'POST', '/payments', {
        studentFeeId: fee.id,
        amount: rupees(31_860),
        mode: 'upi',
        reference: 'UPI-123456',
        receivedOn: '2026-12-11',
      });
      upiPayment = res.payment;
      expect(upiPayment.receiptNo).toBe('RCPT/2026-27/00002');
    });
  });

  describe('refunds', () => {
    let refund: Refund;

    it('is requested by the desk and approved by the owner with a credit note', async () => {
      expect(
        (
          await t.call('frontDesk', 'POST', `/payments/${upiPayment.id}/refunds`, {
            amount: rupees(40_000),
            reason: 'x',
          })
        ).status,
      ).toBe(400);
      refund = await t.ok<Refund>('frontDesk', 'POST', `/payments/${upiPayment.id}/refunds`, {
        amount: rupees(10_000),
        reason: 'Dropped one subject',
      });
      expect(refund).toMatchObject({ status: 'requested', requestedByName: 'Desk Ravi' });
      expect(
        (
          await t.call('frontDesk', 'POST', `/refunds/${refund.id}/decision`, {
            approve: true,
            mode: 'upi',
          })
        ).status,
      ).toBe(403);
      expect(
        (await t.call('owner', 'POST', `/refunds/${refund.id}/decision`, { approve: true })).status,
      ).toBe(400);
      const done = await t.ok<Refund>(
        'owner',
        'POST',
        `/refunds/${refund.id}/decision`,
        { approve: true, mode: 'bank_transfer', reference: 'NEFT-9' },
        200,
      );
      expect(done).toMatchObject({
        status: 'approved',
        creditNoteNo: 'RCPT-CN/2026-27/0001',
        decidedByName: 'Owner Asha',
      });
      expect(
        (await t.call('owner', 'POST', `/refunds/${refund.id}/decision`, { approve: false }))
          .status,
      ).toBe(409);
      expect(
        (await t.call('owner', 'POST', `/payments/${upiPayment.id}/void`, { reason: 'x' })).status,
      ).toBe(409);
    });

    it('shows in the collections report', async () => {
      const report = await t.ok<CollectionReport>(
        'frontDesk',
        'GET',
        '/fees/collections?from=2026-12-01&to=2026-12-31',
      );
      expect(report).toMatchObject({
        collected: rupees(31_860),
        refunded: rupees(10_000),
        net: rupees(21_860),
        pendingRefunds: 0,
      });
      expect(report.byMode).toEqual([{ mode: 'upi', amount: rupees(31_860), count: 1 }]);
      expect(report.taxable + report.gst).toBe(rupees(31_860));
      expect(report.outstanding).toBe(rupees(106_200 - 31_860));
    });
  });

  describe('online payment (test mode)', () => {
    let order: OnlineOrder;
    const gateway = new PaymentGateway({ razorpay: {}, isProduction: false });

    it('creates an order for what is due now', async () => {
      order = await t.ok<OnlineOrder>('parent', 'POST', '/payments/online/order', {
        studentFeeId: fee.id,
      });
      expect(order).toMatchObject({ testMode: true, amount: rupees(31_860), currency: 'INR' });
      expect(order.orderId).toMatch(/^order_test_/);
      const other = await t.newUser('Stranger', '+919866666666', 'parent');
      expect(
        (await t.call(other.token, 'POST', '/payments/online/order', { studentFeeId: fee.id }))
          .status,
      ).toBe(403);
    });

    it('rejects a bad signature and completes a good one only once', async () => {
      const bad = await t.call('parent', 'POST', '/payments/online/verify', {
        orderId: order.orderId,
        paymentId: 'pay_1',
        signature: 'nope',
      });
      expect(bad.status).toBe(400);
      const body = {
        orderId: order.orderId,
        paymentId: 'pay_1',
        signature: gateway.signForTest(order.orderId, 'pay_1'),
      };
      const first = await t.ok<{ payment: Payment; receiptId: number }>(
        'parent',
        'POST',
        '/payments/online/verify',
        body,
        200,
      );
      expect(first.payment).toMatchObject({
        status: 'success',
        mode: 'online',
        receiptNo: 'RCPT/2026-27/00003',
        reference: 'pay_1',
      });
      const again = await t.ok<{ receiptId: number }>(
        'parent',
        'POST',
        '/payments/online/verify',
        body,
        200,
      );
      expect(again.receiptId).toBe(first.receiptId);
    });

    it('accepts a signed webhook and ignores replays', async () => {
      const next = await t.ok<OnlineOrder>('student', 'POST', '/payments/online/order', {
        studentFeeId: fee.id,
        amount: rupees(1_000),
      });
      const raw = JSON.stringify({
        event: 'payment.captured',
        payload: { payment: { entity: { id: 'pay_hook', order_id: next.orderId } } },
      });
      const sig = createHmac('sha256', PaymentGateway.STUB_SECRET).update(raw).digest('hex');
      const send = (signature: string) =>
        t.app.inject({
          method: 'POST',
          url: '/webhooks/razorpay',
          payload: raw,
          headers: { 'content-type': 'application/json', 'x-razorpay-signature': signature },
        });
      expect((await send('bad')).statusCode).toBe(400);
      expect((await send(sig)).json()).toEqual({ ok: true });
      expect((await send(sig)).statusCode).toBe(200);
      const payments = await t.ok<Payment[]>('owner', 'GET', '/payments?mode=online');
      expect(payments.map((p) => [p.reference, p.status])).toEqual(
        expect.arrayContaining([
          ['pay_hook', 'success'],
          ['pay_1', 'success'],
        ]),
      );
      expect(payments).toHaveLength(2);
    });

    it('takes payment on the hosted checkout page and returns to the app', async () => {
      const returnUrl = 'coaching-parent://payment';
      const bad = await t.call('parent', 'POST', '/payments/online/order', {
        studentFeeId: fee.id,
        amount: rupees(500),
        returnUrl: 'https://evil.example/steal',
      });
      expect(bad.status).toBe(400);
      const next = await t.ok<OnlineOrder>('parent', 'POST', '/payments/online/order', {
        studentFeeId: fee.id,
        amount: rupees(500),
        returnUrl,
      });
      expect(next.checkoutUrl).toMatch(/\/pay\/order_test_\w+\?r=coaching-parent/);
      const url = new URL(next.checkoutUrl!);
      const path = `${url.pathname}${url.search}`;

      const pageRes = await t.app.inject({ method: 'GET', url: path });
      expect(pageRes.statusCode).toBe(200);
      expect(pageRes.headers['content-security-policy']).toContain("default-src 'none'");
      expect(pageRes.body).toContain('Test mode');
      expect(pageRes.body).toContain('₹500');

      // A link whose return address was changed is refused.
      const tampered = path.replace('coaching-parent', 'coaching-student');
      expect((await t.app.inject({ method: 'GET', url: tampered })).statusCode).toBe(403);

      const pay = () =>
        t.app.inject({
          method: 'POST',
          url: path.replace(`/pay/${next.orderId}`, `/pay/${next.orderId}/callback`),
          payload: 'test=1',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
        });
      const res = await pay();
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toMatch(
        /^coaching-parent:\/\/payment\?status=paid&receiptId=\d+$/,
      );
      const again = await pay();
      expect(again.headers.location).toBe(res.headers.location);

      const done = await t.app.inject({ method: 'GET', url: path });
      expect(done.body).toContain('Already paid');
      const payments = await t.ok<Payment[]>('owner', 'GET', '/payments?mode=online');
      expect(payments).toHaveLength(3);
    });
  });

  describe('reminders', () => {
    it('sends a reminder before the due date and an overdue notice after', async () => {
      const riya = await t.ok<Student>('superAdmin', 'POST', '/admissions', {
        student: { name: 'Riya Desai' },
        guardians: [{ name: 'Mehul Desai', phone: '9822222222', relation: 'father' }],
        joinedOn: '2026-12-01',
        consents,
      });
      await t.ok<StudentFee>('frontDesk', 'POST', `/students/${riya.id}/fees`, {
        title: 'Crash course',
        instalments: [
          { label: 'First', dueOn: '2026-12-03', amount: rupees(5_000) },
          { label: 'Second', dueOn: '2026-12-16', amount: rupees(5_000) },
        ],
      });
      // The daily run already happened today; move to the next morning (15:30 IST).
      t.clock.current = new Date('2026-12-13T10:00:00Z');
      await t.runJobs();
      await t.runJobs();
      const toMehul = t.providers.whatsapp.sent.filter(
        (m) => m.phone === '+919822222222' && m.template.startsWith('fee_'),
      );
      expect(toMehul.map((m) => m.template).sort()).toEqual(['fee_overdue', 'fee_reminder']);
      expect(toMehul.find((m) => m.template === 'fee_reminder')?.text).toContain('16 Dec 2026');
      // Yesterday's run reminded Kabir's family: Term 2 was three days away.
      const kabirReminders = t.providers.whatsapp.sent.filter(
        (m) => m.template === 'fee_reminder' && m.text.includes('Kabir Rao'),
      );
      expect(kabirReminders).toHaveLength(1);
      expect(kabirReminders[0]!.text).toContain('15 Dec 2026');
    });

    it('lets the desk send reminders by hand', async () => {
      const due = await t.ok<DueRow[]>('frontDesk', 'GET', '/fees/dues?when=overdue');
      const res = await t.ok<{ sent: number }>(
        'frontDesk',
        'POST',
        '/fees/remind',
        { instalmentIds: due.map((d) => d.instalmentId) },
        200,
      );
      expect(res.sent).toBe(due.length);
    });
  });
});
