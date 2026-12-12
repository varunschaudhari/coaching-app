import {
  idParamSchema,
  marksBodySchema,
  questionBodySchema,
  questionQuerySchema,
  reportCardQuerySchema,
  saveAnswersBodySchema,
  testBodySchema,
  testQuerySchema,
} from '@coaching/types';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { parseOrThrow } from '../../errors';
import { actor, can, who } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import { checkStudentAccess } from '../attendance/routes';
import type { AttendanceService } from '../attendance/service';
import type { Examiner, ExamsService } from './service';

const manage = requirePermission('tests.manage');

function csv(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function registerExamsRoutes(
  app: FastifyInstance,
  s: Services,
  exams: ExamsService,
  attendance: AttendanceService,
  admissions: AdmissionsService,
) {
  const examiner = (request: FastifyRequest): Examiner => {
    const me = actor(request);
    return { id: me.id, role: me.role, canManage: can(request, 'batches.manage') };
  };
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    entityId: number,
    summary: string,
  ) => s.audit.log({ ...who(request), action, entity, entityId, summary });

  // ---------------- Question bank ----------------

  app.get('/questions', { preHandler: manage }, async (request) =>
    exams.listQuestions(parseOrThrow(questionQuerySchema, request.query)),
  );

  app.get('/questions/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return exams.getQuestion(id);
  });

  app.post('/questions', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(questionBodySchema, request.body);
    const q = await exams.saveQuestion(body, actor(request).id);
    await audit(request, 'question.create', 'question', q.id, `${q.subjectName} question added`);
    reply.code(201);
    return q;
  });

  app.put('/questions/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(questionBodySchema, request.body);
    const q = await exams.saveQuestion(body, actor(request).id, id);
    await audit(request, 'question.update', 'question', id, `${q.subjectName} question changed`);
    return q;
  });

  app.post('/questions/:id/active', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { active } = parseOrThrow(z.object({ active: z.boolean() }), request.body);
    return exams.setQuestionActive(id, active);
  });

  // ---------------- Tests ----------------

  app.get('/tests', { preHandler: manage }, async (request) => {
    const q = parseOrThrow(testQuerySchema, request.query);
    return { items: await exams.listTests(q, examiner(request)) };
  });

  app.post('/tests', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(testBodySchema, request.body);
    const t = await exams.saveTest(body, examiner(request));
    await audit(request, 'test.create', 'test', t.id, `Test ${t.name} on ${t.date}`);
    reply.code(201);
    return t;
  });

  app.get('/tests/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await exams.checkAccess(await exams.testOwner(id), examiner(request));
    return exams.getTest(id);
  });

  app.put('/tests/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(testBodySchema, request.body);
    const t = await exams.saveTest(body, examiner(request), id);
    await audit(request, 'test.update', 'test', id, `Test ${t.name} changed`);
    return t;
  });

  app.delete('/tests/:id', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const t = await exams.deleteTest(id, examiner(request));
    await audit(request, 'test.delete', 'test', id, `Test ${t.name} deleted`);
    reply.code(204);
  });

  app.post('/tests/:id/schedule', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const t = await exams.schedule(id, examiner(request));
    await audit(request, 'test.schedule', 'test', id, `Test ${t.name} scheduled for ${t.date}`);
    return t;
  });

  app.get('/tests/:id/marks', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return exams.marksSheet(id, examiner(request));
  });

  app.put('/tests/:id/marks', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(marksBodySchema, request.body);
    const sheet = await exams.saveMarks(id, body, examiner(request));
    await audit(
      request,
      'test.marks',
      'test',
      id,
      `Marks entered for ${body.entries.length} students in ${sheet.test.name}`,
    );
    return sheet;
  });

  app.post('/tests/:id/publish', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const opts = parseOrThrow(
      z.object({ markMissingAbsent: z.boolean().default(false) }),
      request.body ?? {},
    );
    const res = await exams.publish(id, examiner(request), opts);
    await audit(request, 'test.publish', 'test', id, `Results of ${res.test.name} published`);
    return res;
  });

  app.post('/tests/:id/unpublish', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const t = await exams.unpublish(id, examiner(request));
    await audit(request, 'test.unpublish', 'test', id, `Results of ${t.name} taken back`);
    return t;
  });

  app.get('/tests/:id/results', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return exams.results(id, examiner(request));
  });

  app.get('/tests/:id/results.csv', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const r = await exams.results(id, examiner(request));
    const subs = r.test.subjects;
    const lines = [
      [
        'Rank',
        'Student',
        'Admission no.',
        'Batch',
        ...subs.map((x) => `${x.subjectName} (${x.maxMarks})`),
        `Total (${r.test.maxMarks})`,
        'Percent',
      ],
      ...r.rows.map((x) => [
        x.absent ? 'Absent' : (x.rank ?? ''),
        x.name,
        x.admissionNo,
        x.batchName,
        ...subs.map((sub) => x.subjects[sub.subjectId]?.marks ?? ''),
        x.total ?? '',
        x.percent ?? '',
      ]),
    ].map((row) => row.map(csv).join(','));
    reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header(
        'content-disposition',
        `attachment; filename="results-${r.test.name.replace(/[^\w-]+/g, '-')}-${r.test.date}.csv"`,
      );
    return `\uFEFF${lines.join('\r\n')}\r\n`;
  });

  // ---------------- Students and families ----------------

  app.get('/me/tests', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return exams.mine(me.id, me.role);
  });

  app.post('/tests/:id/attempt', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return exams.startAttempt(id, actor(request).id);
  });

  app.get('/attempts/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return exams.getAttempt(id, actor(request).id);
  });

  app.put('/attempts/:id/answers', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(saveAnswersBodySchema, request.body);
    return exams.saveAnswers(id, actor(request).id, body);
  });

  app.post('/attempts/:id/submit', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return exams.submit(id, actor(request).id);
  });

  app.get('/students/:id/tests', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await checkStudentAccess(request, s, attendance, admissions, id);
    return { items: await exams.studentResults(id) };
  });

  app.get('/students/:id/report-card', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const q = parseOrThrow(reportCardQuerySchema, request.query);
    await checkStudentAccess(request, s, attendance, admissions, id);
    return exams.reportCard(id, q.from, q.to);
  });
}
