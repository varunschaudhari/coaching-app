import {
  idParamSchema,
  ptmBlockBodySchema,
  ptmBookBodySchema,
  ptmCancelBodySchema,
  ptmEventBodySchema,
  ptmListQuerySchema,
  ptmOutcomeBodySchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, can, forbidden, who } from '../../http';
import type { PtmActor, PtmService } from './service';

const manage = requirePermission('ptm.manage');

export function registerPtmRoutes(app: FastifyInstance, s: Services, ptm: PtmService) {
  const ptmActor = (request: FastifyRequest): PtmActor => {
    const me = actor(request);
    return { id: me.id, role: me.role, canManage: can(request, 'ptm.manage') };
  };

  // ---------------- Office ----------------

  app.get('/ptm/events', { preHandler: manage }, async (request) => {
    const { scope } = parseOrThrow(ptmListQuerySchema, request.query);
    return ptm.list(scope);
  });

  /** The office, or a teacher who takes part, sees every slot. */
  app.get('/ptm/events/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const me = ptmActor(request);
    if (!me.canManage && !(me.role === 'teacher' && (await ptm.isTeacherIn(id, me.id))))
      forbidden();
    return ptm.detail(id);
  });

  app.post('/ptm/events', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(ptmEventBodySchema, request.body);
    const event = await ptm.create(body, actor(request).id);
    await s.audit.log({
      ...who(request),
      action: 'ptm.create',
      entity: 'ptm_event',
      entityId: event.id,
      summary: `Set up ${event.title} on ${event.date}`,
    });
    return reply.code(201).send(event);
  });

  app.put('/ptm/events/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(ptmEventBodySchema, request.body);
    const event = await ptm.update(id, body);
    await s.audit.log({
      ...who(request),
      action: 'ptm.update',
      entity: 'ptm_event',
      entityId: id,
      summary: `Changed ${event.title}`,
    });
    return event;
  });

  app.post('/ptm/events/:id/publish', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const res = await ptm.publish(id);
    await s.audit.log({
      ...who(request),
      action: 'ptm.publish',
      entity: 'ptm_event',
      entityId: id,
      summary: `Opened booking for ${res.event.title}, ${res.notified} people told`,
    });
    return res;
  });

  app.post('/ptm/events/:id/cancel', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { reason } = parseOrThrow(ptmCancelBodySchema, request.body ?? {});
    const event = await ptm.cancel(id, reason);
    await s.audit.log({
      ...who(request),
      action: 'ptm.cancel',
      entity: 'ptm_event',
      entityId: id,
      summary: `Cancelled ${event.title}`,
    });
    return event;
  });

  app.put('/ptm/slots/:id/block', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { blocked } = parseOrThrow(ptmBlockBodySchema, request.body);
    return ptm.setBlocked(id, blocked, ptmActor(request));
  });

  app.post('/ptm/slots/:id/release', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const slot = await ptm.cancelBooking(id, ptmActor(request));
    await s.audit.log({
      ...who(request),
      action: 'ptm.booking_cancel',
      entity: 'ptm_slot',
      entityId: id,
      summary: `Freed ${slot.teacherName}'s ${slot.startTime} slot`,
    });
    return slot;
  });

  // ---------------- Teachers ----------------

  app.get('/me/ptm/schedule', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    if (me.role !== 'teacher') forbidden('Only teachers have a meeting schedule.');
    return ptm.teacherSchedule(me.id);
  });

  app.put('/ptm/slots/:id/outcome', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(ptmOutcomeBodySchema, request.body);
    return ptm.recordOutcome(id, body, ptmActor(request));
  });

  // ---------------- Families ----------------

  app.get('/me/ptm', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return ptm.familyEvents(me.id, me.role);
  });

  app.post('/me/ptm/bookings', { preHandler: requireAuth }, async (request, reply) => {
    const { slotId, studentId, note } = parseOrThrow(ptmBookBodySchema, request.body);
    const slot = await ptm.book(actor(request), slotId, studentId, note);
    return reply.code(201).send(slot);
  });
}
