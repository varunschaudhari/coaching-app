import {
  addDays,
  idParamSchema,
  joinLiveBodySchema,
  liveLinkBodySchema,
  liveQuerySchema,
  liveRecordingBodySchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, badRequest, can, who } from '../../http';
import type { Assigner } from '../homework/service';
import type { LiveService } from './service';

/** Staff who run classes: teachers, the front desk and the owner. */
const staff = requirePermission('attendance.mark');

function assigner(request: FastifyRequest): Assigner {
  const me = actor(request);
  return { id: me.id, role: me.role, canManage: can(request, 'batches.manage') };
}

export function registerLiveRoutes(app: FastifyInstance, s: Services, live: LiveService) {
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    id: number,
    summary: string,
  ) => s.audit.log({ ...who(request), action, entity, entityId: String(id), summary });

  // A weekly link, on a timetable slot: every class of the slot uses it.
  app.get('/timetable/slots/:id/live', { preHandler: staff }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return { link: await live.slotLink(id, assigner(request)) };
  });

  app.put('/timetable/slots/:id/live', { preHandler: staff }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(liveLinkBodySchema, request.body);
    const link = await live.setSlotLink(id, body, assigner(request));
    await audit(
      request,
      'live.slot.set',
      'timetable_slot',
      id,
      `Set the weekly ${link.provider} link`,
    );
    return { link };
  });

  app.delete('/timetable/slots/:id/live', { preHandler: staff }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await live.removeSlotLink(id, assigner(request));
    await audit(request, 'live.slot.remove', 'timetable_slot', id, 'Removed the weekly link');
    return reply.code(204).send();
  });

  // One class: a link for this day only, its join report and its recording.
  app.get('/sessions/:id/live', { preHandler: staff }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return live.detail(id, assigner(request));
  });

  app.put('/sessions/:id/live', { preHandler: staff }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(liveLinkBodySchema, request.body);
    const link = await live.setSessionLink(id, body, assigner(request));
    await audit(request, 'live.session.set', 'class_session', id, `Set a ${link.provider} link`);
    return { link };
  });

  app.delete('/sessions/:id/live', { preHandler: staff }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await live.removeSessionLink(id, assigner(request));
    await audit(request, 'live.session.remove', 'class_session', id, 'Removed the class link');
    return reply.code(204).send();
  });

  app.post('/sessions/:id/live/recording', { preHandler: staff }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(liveRecordingBodySchema, request.body);
    const out = await live.addRecording(id, body, assigner(request));
    await audit(request, 'live.recording', 'class_session', id, 'Shared the class recording');
    return reply.code(201).send(out);
  });

  // Students, parents and the class's teacher get the link here; students' taps are logged.
  app.post('/sessions/:id/live/join', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(joinLiveBodySchema, request.body ?? {});
    const me = actor(request);
    return live.join(
      id,
      { id: me.id, role: me.role, canManage: can(request, 'batches.manage') },
      body.studentId,
    );
  });

  app.get('/live', { preHandler: staff }, async (request) => {
    const q = parseOrThrow(liveQuerySchema, request.query);
    if (q.to < q.from) badRequest('"to" must be on or after "from"');
    if (q.to > addDays(q.from, 62)) badRequest('Ask for 62 days at most.');
    return { items: await live.list(q, assigner(request)) };
  });
}
