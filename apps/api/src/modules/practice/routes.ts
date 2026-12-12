import {
  IMPORT_TEMPLATE,
  idParamSchema,
  importBodySchema,
  paperBlueprintSchema,
  practiceAnswerSchema,
  practiceStartSchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, can, who } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import { checkStudentAccess } from '../attendance/routes';
import type { AttendanceService } from '../attendance/service';
import type { PracticeService } from './service';

const manage = requirePermission('tests.manage');

export function registerPracticeRoutes(
  app: FastifyInstance,
  s: Services,
  practice: PracticeService,
  attendance: AttendanceService,
  admissions: AdmissionsService,
) {
  const staff = (request: FastifyRequest) => {
    const me = actor(request);
    return { id: me.id, role: me.role, canManage: can(request, 'batches.manage') };
  };

  // ---------------- Paper generator and import ----------------

  app.post('/papers/generate', { preHandler: manage }, async (request) =>
    practice.generate(parseOrThrow(paperBlueprintSchema, request.body)),
  );

  app.get('/questions/sources', { preHandler: manage }, async () => ({
    items: await practice.sources(),
  }));

  app.get('/questions/import-template.csv', { preHandler: manage }, async (_request, reply) => {
    reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', 'attachment; filename="question-import-template.csv"');
    return `\uFEFF${IMPORT_TEMPLATE}\n`;
  });

  app.post('/questions/import', { preHandler: manage }, async (request) => {
    const body = parseOrThrow(importBodySchema, request.body);
    const me = actor(request);
    const result = await practice.import(body.csv, body.dryRun, me.id);
    if (result.created) {
      await s.audit.log({
        ...who(request),
        action: 'question.import',
        entity: 'question',
        entityId: 0,
        summary: `Imported ${result.created} questions`,
      });
    }
    return result;
  });

  // ---------------- Chapter analytics ----------------

  app.get('/students/:id/chapters', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await checkStudentAccess(request, s, attendance, admissions, id);
    return practice.studentChapters(id);
  });

  app.get('/batches/:id/chapters', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return practice.batchChapters(id, staff(request));
  });

  // ---------------- Practice ----------------

  app.get('/me/practice', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return practice.mine(me.id, me.role);
  });

  app.post('/me/practice', { preHandler: requireAuth }, async (request, reply) => {
    const me = actor(request);
    const set = await practice.start(
      me.id,
      me.role,
      parseOrThrow(practiceStartSchema, request.body),
    );
    reply.code(201);
    return set;
  });

  app.get('/practice/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const me = actor(request);
    return practice.get(id, me.id, me.role);
  });

  app.post('/practice/:id/answer', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(practiceAnswerSchema, request.body);
    const me = actor(request);
    return practice.answer(id, me.id, me.role, body.questionId, body.answer);
  });
}
