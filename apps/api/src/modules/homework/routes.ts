import {
  checkHomeworkBodySchema,
  homeworkBodySchema,
  homeworkQuerySchema,
  idParamSchema,
  isStaffRole,
  noticeBodySchema,
  submitHomeworkBodySchema,
  syllabusMarkBodySchema,
  type Role,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, can, forbidden, who } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { NoticesService } from './notices';
import type { Assigner, HomeworkService } from './service';
import type { SyllabusService } from './syllabus';

const manageHw = requirePermission('homework.manage');
const sendNotices = requirePermission('notices.send');

function assigner(request: FastifyRequest): Assigner {
  const me = actor(request);
  return { id: me.id, role: me.role, canManage: can(request, 'batches.manage') };
}

export function registerHomeworkRoutes(
  app: FastifyInstance,
  s: Services,
  hw: HomeworkService,
  syllabus: SyllabusService,
  notices: NoticesService,
  admissions: AdmissionsService,
) {
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    entityId: number,
    summary: string,
  ) => s.audit.log({ ...who(request), action, entity, entityId: String(entityId), summary });

  // ---------------- Homework ----------------

  app.get('/homework', { preHandler: manageHw }, async (request) => {
    const q = parseOrThrow(homeworkQuerySchema, request.query);
    return { items: await hw.list(q, assigner(request)) };
  });

  app.post('/homework', { preHandler: manageHw }, async (request, reply) => {
    const body = parseOrThrow(homeworkBodySchema, request.body);
    const h = await hw.save(body, assigner(request));
    await audit(
      request,
      'homework.create',
      'homework',
      h.id,
      `Homework ${h.title} due ${h.dueDate}`,
    );
    reply.code(201);
    return h;
  });

  app.get('/homework/:id', { preHandler: manageHw }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await hw.checkAccess(await hw.owner(id), assigner(request));
    return hw.get(id);
  });

  app.put('/homework/:id', { preHandler: manageHw }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(homeworkBodySchema, request.body);
    const h = await hw.save(body, assigner(request), id);
    await audit(request, 'homework.update', 'homework', id, `Homework ${h.title} changed`);
    return h;
  });

  app.delete('/homework/:id', { preHandler: manageHw }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const h = await hw.remove(id, assigner(request));
    await audit(request, 'homework.delete', 'homework', id, `Homework ${h.title} deleted`);
    reply.code(204);
  });

  app.post('/homework/:id/check', { preHandler: manageHw }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(checkHomeworkBodySchema, request.body);
    const h = await hw.check(id, body, assigner(request));
    await audit(
      request,
      'homework.check',
      'homework',
      id,
      `Checked ${body.entries.length} submissions of ${h.title}`,
    );
    return h;
  });

  app.get('/me/homework', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return hw.mine(me.id, me.role);
  });

  app.post('/homework/:id/submit', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(submitHomeworkBodySchema, request.body);
    const me = actor(request);
    return hw.submit(id, body, { id: me.id, role: me.role });
  });

  // ---------------- Syllabus ----------------

  app.get('/syllabus', { preHandler: requirePermission('timetable.read') }, async (request) => {
    const me = actor(request);
    if (!isStaffRole(me.role as Role)) forbidden();
    return { items: await syllabus.overview(assigner(request)) };
  });

  app.get('/batches/:id/syllabus', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const me = actor(request);
    if (isStaffRole(me.role as Role)) {
      await syllabus.checkBatch(id, assigner(request));
    } else {
      const mine = await admissions.myBatchIds(me.id, me.role);
      if (!mine.includes(id)) forbidden();
    }
    return syllabus.progress(id);
  });

  app.post(
    '/syllabus/mark',
    { preHandler: requirePermission('attendance.mark') },
    async (request) => {
      const body = parseOrThrow(syllabusMarkBodySchema, request.body);
      const res = await syllabus.mark(body, assigner(request));
      await audit(
        request,
        body.covered ? 'syllabus.cover' : 'syllabus.uncover',
        'batch',
        body.batchId,
        `${body.covered ? 'Covered' : 'Uncovered'} ${body.topicIds.length} topics`,
      );
      return { ...res, progress: await syllabus.progress(body.batchId) };
    },
  );

  // ---------------- Notices ----------------

  app.get('/notices', { preHandler: sendNotices }, async () => ({ items: await notices.list() }));

  app.post('/notices/preview', { preHandler: sendNotices }, async (request) => {
    const body = parseOrThrow(noticeBodySchema, request.body);
    return { recipients: (await notices.recipients(body)).length };
  });

  app.post('/notices', { preHandler: sendNotices }, async (request, reply) => {
    const body = parseOrThrow(noticeBodySchema, request.body);
    const n = await notices.send(body, actor(request).id);
    await audit(
      request,
      'notice.send',
      'notice',
      n.id,
      `Notice "${n.title}" sent to ${n.recipients} people`,
    );
    reply.code(201);
    return n;
  });

  app.post('/notices/:id/pin', { preHandler: sendNotices }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { pinned } = parseOrThrow(z.object({ pinned: z.boolean() }), request.body);
    return notices.setPinned(id, pinned);
  });

  app.delete('/notices/:id', { preHandler: sendNotices }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const n = await notices.remove(id, actor(request).id);
    await audit(request, 'notice.delete', 'notice', id, `Notice "${n.title}" taken down`);
    reply.code(204);
  });

  app.get('/me/notices', { preHandler: requireAuth }, async (request) =>
    notices.mine(actor(request).id),
  );

  app.post('/me/notices/:id/read', { preHandler: requireAuth }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await notices.markRead(id, actor(request).id);
    reply.code(204);
  });
}
