import {
  ATTENDANCE_LABELS,
  attendanceOverviewQuerySchema,
  attendanceReportQuerySchema,
  idParamSchema,
  markAttendanceBodySchema,
  studentAttendanceQuerySchema,
} from '@coaching/types';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import { enrollments } from '../../db/schema';
import { parseOrThrow } from '../../errors';
import { actor, badRequest, can, forbidden, who } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService, Marker } from './service';

const markPerm = requirePermission('attendance.mark');

/** CSV cell: quoted, with formula characters neutralised so spreadsheets don't run them. */
function csv(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

/**
 * Who may see one student's records: staff with users.read see anyone, teachers the students
 * in batches they teach, and students and parents only their own.
 */
export async function checkStudentAccess(
  request: FastifyRequest,
  s: Services,
  attendance: AttendanceService,
  admissions: AdmissionsService,
  studentId: number,
) {
  if (can(request, 'users.read')) return;
  const me = actor(request);
  if (me.role === 'teacher') {
    const batchIds = await attendance.teacherBatchIds(me.id);
    const [row] = batchIds.length
      ? await s.db
          .select({ n: sql<number>`count(*)` })
          .from(enrollments)
          .where(
            and(
              eq(enrollments.studentId, studentId),
              sql`${enrollments.batchId} in (${sql.join(batchIds, sql`, `)})`,
            ),
          )
      : [{ n: 0 }];
    if (!Number(row?.n)) forbidden();
  } else if (!(await admissions.myStudentIds(me.id, me.role)).includes(studentId)) {
    forbidden();
  }
}

export function registerAttendanceRoutes(
  app: FastifyInstance,
  s: Services,
  attendance: AttendanceService,
  admissions: AdmissionsService,
) {
  const marker = (request: FastifyRequest): Marker => {
    const me = actor(request);
    return { id: me.id, role: me.role, canManage: can(request, 'batches.manage') };
  };

  app.get('/attendance/sessions/:id', { preHandler: markPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return attendance.getSession(id, marker(request));
  });

  app.put('/attendance/sessions/:id', { preHandler: markPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(markAttendanceBodySchema, request.body);
    const { alerted } = await attendance.mark(id, body, marker(request));
    const sheet = await attendance.getSession(id, marker(request));
    const c = sheet.counts;
    await s.audit.log({
      ...who(request),
      action: 'attendance.mark',
      entity: 'class_session',
      entityId: id,
      summary: `${sheet.session.batchName} ${sheet.session.subjectName} on ${sheet.session.date}: ${c.present + c.late} present, ${c.absent} absent`,
    });
    return { ...sheet, alerted };
  });

  app.get('/attendance/overview', { preHandler: markPerm }, async (request) => {
    const q = parseOrThrow(attendanceOverviewQuerySchema, request.query);
    return attendance.overview(q.date ?? attendance.today(), marker(request));
  });

  async function report(request: FastifyRequest) {
    const q = parseOrThrow(attendanceReportQuerySchema, request.query);
    if (!(await attendance.canSeeBatch(q.batchId, marker(request)))) forbidden();
    return attendance.report(q);
  }

  app.get('/attendance/report', { preHandler: markPerm }, report);

  app.get('/attendance/report.csv', { preHandler: markPerm }, async (request, reply) => {
    const r = await report(request);
    const lines = [
      [
        'Student',
        'Admission no.',
        'Present',
        'Late',
        'Absent',
        ATTENDANCE_LABELS.excused,
        'Attendance %',
      ],
      ...r.rows.map((x) => [
        x.name,
        x.admissionNo,
        x.present,
        x.late,
        x.absent,
        x.excused,
        x.percent ?? '',
      ]),
    ].map((row) => row.map(csv).join(','));
    const name = `attendance-${r.batchName.replace(/[^\w-]+/g, '-')}-${r.from}-to-${r.to}.csv`;
    reply
      .header('content-type', 'text/csv; charset=utf-8')
      .header('content-disposition', `attachment; filename="${name}"`);
    // The BOM makes Excel read the file as UTF-8 (names in Hindi or Marathi).
    return `\uFEFF${lines.join('\r\n')}\r\n`;
  });

  /** Staff see any student; teachers their batches' students; families their own. */
  app.get('/students/:id/attendance', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const q = parseOrThrow(studentAttendanceQuerySchema, request.query);
    if (q.from && q.to && q.from > q.to) badRequest('"to" must be on or after "from"');
    await checkStudentAccess(request, s, attendance, admissions, id);
    return attendance.forStudent(id, q.from, q.to);
  });

  app.get('/me/attendance', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return attendance.mine(me.id, me.role);
  });
}
