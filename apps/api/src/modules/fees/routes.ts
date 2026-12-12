import {
  addDays,
  assignFeeBodySchema,
  collectBodySchema,
  collectionQuerySchema,
  dateSchema,
  duesQuerySchema,
  feePlanBodySchema,
  formatRupees,
  idParamSchema,
  isAllowedReturnUrl,
  onlineOrderBodySchema,
  onlineVerifyBodySchema,
  PAYMENT_MODES,
  refundDecisionBodySchema,
  refundRequestBodySchema,
  REFUND_STATUSES,
  remindBodySchema,
  voidPaymentBodySchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, badRequest, can, forbidden, who } from '../../http';
import { checkoutUrl, registerCheckoutRoutes } from './checkout';
import type { CentresService } from '../centres/service';
import type { FeesService } from './service';

const collectPerm = requirePermission('fees.collect');
const managePerm = requirePermission('fees.manage');
const approvePerm = requirePermission('refunds.approve');

export function registerFeesRoutes(
  app: FastifyInstance,
  s: Services,
  fees: FeesService,
  centres: CentresService,
) {
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    entityId: number,
    summary: string,
    data?: unknown,
  ) => s.audit.log({ ...who(request), action, entity, entityId, summary, data });

  /** Staff with fees.collect see everyone; parents and students only their own children. */
  async function checkStudentAccess(request: FastifyRequest, studentId: number) {
    if (can(request, 'fees.collect')) return;
    const me = actor(request);
    if (!(await fees.canSeeStudent(me.id, me.role, studentId))) forbidden();
  }

  const paidNotice = (paymentId: number) => fees.notifyPaid(paymentId);

  // ---------------- Plans ----------------

  /** The few fee settings the desk needs for previews. */
  app.get('/fees/settings', { preHandler: collectPerm }, async () => {
    const cfg = await s.settings.get('fees');
    return {
      gstRatePercent: cfg.gstRatePercent,
      discountApprovalPercent: cfg.discountApprovalPercent,
      onlineEnabled: fees.gateway.enabled,
      testMode: fees.gateway.testMode,
    };
  });

  app.get('/fee-plans', { preHandler: collectPerm }, () => fees.listPlans());

  app.post('/fee-plans', { preHandler: managePerm }, async (request, reply) => {
    const body = parseOrThrow(feePlanBodySchema, request.body);
    const plan = await fees.savePlan(body);
    await audit(request, 'fee_plan.create', 'fee_plan', plan.id, `Fee plan ${plan.name}`);
    reply.code(201);
    return plan;
  });

  app.put('/fee-plans/:id', { preHandler: managePerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(feePlanBodySchema, request.body);
    const plan = await fees.savePlan(body, id);
    await audit(request, 'fee_plan.update', 'fee_plan', id, `Fee plan ${plan.name} changed`);
    return plan;
  });

  // ---------------- A student's fees ----------------

  app.get('/students/:id/fees', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await checkStudentAccess(request, id);
    const list = await fees.feesFor([id], can(request, 'fees.collect'));
    const payments = await fees.listPayments({ studentIds: [id] });
    return { fees: list, payments };
  });

  app.post('/students/:id/fees', { preHandler: collectPerm }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(assignFeeBodySchema, request.body);
    const me = actor(request);
    const fee = await fees.assign(id, body, {
      id: me.id,
      canApproveDiscounts: can(request, 'fees.manage'),
    });
    await audit(
      request,
      'fee.assign',
      'student',
      id,
      `Added ${fee.title}: ${formatRupees(fee.total)}${fee.discount ? `, discount ${formatRupees(fee.discount)}` : ''}`,
      { feeId: fee.id, discount: fee.discount, reason: fee.discountReason },
    );
    reply.code(201);
    return fee;
  });

  app.post('/student-fees/:id/cancel', { preHandler: managePerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const fee = await fees.cancelFee(id);
    await audit(request, 'fee.cancel', 'student', fee.studentId, `Cancelled ${fee.title}`, {
      feeId: id,
    });
    return fee;
  });

  app.post('/instalments/:id/waive', { preHandler: managePerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const fee = await fees.waiveInstalment(id);
    const inst = fee.instalments.find((i) => i.id === id)!;
    await audit(
      request,
      'fee.waive',
      'student',
      fee.studentId,
      `Waived ${fee.title}: ${inst.label}`,
      {
        instalmentId: id,
      },
    );
    return fee;
  });

  // ---------------- Payments and receipts ----------------

  app.post('/payments', { preHandler: collectPerm }, async (request, reply) => {
    const body = parseOrThrow(collectBodySchema, request.body);
    const me = actor(request);
    const { paymentId, receiptId } = await fees.collect(body, me.id);
    const payment = await fees.getPayment(paymentId);
    await audit(
      request,
      'payment.collect',
      'student',
      payment.studentId,
      `${formatRupees(payment.amount)} by ${payment.mode}, receipt ${payment.receiptNo}`,
      { paymentId, receiptId },
    );
    if (body.notify) await paidNotice(paymentId);
    reply.code(201);
    return { payment, receiptId };
  });

  app.get('/payments', { preHandler: collectPerm }, async (request) => {
    const q = parseOrThrow(
      z.object({
        from: dateSchema.optional(),
        to: dateSchema.optional(),
        mode: z.enum(PAYMENT_MODES).optional(),
      }),
      request.query,
    );
    return fees.listPayments(q);
  });

  app.post('/payments/:id/void', { preHandler: managePerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { reason } = parseOrThrow(voidPaymentBodySchema, request.body);
    const p = await fees.voidPayment(id, reason);
    await audit(
      request,
      'payment.void',
      'student',
      p.studentId,
      `Voided ${formatRupees(p.amount)}`,
      {
        paymentId: id,
        reason,
      },
    );
    return fees.getPayment(id);
  });

  app.get('/receipts/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const receipt = await fees.getReceipt(id);
    await checkStudentAccess(request, receipt.student.id);
    return receipt;
  });

  // ---------------- Refunds ----------------

  app.get('/refunds', { preHandler: collectPerm }, async (request) => {
    const q = parseOrThrow(z.object({ status: z.enum(REFUND_STATUSES).optional() }), request.query);
    return fees.listRefunds(q.status);
  });

  app.post('/payments/:id/refunds', { preHandler: collectPerm }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(refundRequestBodySchema, request.body);
    const refund = await fees.requestRefund(id, body.amount, body.reason, actor(request).id);
    await audit(
      request,
      'refund.request',
      'student',
      refund.studentId,
      `Refund of ${formatRupees(refund.amount)} requested`,
      { refundId: refund.id, reason: body.reason },
    );
    reply.code(201);
    return refund;
  });

  app.post('/refunds/:id/decision', { preHandler: approvePerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(refundDecisionBodySchema, request.body);
    const refund = await fees.decideRefund(id, body, actor(request).id);
    await audit(
      request,
      body.approve ? 'refund.approve' : 'refund.reject',
      'student',
      refund.studentId,
      `${body.approve ? 'Approved' : 'Rejected'} refund of ${formatRupees(refund.amount)}${refund.creditNoteNo ? `, credit note ${refund.creditNoteNo}` : ''}`,
      { refundId: id },
    );
    return refund;
  });

  // ---------------- Dues and reports ----------------

  app.get('/fees/dues', { preHandler: collectPerm }, async (request) => {
    const q = parseOrThrow(duesQuerySchema, request.query);
    return fees.dues(q, await centres.scope(actor(request), q.centreId));
  });

  app.post('/fees/remind', { preHandler: collectPerm }, async (request) => {
    const { instalmentIds } = parseOrThrow(remindBodySchema, request.body);
    const sent = await fees.remind(instalmentIds, 'manual');
    await audit(
      request,
      'fee.remind',
      'fees',
      0,
      `Sent ${sent} fee reminder${sent === 1 ? '' : 's'}`,
      {
        instalmentIds,
      },
    );
    return { sent };
  });

  app.get('/fees/collections', { preHandler: collectPerm }, async (request) => {
    const today = fees.today();
    const q = parseOrThrow(
      collectionQuerySchema.extend({
        from: dateSchema.default(addDays(today, -29)),
        to: dateSchema.default(today),
      }),
      request.query,
    );
    if (q.to < q.from) badRequest('"to" must be on or after "from"');
    return fees.collectionReport(q.from, q.to);
  });

  // ---------------- Families and online payment ----------------

  app.get('/me/fees', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return fees.myFees(me.id, me.role);
  });

  app.post('/payments/online/order', { preHandler: requireAuth }, async (request, reply) => {
    const body = parseOrThrow(onlineOrderBodySchema, request.body);
    const fee = await fees.getStudentFee(body.studentFeeId);
    await checkStudentAccess(request, fee.studentId);
    const me = actor(request);
    if (body.returnUrl && !isAllowedReturnUrl(body.returnUrl, s.config.isProduction))
      badRequest('This return link is not allowed.');
    const order = await fees.createOnlineOrder(body.studentFeeId, body.amount, me);
    reply.code(201);
    return {
      ...order,
      checkoutUrl: body.returnUrl ? checkoutUrl(s, order.orderId, body.returnUrl) : null,
    };
  });

  app.post('/payments/online/verify', { preHandler: requireAuth }, async (request) => {
    const body = parseOrThrow(onlineVerifyBodySchema, request.body);
    if (!fees.gateway.verifyPayment(body.orderId, body.paymentId, body.signature)) {
      badRequest(
        'The payment could not be verified. If money was taken, it will be confirmed shortly.',
      );
    }
    const out = await fees.completeOnline(body.orderId, body.paymentId);
    const payment = await fees.getPayment(out.paymentId);
    await checkStudentAccess(request, payment.studentId);
    if (!out.already) {
      await audit(
        request,
        'payment.online',
        'student',
        payment.studentId,
        `${formatRupees(payment.amount)} paid online, receipt ${payment.receiptNo}`,
        { paymentId: payment.id },
      );
      await paidNotice(payment.id);
    }
    return { payment, receiptId: out.receiptId };
  });

  registerCheckoutRoutes(app, s, fees);

  // Razorpay's server-to-server webhook. It needs the exact raw body to check the signature,
  // so it lives in its own plugin with a raw JSON parser.
  app.register(async (hook) => {
    hook.addContentTypeParser('application/json', { parseAs: 'string' }, (_req, body, done) =>
      done(null, body),
    );
    hook.post('/webhooks/razorpay', async (request, reply) => {
      const raw = typeof request.body === 'string' ? request.body : '';
      const signature = request.headers['x-razorpay-signature'];
      if (!fees.gateway.verifyWebhook(raw, typeof signature === 'string' ? signature : undefined)) {
        reply.code(400);
        return { ok: false };
      }
      let event: {
        event?: string;
        payload?: { payment?: { entity?: { id?: string; order_id?: string } } };
      };
      try {
        event = JSON.parse(raw);
      } catch {
        reply.code(400);
        return { ok: false };
      }
      const entity = event.payload?.payment?.entity;
      if (!entity?.order_id || !entity.id) return { ok: true, ignored: true };
      try {
        if (event.event === 'payment.captured' || event.event === 'order.paid') {
          const out = await fees.completeOnline(entity.order_id, entity.id);
          if (!out.already) {
            const p = await fees.getPayment(out.paymentId);
            await s.audit.log({
              actorId: null,
              ip: request.ip,
              action: 'payment.online',
              entity: 'student',
              entityId: p.studentId,
              summary: `${formatRupees(p.amount)} paid online, receipt ${p.receiptNo}`,
              data: { paymentId: p.id, via: 'webhook' },
            });
            await paidNotice(p.id);
          }
        } else if (event.event === 'payment.failed') {
          await fees.failOnline(entity.order_id);
        }
      } catch (error) {
        if ((error as { statusCode?: number }).statusCode !== 404) throw error;
        // Not a fee payment: maybe a scholarship test fee.
        for (const other of fees.otherOrders) {
          if (await other.complete(entity.order_id, entity.id)) return { ok: true };
        }
        // An unknown order is not Razorpay's problem to retry.
        return { ok: true, ignored: true };
      }
      return { ok: true };
    });
  });
}
