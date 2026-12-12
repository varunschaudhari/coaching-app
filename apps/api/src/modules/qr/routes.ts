import {
  closeQrBodySchema,
  idParamSchema,
  openQrBodySchema,
  qrScanBodySchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, can, who } from '../../http';
import type { Marker } from '../attendance/service';
import type { QrAttendanceService } from './service';

const markPerm = requirePermission('attendance.mark');

export function registerQrRoutes(app: FastifyInstance, s: Services, qr: QrAttendanceService) {
  const marker = (request: FastifyRequest): Marker => {
    const me = actor(request);
    return { id: me.id, role: me.role, canManage: can(request, 'batches.manage') };
  };

  app.get('/attendance/sessions/:id/qr', { preHandler: markPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return qr.state(id, marker(request));
  });

  app.post('/attendance/sessions/:id/qr', { preHandler: markPerm }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { minutes } = parseOrThrow(openQrBodySchema, request.body ?? {});
    const state = await qr.open(id, minutes, marker(request));
    await s.audit.log({
      ...who(request),
      action: 'attendance.qr_open',
      entity: 'class_session',
      entityId: id,
      summary: 'Opened QR attendance',
    });
    return reply.code(201).send(state);
  });

  app.post('/attendance/sessions/:id/qr/close', { preHandler: markPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { markAbsent } = parseOrThrow(closeQrBodySchema, request.body ?? {});
    const res = await qr.close(id, markAbsent, marker(request));
    await s.audit.log({
      ...who(request),
      action: 'attendance.qr_close',
      entity: 'class_session',
      entityId: id,
      summary: markAbsent
        ? `Closed QR attendance, ${res.markedAbsent} marked absent`
        : 'Closed QR attendance',
    });
    return res;
  });

  app.post('/me/qr-attendance', { preHandler: requireAuth }, async (request) => {
    const { text, deviceId } = parseOrThrow(qrScanBodySchema, request.body);
    return qr.scan(actor(request), text, deviceId);
  });
}
