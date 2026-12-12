import {
  addDays,
  hideNameBodySchema,
  idParamSchema,
  istDate,
  leaderboardQuerySchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, can, forbidden, who } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import { checkStudentAccess } from '../attendance/routes';
import type { AttendanceService } from '../attendance/service';
import type { EngagementService, Viewer } from './service';

const studentQuery = z.object({ studentId: z.coerce.number().int().positive().optional() });
const syncBody = z.object({ full: z.boolean().optional() }).default({});

export function registerEngagementRoutes(
  app: FastifyInstance,
  s: Services,
  engagement: EngagementService,
  admissions: AdmissionsService,
  attendance: AttendanceService,
) {
  /** Staff and the batch's own teachers see the full board; families see the top 10. */
  const viewerFor = async (request: FastifyRequest, batchId: number): Promise<Viewer> => {
    if (can(request, 'users.read')) return { staff: true };
    const me = actor(request);
    if (me.role === 'teacher') {
      if (!(await attendance.teacherBatchIds(me.id)).includes(batchId)) forbidden();
      return { staff: true };
    }
    if (!(await admissions.myBatchIds(me.id, me.role)).includes(batchId)) forbidden();
    return { staff: false, studentIds: await admissions.myStudentIds(me.id, me.role) };
  };

  app.get('/leaderboards', { preHandler: requireAuth }, async (request) => {
    const q = parseOrThrow(leaderboardQuerySchema, request.query);
    const viewer = await viewerFor(request, q.batchId);
    await engagement.quickSync();
    return engagement.board(q.batchId, q.scope, q.week, viewer);
  });

  app.get('/me/engagement', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    const q = parseOrThrow(studentQuery, request.query);
    const mine = await admissions.myStudentIds(me.id, me.role);
    const id = q.studentId ?? mine[0];
    if (!id || !mine.includes(id)) forbidden('No student is linked to this account.');
    await engagement.quickSync();
    return engagement.student(id, { staff: false, studentIds: mine });
  });

  app.get('/students/:id/engagement', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await checkStudentAccess(request, s, attendance, admissions, id);
    await engagement.quickSync();
    const staff = can(request, 'users.read') || actor(request).role === 'teacher';
    return engagement.student(id, staff ? { staff: true } : { staff: false, studentIds: [id] });
  });

  // A parent (or the office) can keep a child's name off the boards other students see.
  app.put('/students/:id/leaderboard', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { hideName } = parseOrThrow(hideNameBodySchema, request.body);
    const me = actor(request);
    const staff = can(request, 'admissions.manage');
    if (!staff) {
      if (me.role !== 'parent' || !(await admissions.myStudentIds(me.id, me.role)).includes(id))
        forbidden('Only a parent or the office can change this.');
    }
    await engagement.setHideName(id, hideName, me.id);
    await s.audit.log({
      ...who(request),
      action: hideName ? 'leaderboard.hide' : 'leaderboard.show',
      entity: 'student',
      entityId: id,
      summary: hideName ? 'Name hidden on leaderboards' : 'Name shown on leaderboards',
    });
    return { ok: true, hideName };
  });

  app.get('/engagement/badges', { preHandler: requirePermission('users.read') }, async () => ({
    items: await engagement.recentBadges(),
  }));

  app.post(
    '/engagement/sync',
    { preHandler: requirePermission('settings.manage') },
    async (request) => {
      const { full } = parseOrThrow(syncBody, request.body ?? {});
      const res = await engagement.sync(full ? '2000-01-01' : addDays(istDate(s.now()), -30));
      const badges = await engagement.awardBadges();
      return { ...res, badges };
    },
  );
}
