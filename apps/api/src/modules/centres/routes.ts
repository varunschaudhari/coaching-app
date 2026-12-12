import {
  centreOverviewQuerySchema,
  idParamSchema,
  isStaffRole,
  staffCentresBodySchema,
} from '@coaching/types';
import type { FastifyInstance } from 'fastify';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, forbidden, who } from '../../http';
import type { CentresService } from './service';

export function registerCentresRoutes(app: FastifyInstance, s: Services, centres: CentresService) {
  /** The centres the signed-in staff member can switch between. */
  app.get('/me/centres', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    if (!isStaffRole(me.role)) forbidden();
    return centres.mine(me);
  });

  app.get(
    '/centres/overview',
    { preHandler: requirePermission('reports.view') },
    async (request) => {
      const q = parseOrThrow(centreOverviewQuerySchema, request.query);
      return centres.overview(await centres.allowed(actor(request)), q.month);
    },
  );

  const staff = requirePermission('staff.manage');

  app.get('/users/:id/centres', { preHandler: staff }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return centres.assignments(id);
  });

  app.put('/users/:id/centres', { preHandler: staff }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(staffCentresBodySchema, request.body);
    const out = await centres.assign(id, body.centreIds);
    await s.audit.log({
      ...who(request),
      action: 'staff.centres',
      entity: 'user',
      entityId: id,
      summary: out.centreIds.length
        ? `Tied staff member ${id} to ${out.centreIds.length} centre(s)`
        : `Let staff member ${id} see every centre`,
      data: out,
    });
    return out;
  });
}
