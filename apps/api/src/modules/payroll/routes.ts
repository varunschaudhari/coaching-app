import {
  advanceBodySchema,
  formatRupees,
  idParamSchema,
  markPaidBodySchema,
  monthLabel,
  monthSchema,
  payRuleBodySchema,
  payrollRunBodySchema,
  payslipEditSchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, can, forbidden, who } from '../../http';
import type { PayrollService } from './service';

// Pay is for the owner's eyes; each teacher sees only their own approved payslips.
const manage = requirePermission('payroll.manage');
const teacherQuery = z.object({ teacherId: z.coerce.number().int().positive().optional() });
const monthQuery = z.object({ month: monthSchema });

export function registerPayrollRoutes(app: FastifyInstance, s: Services, payroll: PayrollService) {
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    id: number,
    summary: string,
  ) => s.audit.log({ ...who(request), action, entity, entityId: id, summary });

  // ---------------- Pay rules ----------------

  app.get('/payroll/teachers', { preHandler: manage }, async () => ({
    items: await payroll.teachers(),
  }));

  app.put('/payroll/teachers/:id/rule', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(payRuleBodySchema, request.body);
    const rule = await payroll.setRule(id, body, actor(request).id);
    await audit(request, 'payroll.rule', 'user', id, 'Changed a teacher’s pay rule');
    return rule;
  });

  app.delete('/payroll/teachers/:id/rule', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await payroll.removeRule(id);
    await audit(request, 'payroll.rule.remove', 'user', id, 'Removed a teacher’s pay rule');
    reply.code(204);
  });

  // ---------------- Advances ----------------

  app.get('/payroll/advances', { preHandler: manage }, async (request) => {
    const { teacherId } = parseOrThrow(teacherQuery, request.query);
    return { items: await payroll.advances(teacherId) };
  });

  app.post('/payroll/advances', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(advanceBodySchema, request.body);
    const a = await payroll.addAdvance(body, actor(request).id);
    await audit(
      request,
      'payroll.advance',
      'pay_advance',
      a.id,
      `Gave ${a.teacherName} an advance of ${formatRupees(a.amountPaise)}`,
    );
    reply.code(201);
    return a;
  });

  app.delete('/payroll/advances/:id', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const a = await payroll.removeAdvance(id);
    await audit(
      request,
      'payroll.advance.remove',
      'pay_advance',
      id,
      `Removed an advance of ${formatRupees(a.amount)}`,
    );
    reply.code(204);
  });

  // ---------------- Monthly runs ----------------

  app.get('/payroll/runs', { preHandler: manage }, async () => ({ items: await payroll.runs() }));

  app.post('/payroll/runs', { preHandler: manage }, async (request, reply) => {
    const { month } = parseOrThrow(payrollRunBodySchema, request.body);
    const run = await payroll.createRun(month, actor(request).id);
    await audit(
      request,
      'payroll.run',
      'payroll_run',
      run.id,
      `Started payroll for ${monthLabel(month)}`,
    );
    reply.code(201);
    return run;
  });

  app.get('/payroll/runs/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return payroll.run(id);
  });

  app.delete('/payroll/runs/:id', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const run = await payroll.removeRun(id);
    await audit(
      request,
      'payroll.run.remove',
      'payroll_run',
      id,
      `Deleted the draft payroll for ${monthLabel(run.month)}`,
    );
    reply.code(204);
  });

  app.post('/payroll/runs/:id/recalculate', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return payroll.recalculate(id);
  });

  app.post('/payroll/runs/:id/approve', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const run = await payroll.approve(id, actor(request).id);
    await audit(
      request,
      'payroll.approve',
      'payroll_run',
      id,
      `Approved payroll for ${monthLabel(run.month)}: ${formatRupees(run.net)} to pay`,
    );
    return run;
  });

  app.post('/payroll/runs/:id/reopen', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const run = await payroll.reopen(id);
    await audit(
      request,
      'payroll.reopen',
      'payroll_run',
      id,
      `Reopened payroll for ${monthLabel(run.month)}`,
    );
    return run;
  });

  app.post('/payroll/runs/:id/paid', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(markPaidBodySchema, request.body);
    const run = await payroll.markPaid(id, body);
    await audit(
      request,
      'payroll.paid',
      'payroll_run',
      id,
      `Marked payroll for ${monthLabel(run.month)} as paid`,
    );
    return run;
  });

  // ---------------- Payslips ----------------

  app.get('/payslips/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const me = actor(request);
    const canManage = can(request, 'payroll.manage');
    if (!canManage && me.role !== 'teacher') forbidden();
    return payroll.payslip(id, { id: me.id, canManage });
  });

  app.put('/payslips/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(payslipEditSchema, request.body);
    const slip = await payroll.editPayslip(id, body);
    await audit(request, 'payslip.edit', 'payslip', id, `Changed ${slip.teacherName}’s payslip`);
    return slip;
  });

  app.get('/me/payslips', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    if (me.role !== 'teacher') forbidden('Payslips are for teachers.');
    return { items: await payroll.mine(me.id) };
  });

  app.get('/me/classes-held', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    if (me.role !== 'teacher') forbidden('This is for teachers.');
    const { month } = parseOrThrow(monthQuery, request.query);
    return payroll.myMonth(me.id, month);
  });
}
