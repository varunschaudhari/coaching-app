import { centreScopeQuerySchema, REPORT_KEYS, REPORTS, reportQuerySchema } from '@coaching/types';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, forbidden, who } from '../../http';
import type { CentresService } from '../centres/service';
import type { ReportsService } from './reports';
import type { DashboardService } from './service';

const keyParam = z.object({ key: z.enum(REPORT_KEYS) });
const PREVIEW_ROWS = 50;

export function registerDashboardRoutes(
  app: FastifyInstance,
  s: Services,
  dashboard: DashboardService,
  reports: ReportsService,
  centres: CentresService,
) {
  app.get('/dashboard', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    const permissions = request.auth?.permissions ?? [];
    if (me.role === 'student' || me.role === 'parent') forbidden();
    const { centreId } = parseOrThrow(centreScopeQuerySchema, request.query);
    const scope = await centres.scope(me, centreId);
    return dashboard.summary({ id: me.id, role: me.role, permissions }, scope);
  });

  const view = requirePermission('reports.view');

  app.get('/reports', { preHandler: view }, async () => ({ items: REPORTS }));

  /** The first rows of each sheet, for the preview on the reports screen. */
  app.get('/reports/:key', { preHandler: view }, async (request) => {
    const { key } = parseOrThrow(keyParam, request.params);
    const q = parseOrThrow(reportQuerySchema, request.query);
    const { title, sheets } = await reports.sheets(key, q);
    return {
      title,
      sheets: sheets.map((sh) => ({
        name: sh.name,
        columns: sh.columns,
        rows: sh.rows.slice(0, PREVIEW_ROWS),
        total: sh.rows.length,
      })),
    };
  });

  app.get('/reports/:key/download', { preHandler: view }, async (request, reply) => {
    const { key } = parseOrThrow(keyParam, request.params);
    const q = parseOrThrow(reportQuerySchema, request.query);
    const { buffer, fileName } = await reports.workbook(key, q);
    await s.audit.log({
      ...who(request),
      action: 'report.download',
      entity: 'report',
      entityId: key,
      summary: `Downloaded the ${key} report`,
      data: q,
    });
    return reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', `attachment; filename="${fileName}"`)
      .header('cache-control', 'private, no-store')
      .send(buffer);
  });
}
