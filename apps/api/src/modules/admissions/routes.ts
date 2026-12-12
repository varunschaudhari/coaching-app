import {
  addDays,
  admissionBodySchema,
  dateSchema,
  demoBodySchema,
  demoUpdateBodySchema,
  enquiryBodySchema,
  enquiryQuerySchema,
  enrollBodySchema,
  enrollmentUpdateBodySchema,
  followUpBodySchema,
  guardianInputSchema,
  idParamSchema,
  LEAD_SOURCE_LABELS,
  lostBodySchema,
  publicEnquiryBodySchema,
  studentQuerySchema,
  studentUpdateBodySchema,
  type EnquiryStatus,
  STAFF_ROLES,
} from '@coaching/types';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import {
  batches,
  classSessions,
  demoBookings,
  enquiries,
  enquiryFollowUps,
  enrollments,
  studentGuardians,
  students,
  users,
} from '../../db/schema';
import { AppError, parseOrThrow } from '../../errors';
import { actor, badRequest, conflict, forbidden, isDuplicateKey, notFound, who } from '../../http';
import type { AcademicsService } from '../academics/service';
import type { CentresService } from '../centres/service';
import type { AdmissionsService } from './service';

const enquiryPerm = requirePermission('enquiries.manage');
const admissionPerm = requirePermission('admissions.manage');
/** Admitting a student or linking a parent makes logins, which only the super admin does by default. */
const makesLogins = requirePermission('users.manage');
const readStudents = requirePermission('users.read');

/** Pipeline order; a demo or follow-up never moves an enquiry backwards. */
const RANK: Record<EnquiryStatus, number> = {
  new: 0,
  contacted: 1,
  demo_booked: 2,
  demo_done: 3,
  negotiating: 4,
  converted: 5,
  lost: 5,
};

export function registerAdmissionsRoutes(
  app: FastifyInstance,
  s: Services,
  admissions: AdmissionsService,
  academics: AcademicsService,
  centres: CentresService,
) {
  const db = s.db;
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    entityId: number,
    summary: string,
    data?: unknown,
  ) => s.audit.log({ ...who(request), action, entity, entityId, summary, data });

  async function getOpenEnquiry(id: number) {
    const [e] = await db.select().from(enquiries).where(eq(enquiries.id, id));
    if (!e) notFound('Enquiry');
    return e;
  }

  // ---------------- Enquiries ----------------

  app.get('/enquiries', { preHandler: enquiryPerm }, async (request) => {
    const q = parseOrThrow(enquiryQuerySchema, request.query);
    const me = actor(request);
    return admissions.listEnquiries(q, me.id, await centres.scope(me, q.centreId));
  });

  app.get('/enquiries/check-phone', { preHandler: enquiryPerm }, async (request) => {
    const { phone } = parseOrThrow(
      z.object({ phone: enquiryBodySchema.shape.phone }),
      request.query,
    );
    return { duplicates: await admissions.duplicates(phone) };
  });

  app.get('/enquiries/funnel', { preHandler: enquiryPerm }, async (request) => {
    const today = admissions.today();
    const q = parseOrThrow(
      z.object({
        from: dateSchema.default(addDays(today, -29)),
        to: dateSchema.default(today),
      }),
      request.query,
    );
    if (q.to < q.from) badRequest('"to" must be on or after "from"');
    return admissions.funnel(q.from, q.to);
  });

  app.get('/enquiries/:id', { preHandler: enquiryPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return admissions.getEnquiry(id);
  });

  async function checkAssignee(userId: number | null) {
    if (!userId) return;
    const [u] = await db.select().from(users).where(eq(users.id, userId));
    if (!u || !u.isActive || !(STAFF_ROLES as readonly string[]).includes(u.role))
      badRequest('Assign the enquiry to an active staff member.');
  }

  app.post('/enquiries', { preHandler: enquiryPerm }, async (request, reply) => {
    const body = parseOrThrow(enquiryBodySchema, request.body);
    const me = actor(request);
    const assignedTo = body.assignedTo ?? me.id;
    await checkAssignee(assignedTo);
    const [row] = await db
      .insert(enquiries)
      .values({
        ...body,
        assignedTo,
        nextFollowUpOn: body.nextFollowUpOn ?? admissions.today(),
        createdBy: me.id,
      })
      .$returningId();
    await audit(request, 'enquiry.create', 'enquiry', row!.id, `New enquiry: ${body.studentName}`);
    reply.code(201);
    return admissions.getEnquiry(row!.id);
  });

  app.put('/enquiries/:id', { preHandler: enquiryPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(enquiryBodySchema, request.body);
    await getOpenEnquiry(id);
    await checkAssignee(body.assignedTo);
    await db.update(enquiries).set(body).where(eq(enquiries.id, id));
    return admissions.getEnquiry(id);
  });

  app.post('/enquiries/:id/follow-ups', { preHandler: enquiryPerm }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(followUpBodySchema, request.body);
    const e = await getOpenEnquiry(id);
    if (e.status === 'converted' || e.status === 'lost')
      conflict('This enquiry is closed. Reopen it to add follow-ups.');
    const now = s.now();
    await db.insert(enquiryFollowUps).values({
      enquiryId: id,
      byUserId: actor(request).id,
      channel: body.channel,
      outcome: body.outcome,
      nextFollowUpOn: body.nextFollowUpOn,
    });
    let status: EnquiryStatus = e.status;
    if (body.status) status = body.status;
    else if (e.status === 'new') status = 'contacted';
    await db
      .update(enquiries)
      .set({ status, nextFollowUpOn: body.nextFollowUpOn, lastContactAt: now })
      .where(eq(enquiries.id, id));
    reply.code(201);
    return admissions.getEnquiry(id);
  });

  app.post('/enquiries/:id/lost', { preHandler: enquiryPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(lostBodySchema, request.body);
    const e = await getOpenEnquiry(id);
    if (e.status === 'converted') conflict('This enquiry was admitted.');
    await db
      .update(enquiries)
      .set({ status: 'lost', lostReason: body.reason, nextFollowUpOn: null })
      .where(eq(enquiries.id, id));
    await audit(request, 'enquiry.lost', 'enquiry', id, `Marked ${e.studentName} as lost`, body);
    return admissions.getEnquiry(id);
  });

  app.post('/enquiries/:id/reopen', { preHandler: enquiryPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const e = await getOpenEnquiry(id);
    if (e.status !== 'lost') conflict('Only a lost enquiry can be reopened.');
    await db
      .update(enquiries)
      .set({ status: 'contacted', lostReason: null, nextFollowUpOn: admissions.today() })
      .where(eq(enquiries.id, id));
    return admissions.getEnquiry(id);
  });

  /** Books the prospect into a real upcoming class as a demo. */
  app.post('/enquiries/:id/demos', { preHandler: enquiryPerm }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(demoBodySchema, request.body);
    const e = await getOpenEnquiry(id);
    if (e.status === 'converted' || e.status === 'lost') conflict('This enquiry is closed.');
    const session = await academics.getSession(body.sessionId);
    if (session.status !== 'scheduled' || session.date < admissions.today())
      badRequest('Pick an upcoming class.');
    try {
      await db.insert(demoBookings).values({ enquiryId: id, sessionId: body.sessionId });
    } catch (error) {
      if (isDuplicateKey(error)) conflict('Already booked into this class.');
      throw error;
    }
    await db
      .update(enquiries)
      .set({
        status: RANK[e.status] < RANK.demo_booked ? 'demo_booked' : e.status,
        nextFollowUpOn: addDays(session.date, 1),
      })
      .where(eq(enquiries.id, id));
    if (body.notify) {
      const settings = await s.settings.get('institute');
      await s.notifier.notify({
        template: 'demo.booked',
        params: {
          name: e.parentName ?? e.studentName,
          date: session.date,
          time: session.startTime,
          institute: settings.name,
        },
        userIds: [],
        phones: [e.phone],
        channels: ['whatsapp'],
        source: `enquiry:${id}`,
      });
    }
    reply.code(201);
    return admissions.getEnquiry(id);
  });

  app.put('/demos/:id', { preHandler: enquiryPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(demoUpdateBodySchema, request.body);
    const [demo] = await db.select().from(demoBookings).where(eq(demoBookings.id, id));
    if (!demo) notFound('Demo');
    await db.update(demoBookings).set(body).where(eq(demoBookings.id, id));
    if (body.status === 'attended') {
      const e = await getOpenEnquiry(demo.enquiryId);
      if (RANK[e.status] < RANK.demo_done)
        await db.update(enquiries).set({ status: 'demo_done' }).where(eq(enquiries.id, e.id));
    }
    return admissions.getEnquiry(demo.enquiryId);
  });

  // The institute website's enquiry form. No sign-in; a few per hour per address.
  const publicHits = new Map<string, number[]>();
  app.post('/public/enquiries', async (request, reply) => {
    const now = s.now().getTime();
    const hits = (publicHits.get(request.ip) ?? []).filter((t) => now - t < 3_600_000);
    if (hits.length >= 5)
      throw new AppError(429, 'rate_limited', 'Too many enquiries. Please call us instead.');
    hits.push(now);
    publicHits.set(request.ip, hits);
    const body = parseOrThrow(publicEnquiryBodySchema, request.body);
    if (!body.website) {
      await db.insert(enquiries).values({
        studentName: body.studentName,
        phone: body.phone,
        classLevel: body.classLevel,
        courseId: body.courseId,
        notes: body.message,
        source: 'website',
        nextFollowUpOn: admissions.today(),
      });
    }
    reply.code(201);
    return { ok: true };
  });

  // ---------------- Admissions ----------------

  app.post('/admissions', { preHandler: [admissionPerm, makesLogins] }, async (request, reply) => {
    const body = parseOrThrow(admissionBodySchema, request.body);
    const { studentId, logins } = await admissions.admit(body);
    const student = await admissions.getStudent(studentId);
    await audit(
      request,
      'student.admit',
      'student',
      studentId,
      `Admitted ${student.name} (${student.admissionNo})`,
      { batchIds: body.batchIds, enquiryId: body.enquiryId },
    );
    if (body.sendWelcome) {
      const institute = await s.settings.get('institute');
      const userIds = [
        ...(student.userId ? [student.userId] : []),
        ...student.guardians.map((g) => g.userId),
      ];
      await s.notifier.notify({
        template: 'admission.welcome',
        params: {
          student: student.name,
          batch: student.enrollments.map((e) => e.batchName).join(', ') || 'our courses',
          institute: institute.name,
        },
        userIds,
        channels: body.consents.whatsapp ? ['push', 'whatsapp'] : ['push', 'sms'],
        source: `student:${studentId}`,
      });
    }
    reply.code(201);
    return { ...student, logins };
  });

  // ---------------- Students ----------------

  app.get('/students', { preHandler: readStudents }, async (request) => {
    const q = parseOrThrow(studentQuerySchema, request.query);
    return admissions.listStudents(q, await centres.scope(actor(request), q.centreId));
  });

  app.get('/students/:id', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const me = actor(request);
    if (!request.auth!.permissions.includes('users.read')) {
      // Students and parents see only their own; teachers see students in their batches.
      if (me.role === 'teacher') {
        const ok = await db
          .select({ n: sql<number>`count(*)` })
          .from(enrollments)
          .where(
            and(
              eq(enrollments.studentId, id),
              sql`${enrollments.batchId} in (select batch_id from batch_teachers where teacher_id = ${me.id})`,
            ),
          );
        if (!Number(ok[0]?.n)) forbidden();
      } else if (!(await admissions.myStudentIds(me.id, me.role)).includes(id)) {
        forbidden();
      }
    } else if (!(await centres.hasStudent(await centres.allowed(me), id))) {
      // Staff tied to centres open only students at those centres.
      notFound('Student');
    }
    return admissions.getStudent(id);
  });

  app.put('/students/:id', { preHandler: admissionPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(studentUpdateBodySchema, request.body);
    const current = await admissions.getStudent(id);
    const { phone, consents, ...profile } = body;
    if ((phone ?? null) !== current.phone) {
      badRequest("Change the student's mobile number from Users & staff.");
    }
    const leaving = body.status === 'left' || body.status === 'alumni';
    await db
      .update(students)
      .set({
        ...profile,
        leftOn: leaving ? (body.leftOn ?? admissions.today()) : null,
        ...(consents
          ? {
              consentWhatsapp: consents.whatsapp ?? current.consents.whatsapp,
              consentPhoto: consents.photo ?? current.consents.photo,
              consentRecordedAt: s.now(),
            }
          : {}),
      })
      .where(eq(students.id, id));
    if (leaving) {
      await db
        .update(enrollments)
        .set({
          status: body.status === 'left' ? 'dropped' : 'completed',
          endsOn: body.leftOn ?? admissions.today(),
        })
        .where(and(eq(enrollments.studentId, id), eq(enrollments.status, 'active')));
    }
    if (current.status !== body.status) {
      await audit(
        request,
        'student.status',
        'student',
        id,
        `${current.name}: ${current.status} → ${body.status}`,
      );
    }
    return admissions.getStudent(id);
  });

  app.post('/students/:id/enrollments', { preHandler: admissionPerm }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(enrollBodySchema, request.body);
    const student = await admissions.getStudent(id);
    if (student.status !== 'active') conflict('Only an active student can join a batch.');
    const existing = student.enrollments.find((e) => e.batchId === body.batchId);
    if (existing?.status === 'active') conflict('Already in this batch.');
    await admissions.checkCapacity([body.batchId], body.allowOverCapacity);
    if (existing) {
      await db
        .update(enrollments)
        .set({ status: 'active', startsOn: body.startsOn, endsOn: null })
        .where(eq(enrollments.id, existing.id));
    } else {
      await db
        .insert(enrollments)
        .values({ studentId: id, batchId: body.batchId, startsOn: body.startsOn });
    }
    const [b] = await db
      .select({ name: batches.name })
      .from(batches)
      .where(eq(batches.id, body.batchId));
    await audit(request, 'student.enroll', 'student', id, `${student.name} joined ${b?.name}`);
    reply.code(201);
    return admissions.getStudent(id);
  });

  app.put('/enrollments/:id', { preHandler: admissionPerm }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(enrollmentUpdateBodySchema, request.body);
    const [en] = await db.select().from(enrollments).where(eq(enrollments.id, id));
    if (!en) notFound('Enrolment');
    await db
      .update(enrollments)
      .set({
        status: body.status,
        endsOn: body.status === 'active' ? null : (body.endsOn ?? admissions.today()),
      })
      .where(eq(enrollments.id, id));
    await audit(
      request,
      'enrollment.update',
      'student',
      en.studentId,
      `Batch enrolment ${body.status}`,
    );
    return admissions.getStudent(en.studentId);
  });

  app.post(
    '/students/:id/guardians',
    { preHandler: [admissionPerm, makesLogins] },
    async (request, reply) => {
      const { id } = parseOrThrow(idParamSchema, request.params);
      const body = parseOrThrow(guardianInputSchema, request.body);
      const student = await admissions.getStudent(id);
      if (student.phone === body.phone) badRequest("That is the student's own number.");
      if (student.guardians.length >= 3) conflict('A student can have three guardians at most.');
      const login = await db.transaction(async (tx) => {
        const { guardianId, login } = await admissions.findOrCreateGuardian(tx as never, body);
        if (student.guardians.some((g) => g.id === guardianId)) conflict('Already linked.');
        if (body.isPrimary)
          await tx
            .update(studentGuardians)
            .set({ isPrimary: false })
            .where(eq(studentGuardians.studentId, id));
        await tx.insert(studentGuardians).values({
          studentId: id,
          guardianId,
          relation: body.relation,
          isPrimary: body.isPrimary || student.guardians.length === 0,
        });
        return login;
      });
      await audit(
        request,
        'student.guardian.add',
        'student',
        id,
        `Linked ${body.name} to ${student.name}`,
      );
      reply.code(201);
      return { ...(await admissions.getStudent(id)), logins: login ? [login] : [] };
    },
  );

  app.delete(
    '/students/:id/guardians/:guardianId',
    { preHandler: admissionPerm },
    async (request) => {
      const p = parseOrThrow(
        z.object({
          id: z.coerce.number().int().positive(),
          guardianId: z.coerce.number().int().positive(),
        }),
        request.params,
      );
      const student = await admissions.getStudent(p.id);
      const g = student.guardians.find((x) => x.id === p.guardianId);
      if (!g) notFound('Guardian link');
      if (student.guardians.length === 1) conflict('A student needs at least one guardian.');
      await db
        .delete(studentGuardians)
        .where(
          and(eq(studentGuardians.studentId, p.id), eq(studentGuardians.guardianId, p.guardianId)),
        );
      if (g.isPrimary) {
        const next = student.guardians.find((x) => x.id !== p.guardianId)!;
        await db
          .update(studentGuardians)
          .set({ isPrimary: true })
          .where(
            and(eq(studentGuardians.studentId, p.id), eq(studentGuardians.guardianId, next.id)),
          );
      }
      await audit(
        request,
        'student.guardian.remove',
        'student',
        p.id,
        `Unlinked ${g.name} from ${student.name}`,
      );
      return admissions.getStudent(p.id);
    },
  );

  // ---------------- For the apps ----------------

  app.get('/me/children', { preHandler: requireAuth }, async (request) => {
    const me = actor(request);
    return { items: await admissions.children(me.id, me.role) };
  });

  /** Students in one class, for teachers taking attendance and for demos. */
  app.get(
    '/timetable/sessions/:id/students',
    { preHandler: requirePermission('attendance.mark') },
    async (request) => {
      const { id } = parseOrThrow(idParamSchema, request.params);
      const session = await academics.getSession(id);
      const me = actor(request);
      if (
        me.role === 'teacher' &&
        session.teacherId !== me.id &&
        !request.auth!.permissions.includes('batches.manage')
      )
        forbidden();
      const rows = await admissions.rosterFor(session.batchId, session.date);
      const demos = await db
        .select({ id: demoBookings.id, name: enquiries.studentName, status: demoBookings.status })
        .from(demoBookings)
        .innerJoin(enquiries, eq(enquiries.id, demoBookings.enquiryId))
        .innerJoin(classSessions, eq(classSessions.id, demoBookings.sessionId))
        .where(eq(demoBookings.sessionId, id));
      return { students: rows, demos };
    },
  );

  void LEAD_SOURCE_LABELS;
}
