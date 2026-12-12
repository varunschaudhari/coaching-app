import {
  candidateAnswersBodySchema,
  candidateMarksBodySchema,
  candidateQuerySchema,
  formatRupees,
  idParamSchema,
  offlineFeeBodySchema,
  scholarshipBodySchema,
  scholarshipLoginBodySchema,
  addCandidateBodySchema,
  scholarshipPayVerifySchema,
  type Permission,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { AppError, parseOrThrow } from '../../errors';
import { who } from '../../http';
import type { ScholarshipService } from './service';

/** Any one of these permissions will do. */
function requireAny(...perms: Permission[]): preHandlerAsyncHookHandler {
  return async function (request: FastifyRequest) {
    if (!request.auth) throw new AppError(401, 'unauthorized', 'Please sign in.');
    if (!perms.some((p) => request.auth!.permissions.includes(p)))
      throw new AppError(403, 'forbidden', 'You do not have access to this.');
  };
}

// The owner sets up the test, its fee and its discounts; the front desk runs the day.
const setUp = requirePermission('fees.manage');
const view = requireAny('enquiries.manage', 'fees.manage');
const marks = requireAny('enquiries.manage', 'tests.manage');
const collect = requirePermission('fees.collect');

const slugParam = z.object({ slug: z.string().trim().toLowerCase().max(60) });
const candidateParam = z.object({
  slug: z.string().trim().toLowerCase().max(60),
  id: z.coerce.number().int().positive(),
});
const statusBody = z.object({ status: z.enum(['open', 'draft']) });

export function registerScholarshipRoutes(
  app: FastifyInstance,
  s: Services,
  scholarship: ScholarshipService,
) {
  const audit = (
    request: FastifyRequest,
    action: string,
    id: number,
    summary: string,
    data?: unknown,
  ) => s.audit.log({ ...who(request), action, entity: 'scholarship', entityId: id, summary, data });

  // ---------------- Staff ----------------

  app.get('/scholarships', { preHandler: view }, async () => ({ items: await scholarship.list() }));

  app.get('/scholarships/:id', { preHandler: view }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return scholarship.get(id);
  });

  app.post('/scholarships', { preHandler: setUp }, async (request, reply) => {
    const body = parseOrThrow(scholarshipBodySchema, request.body);
    const t = await scholarship.save(body, request.auth!.user.id);
    await audit(request, 'scholarship.create', t.id, `Set up the scholarship test ${t.name}`);
    reply.code(201);
    return t;
  });

  app.put('/scholarships/:id', { preHandler: setUp }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(scholarshipBodySchema, request.body);
    const t = await scholarship.save(body, request.auth!.user.id, id);
    await audit(request, 'scholarship.update', id, `Changed the scholarship test ${t.name}`, {
      slabs: t.slabs.map((x) => `${x.label}: ${x.percentOff}%`),
      fee: t.feePaise,
    });
    return t;
  });

  app.post('/scholarships/:id/status', { preHandler: setUp }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { status } = parseOrThrow(statusBody, request.body);
    const t = await scholarship.setStatus(id, status);
    await audit(
      request,
      `scholarship.${status}`,
      id,
      status === 'open'
        ? `Opened registration for ${t.name}`
        : `Took the page for ${t.name} offline`,
    );
    return t;
  });

  app.delete('/scholarships/:id', { preHandler: setUp }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const t = await scholarship.get(id);
    await scholarship.remove(id);
    await audit(request, 'scholarship.delete', id, `Deleted the scholarship test ${t.name}`);
    reply.code(204);
  });

  app.get('/scholarships/:id/candidates', { preHandler: view }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const q = parseOrThrow(candidateQuerySchema, request.query);
    return { items: await scholarship.candidates(id, q) };
  });

  /** Staff add each candidate; the response carries the access code for the test page once. */
  app.post('/scholarships/:id/candidates', { preHandler: view }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(addCandidateBodySchema, request.body);
    const added = await scholarship.addCandidate(id, body);
    await audit(
      request,
      'scholarship.candidate_add',
      id,
      `Added ${added.studentName} (${added.rollNo})`,
    );
    reply.code(201);
    return added;
  });

  app.post('/scholarship-candidates/:id/access-code', { preHandler: view }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const out = await scholarship.resetAccessCode(id);
    await audit(
      request,
      'scholarship.access_code',
      id,
      `New access code for ${out.studentName} (${out.rollNo})`,
    );
    return out;
  });

  app.put('/scholarships/:id/marks', { preHandler: marks }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(candidateMarksBodySchema, request.body);
    const out = await scholarship.saveMarks(id, body);
    await audit(request, 'scholarship.marks', id, `Entered marks for ${out.saved} children`);
    return out;
  });

  app.post('/scholarship-candidates/:id/fee', { preHandler: collect }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(offlineFeeBodySchema, request.body);
    const c = await scholarship.markFeePaid(id, body);
    await audit(
      request,
      'scholarship.fee',
      c.scholarshipId,
      `${formatRupees(c.feePaid)} test fee taken for ${c.studentName} (${c.rollNo}), receipt ${c.feeReceiptNo}`,
      { candidateId: c.id, mode: body.mode },
    );
    return c;
  });

  app.get('/scholarships/:id/results', { preHandler: view }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return scholarship.results(id);
  });

  app.post('/scholarships/:id/publish', { preHandler: setUp }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const out = await scholarship.publish(id);
    await audit(
      request,
      'scholarship.publish',
      id,
      `Published scholarship results: ${out.appeared} ranked, ${out.slabs.reduce((n, x) => n + x.count, 0)} awarded`,
    );
    return out;
  });

  app.post('/scholarships/:id/unpublish', { preHandler: setUp }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const t = await scholarship.unpublish(id);
    await audit(request, 'scholarship.unpublish', id, `Took back the results of ${t.name}`);
    return t;
  });

  /** Awards a student can claim on a fee, from the enquiry they were admitted from. */
  app.get('/students/:id/scholarships', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    if (!request.auth!.permissions.includes('fees.collect'))
      throw new AppError(403, 'forbidden', 'You do not have access to this.');
    return { items: await scholarship.awardsFor(id) };
  });

  // ---------------- Public page ----------------

  /** The candidate session sent by the public page, checked against the test in the link. */
  const mineFor = async (request: FastifyRequest, slug: string) => {
    const h = request.headers['x-candidate-token'];
    return scholarship.sessionFor(slug, typeof h === 'string' ? h : undefined);
  };

  app.get('/public/scholarships/:slug', async (request) => {
    const { slug } = parseOrThrow(slugParam, request.params);
    return scholarship.publicInfo(slug);
  });

  app.post('/public/scholarships/:slug/session', async (request) => {
    const { slug } = parseOrThrow(slugParam, request.params);
    const body = parseOrThrow(scholarshipLoginBodySchema, request.body);
    return scholarship.login(slug, body.phone, body.code, request.ip ?? null);
  });

  app.get('/public/scholarships/:slug/me', async (request) => {
    const { slug } = parseOrThrow(slugParam, request.params);
    const t = await mineFor(request, slug);
    return { candidates: await scholarship.mine(t) };
  });

  app.post('/public/scholarships/:slug/candidates/:id/pay', async (request, reply) => {
    const { slug, id } = parseOrThrow(candidateParam, request.params);
    const t = await mineFor(request, slug);
    reply.code(201);
    return scholarship.payOrder(t, id);
  });

  app.post('/public/scholarships/:slug/candidates/:id/pay/verify', async (request) => {
    const { slug, id } = parseOrThrow(candidateParam, request.params);
    const t = await mineFor(request, slug);
    const body = parseOrThrow(scholarshipPayVerifySchema, request.body);
    return { candidates: await scholarship.payVerify(t, id, body) };
  });

  app.post('/public/scholarships/:slug/candidates/:id/pay/test', async (request) => {
    const { slug, id } = parseOrThrow(candidateParam, request.params);
    const t = await mineFor(request, slug);
    return { candidates: await scholarship.payTest(t, id) };
  });

  app.post('/public/scholarships/:slug/candidates/:id/start', async (request) => {
    const { slug, id } = parseOrThrow(candidateParam, request.params);
    const t = await mineFor(request, slug);
    return scholarship.start(t, id);
  });

  app.get('/public/scholarships/:slug/candidates/:id/attempt', async (request) => {
    const { slug, id } = parseOrThrow(candidateParam, request.params);
    const t = await mineFor(request, slug);
    return scholarship.attempt(t, id);
  });

  app.put('/public/scholarships/:slug/candidates/:id/answers', async (request) => {
    const { slug, id } = parseOrThrow(candidateParam, request.params);
    const t = await mineFor(request, slug);
    const body = parseOrThrow(candidateAnswersBodySchema, request.body);
    return scholarship.saveAnswers(t, id, body);
  });

  app.post('/public/scholarships/:slug/candidates/:id/submit', async (request) => {
    const { slug, id } = parseOrThrow(candidateParam, request.params);
    const t = await mineFor(request, slug);
    return scholarship.submit(t, id);
  });
}
