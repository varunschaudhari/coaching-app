import {
  askDoubtBodySchema,
  assignDoubtBodySchema,
  doubtQuerySchema,
  doubtReplyBodySchema,
  idParamSchema,
  isStaffRole,
  materialBodySchema,
  materialQuerySchema,
  playQuerySchema,
  similarDoubtsBodySchema,
  type Role,
  type VideoPlayback,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, badRequest, can, forbidden, who } from '../../http';
import type { Assigner } from '../homework/service';
import type { DoubtsService } from './doubts';
import { playerUrl, registerPlayerRoutes } from './player';
import type { LibraryService } from './service';

const manageMaterials = requirePermission('materials.manage');
const answerDoubts = requirePermission('doubts.answer');

function assigner(request: FastifyRequest): Assigner {
  const me = actor(request);
  return { id: me.id, role: me.role, canManage: can(request, 'batches.manage') };
}

const isStaff = (request: FastifyRequest) => isStaffRole(actor(request).role as Role);

export function registerLibraryRoutes(
  app: FastifyInstance,
  s: Services,
  library: LibraryService,
  doubts: DoubtsService,
) {
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    entityId: number,
    summary: string,
  ) => s.audit.log({ ...who(request), action, entity, entityId: String(entityId), summary });

  registerPlayerRoutes(app, s, library);

  // ---------------- Study material ----------------

  app.get('/materials', { preHandler: manageMaterials }, async (request) => {
    const q = parseOrThrow(materialQuerySchema, request.query);
    return { items: await library.list(q, assigner(request)) };
  });

  app.post('/materials', { preHandler: manageMaterials }, async (request, reply) => {
    const body = parseOrThrow(materialBodySchema, request.body);
    const m = await library.save(body, assigner(request));
    await audit(request, 'material.create', 'material', m.id, `Shared ${m.kind} "${m.title}"`);
    reply.code(201);
    return m;
  });

  app.get('/materials/:id', { preHandler: manageMaterials }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await library.checkAccess(await library.row(id), assigner(request));
    return library.get(id);
  });

  app.put('/materials/:id', { preHandler: manageMaterials }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(materialBodySchema, request.body);
    const m = await library.save(body, assigner(request), id);
    await audit(request, 'material.update', 'material', id, `Changed "${m.title}"`);
    return m;
  });

  app.delete('/materials/:id', { preHandler: manageMaterials }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const m = await library.remove(id, assigner(request));
    await audit(request, 'material.delete', 'material', id, `Removed "${m.title}"`);
    reply.code(204);
  });

  app.get('/materials/:id/views', { preHandler: manageMaterials }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await library.checkAccess(await library.row(id), assigner(request));
    return library.views(id);
  });

  app.get('/me/library', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return library.mine(me.id, me.role);
  });

  /** A player link for a recorded lecture: a preview for staff, tracked for families. */
  app.get('/materials/:id/play', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const q = parseOrThrow(playQuerySchema, request.query);
    const me = actor(request);
    let studentId: number | null = null;
    let material;
    if (isStaff(request)) {
      if (!can(request, 'materials.manage')) forbidden();
      material = await library.row(id);
      await library.checkAccess(material, assigner(request));
    } else {
      const r = await library.familyStudentFor(id, { id: me.id, role: me.role }, q.studentId);
      material = r.material;
      studentId = r.studentId;
    }
    if (material.kind !== 'video') badRequest('This is not a recorded lecture.');
    const link = playerUrl(s, { materialId: id, userId: me.id, studentId });
    const progress = await library.progressFor(id, studentId);
    const out: VideoPlayback = {
      playerUrl: link.playerUrl,
      expiresAt: link.expiresAt.toISOString(),
      startAt: progress?.positionSeconds ?? 0,
    };
    return out;
  });

  // ---------------- Doubts ----------------

  app.get('/doubts', { preHandler: answerDoubts }, async (request) => {
    const q = parseOrThrow(doubtQuerySchema, request.query);
    return { items: await doubts.list(q, assigner(request)) };
  });

  app.get('/doubts/stats', { preHandler: answerDoubts }, async (request) => {
    if (!can(request, 'reports.view')) forbidden();
    return doubts.stats();
  });

  app.get('/me/doubts', { preHandler: requireAuth }, async (request) =>
    doubts.mine(actor(request)),
  );

  app.post('/doubts/similar', { preHandler: requireAuth }, async (request) => {
    const body = parseOrThrow(similarDoubtsBodySchema, request.body);
    return { items: await doubts.similar(body) };
  });

  app.post('/doubts', { preHandler: requireAuth }, async (request, reply) => {
    const body = parseOrThrow(askDoubtBodySchema, request.body);
    const d = await doubts.ask({ ...body, chapterId: body.chapterId ?? null }, actor(request));
    reply.code(201);
    return d;
  });

  app.get('/doubts/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    if (isStaff(request)) {
      if (!can(request, 'doubts.answer')) forbidden();
      await doubts.checkStaff(id, assigner(request));
    } else {
      await doubts.checkFamily(id, actor(request));
    }
    const d = await doubts.get(id);
    if (!isStaff(request)) return d;
    return { ...d, similar: await doubts.similar(d, id) };
  });

  app.post('/doubts/:id/reply', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(doubtReplyBodySchema, request.body);
    const staff = isStaff(request);
    if (staff && !can(request, 'doubts.answer')) forbidden();
    return doubts.reply(id, body, actor(request), staff ? assigner(request) : null);
  });

  app.post('/doubts/:id/resolve', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const staff = isStaff(request);
    if (staff && !can(request, 'doubts.answer')) forbidden();
    return doubts.resolve(id, actor(request), staff ? assigner(request) : null);
  });

  app.post('/doubts/:id/assign', { preHandler: answerDoubts }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    if (!assigner(request).canManage) forbidden();
    const { teacherId } = parseOrThrow(assignDoubtBodySchema, request.body);
    const d = await doubts.assign(id, teacherId);
    await audit(
      request,
      'doubt.assign',
      'doubt',
      id,
      teacherId ? `Doubt given to ${d.assignedToName}` : 'Doubt given back to the batch',
    );
    return d;
  });

  app.delete('/doubts/:id', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    if (isStaff(request)) forbidden();
    await doubts.withdraw(id, actor(request));
    reply.code(204);
  });
}
