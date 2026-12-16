import {
  academicYearBodySchema,
  addDays,
  batchBodySchema,
  cancelSessionBodySchema,
  centreBodySchema,
  chapterBodySchema,
  completeSessionBodySchema,
  courseBodySchema,
  extraSessionBodySchema,
  idParamSchema,
  idSchema,
  rescheduleSessionBodySchema,
  roomBodySchema,
  sessionQuerySchema,
  slotBodySchema,
  subjectBodySchema,
  topicBodySchema,
  type AcademicsLookups,
  type Chapter,
  type Room,
  type Subject,
  STAFF_ROLES,
  seesAllCentres,
  type Role,
} from '@coaching/types';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../../auth/guard';
import type { Services } from '../../core/services';
import {
  academicYears,
  batches,
  centres,
  chapters,
  classSessions,
  courses,
  rooms,
  subjects,
  timetableSlots,
  topics,
  users,
} from '../../db/schema';
import { parseOrThrow } from '../../errors';
import {
  actor,
  badRequest,
  can,
  conflict,
  forbidden,
  isDuplicateKey,
  notFound,
  who,
} from '../../http';
import type { CentresService } from '../centres/service';
import { MAX_RANGE_DAYS, type AcademicsService } from './service';

const manage = requirePermission('batches.manage');
const read = requirePermission('timetable.read');

/** Turns duplicate code/name errors into a friendly 409. */
async function unique<T>(what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (isDuplicateKey(error)) conflict(`${what} already exists.`);
    throw error;
  }
}

/** Foreign-key errors when deleting something still in use. */
async function deletable(what: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (error) {
    const code = (error as { cause?: { code?: string }; code?: string }).cause?.code;
    if (code === 'ER_ROW_IS_REFERENCED_2' || code === 'ER_ROW_IS_REFERENCED')
      conflict(`This ${what} is still in use. Mark it inactive instead.`);
    throw error;
  }
}

function rangeCheck(from: string, to: string) {
  if (to > addDays(from, MAX_RANGE_DAYS)) badRequest(`Ask for ${MAX_RANGE_DAYS} days at most.`);
}

export function registerAcademicsRoutes(
  app: FastifyInstance,
  s: Services,
  academics: AcademicsService,
  centreScope: CentresService,
) {
  const db = s.db;
  const audit = (
    request: FastifyRequest,
    action: string,
    entity: string,
    entityId: number | string,
    summary: string,
    data?: unknown,
  ) => s.audit.log({ ...who(request), action, entity, entityId, summary, data });

  /** Everything the forms need for their dropdowns, in one call. */
  app.get('/academics/lookups', { preHandler: read }, async (): Promise<AcademicsLookups> => {
    const [c, r, y, co, su, te, ba, st] = await Promise.all([
      db.select().from(centres).orderBy(asc(centres.name)),
      roomList(),
      db.select().from(academicYears).orderBy(asc(academicYears.startsOn)),
      db
        .select({ id: courses.id, name: courses.name, code: courses.code })
        .from(courses)
        .where(eq(courses.isActive, true))
        .orderBy(asc(courses.name)),
      db
        .select({
          id: subjects.id,
          name: subjects.name,
          code: subjects.code,
          color: subjects.color,
        })
        .from(subjects)
        .orderBy(asc(subjects.name)),
      db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(and(eq(users.role, 'teacher'), eq(users.isActive, true)))
        .orderBy(asc(users.name)),
      db
        .select({
          id: batches.id,
          name: batches.name,
          code: batches.code,
          courseId: batches.courseId,
        })
        .from(batches)
        .where(eq(batches.isActive, true))
        .orderBy(asc(batches.name)),
      db
        .select({ id: users.id, name: users.name, role: users.role })
        .from(users)
        .where(and(inArray(users.role, [...STAFF_ROLES]), eq(users.isActive, true)))
        .orderBy(asc(users.name)),
    ]);
    return {
      centres: c,
      rooms: r,
      years: y,
      courses: co,
      subjects: su,
      teachers: te,
      batches: ba,
      staff: st,
    };
  });

  // ---------- Centres and rooms ----------

  app.get('/centres', { preHandler: read }, async () => ({
    items: await db.select().from(centres).orderBy(asc(centres.name)),
  }));

  app.post('/centres', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(centreBodySchema, request.body);
    const [row] = await unique('A centre with this code', () =>
      db.insert(centres).values(body).$returningId(),
    );
    await audit(request, 'centre.create', 'centre', row!.id, `Added centre ${body.name}`);
    reply.code(201);
    return { id: row!.id, ...body };
  });

  app.put('/centres/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(centreBodySchema, request.body);
    const res = await unique('A centre with this code', () =>
      db.update(centres).set(body).where(eq(centres.id, id)),
    );
    if (!res[0].affectedRows) notFound('Centre');
    await audit(request, 'centre.update', 'centre', id, `Updated centre ${body.name}`);
    return { id, ...body };
  });

  async function roomList(centreId?: number): Promise<Room[]> {
    return db
      .select({
        id: rooms.id,
        centreId: rooms.centreId,
        centreName: centres.name,
        name: rooms.name,
        capacity: rooms.capacity,
        isActive: rooms.isActive,
      })
      .from(rooms)
      .innerJoin(centres, eq(centres.id, rooms.centreId))
      .where(centreId ? eq(rooms.centreId, centreId) : undefined)
      .orderBy(asc(centres.name), asc(rooms.name));
  }

  app.get('/rooms', { preHandler: read }, async (request) => {
    const q = parseOrThrow(z.object({ centreId: idSchema.optional() }), request.query);
    return { items: await roomList(q.centreId) };
  });

  app.post('/rooms', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(roomBodySchema, request.body);
    const [centre] = await db.select().from(centres).where(eq(centres.id, body.centreId));
    if (!centre) badRequest('Pick a centre that exists.');
    const [row] = await unique('A room with this name at this centre', () =>
      db.insert(rooms).values(body).$returningId(),
    );
    await audit(request, 'room.create', 'room', row!.id, `Added room ${body.name}`);
    reply.code(201);
    return { id: row!.id, ...body, centreName: centre.name };
  });

  app.put('/rooms/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(roomBodySchema, request.body);
    const res = await unique('A room with this name at this centre', () =>
      db.update(rooms).set(body).where(eq(rooms.id, id)),
    );
    if (!res[0].affectedRows) notFound('Room');
    await audit(request, 'room.update', 'room', id, `Updated room ${body.name}`);
    return { id, ...body };
  });

  // ---------- Academic years ----------

  app.get('/academic-years', { preHandler: read }, async () => ({
    items: await db.select().from(academicYears).orderBy(asc(academicYears.startsOn)),
  }));

  async function saveYear(request: FastifyRequest, id?: number) {
    const body = parseOrThrow(academicYearBodySchema, request.body);
    return db.transaction(async (tx) => {
      if (body.isCurrent) await tx.update(academicYears).set({ isCurrent: false });
      let yearId = id;
      if (id) {
        const res = await tx.update(academicYears).set(body).where(eq(academicYears.id, id));
        if (!res[0].affectedRows) notFound('Academic year');
      } else {
        const [row] = await tx.insert(academicYears).values(body).$returningId();
        yearId = row!.id;
      }
      return { id: yearId!, ...body };
    });
  }

  app.post('/academic-years', { preHandler: manage }, async (request, reply) => {
    const year = await unique('An academic year with this name', () => saveYear(request));
    await audit(request, 'year.create', 'academic_year', year.id, `Added year ${year.name}`);
    reply.code(201);
    return year;
  });

  app.put('/academic-years/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const year = await unique('An academic year with this name', () => saveYear(request, id));
    await audit(request, 'year.update', 'academic_year', id, `Updated year ${year.name}`);
    return year;
  });

  // ---------- Subjects, chapters and topics (the syllabus) ----------

  app.get('/subjects', { preHandler: read }, async (): Promise<{ items: Subject[] }> => {
    const rows = await db
      .select({
        id: subjects.id,
        name: subjects.name,
        code: subjects.code,
        color: subjects.color,
        chapterCount: sql<number>`(select count(*) from ${chapters} where ${chapters.subjectId} = ${subjects.id})`,
      })
      .from(subjects)
      .orderBy(asc(subjects.name));
    return { items: rows.map((r) => ({ ...r, chapterCount: Number(r.chapterCount) })) };
  });

  app.post('/subjects', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(subjectBodySchema, request.body);
    const [row] = await unique('A subject with this code', () =>
      db.insert(subjects).values(body).$returningId(),
    );
    await audit(request, 'subject.create', 'subject', row!.id, `Added subject ${body.name}`);
    reply.code(201);
    return { id: row!.id, ...body, chapterCount: 0 };
  });

  app.put('/subjects/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(subjectBodySchema, request.body);
    const res = await unique('A subject with this code', () =>
      db.update(subjects).set(body).where(eq(subjects.id, id)),
    );
    if (!res[0].affectedRows) notFound('Subject');
    await audit(request, 'subject.update', 'subject', id, `Updated subject ${body.name}`);
    return { id, ...body };
  });

  async function chapterList(subjectId: number): Promise<Chapter[]> {
    const chs = await db
      .select()
      .from(chapters)
      .where(eq(chapters.subjectId, subjectId))
      .orderBy(asc(chapters.sortOrder), asc(chapters.id));
    const tps = chs.length
      ? await db
          .select()
          .from(topics)
          .where(
            inArray(
              topics.chapterId,
              chs.map((c) => c.id),
            ),
          )
          .orderBy(asc(topics.sortOrder), asc(topics.id))
      : [];
    return chs.map((c) => ({
      id: c.id,
      subjectId: c.subjectId,
      name: c.name,
      level: c.level,
      sortOrder: c.sortOrder,
      plannedHours: Number(c.plannedHours),
      topics: tps.filter((t) => t.chapterId === c.id),
    }));
  }

  app.get('/subjects/:id/chapters', { preHandler: read }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return { items: await chapterList(id) };
  });

  app.post('/chapters', { preHandler: manage }, async (request, reply) => {
    const { topics: topicNames, ...body } = parseOrThrow(chapterBodySchema, request.body);
    await academics.assertExist(subjects, [body.subjectId], 'Subject');
    const id = await db.transaction(async (tx) => {
      const [row] = await tx.insert(chapters).values(body).$returningId();
      if (topicNames?.length) {
        await tx
          .insert(topics)
          .values(topicNames.map((name, i) => ({ chapterId: row!.id, name, sortOrder: i })));
      }
      return row!.id;
    });
    await audit(request, 'chapter.create', 'chapter', id, `Added chapter ${body.name}`);
    reply.code(201);
    return (await chapterList(body.subjectId)).find((c) => c.id === id);
  });

  app.put('/chapters/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(chapterBodySchema.omit({ topics: true }), request.body);
    const res = await db.update(chapters).set(body).where(eq(chapters.id, id));
    if (!res[0].affectedRows) notFound('Chapter');
    return (await chapterList(body.subjectId)).find((c) => c.id === id);
  });

  app.delete('/chapters/:id', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await deletable('chapter', () => db.delete(chapters).where(eq(chapters.id, id)));
    await audit(request, 'chapter.delete', 'chapter', id, `Deleted chapter ${id}`);
    reply.code(204);
  });

  app.post('/topics', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(topicBodySchema, request.body);
    const [ch] = await db.select().from(chapters).where(eq(chapters.id, body.chapterId));
    if (!ch) badRequest('Chapter not found.');
    const [row] = await db.insert(topics).values(body).$returningId();
    reply.code(201);
    return { id: row!.id, ...body };
  });

  app.put('/topics/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(topicBodySchema, request.body);
    const res = await db.update(topics).set(body).where(eq(topics.id, id));
    if (!res[0].affectedRows) notFound('Topic');
    return { id, ...body };
  });

  app.delete('/topics/:id', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    await deletable('topic', () => db.delete(topics).where(eq(topics.id, id)));
    reply.code(204);
  });

  // ---------- Courses ----------

  app.get('/courses', { preHandler: read }, async () => ({ items: await academics.listCourses() }));

  app.post('/courses', { preHandler: manage }, async (request, reply) => {
    const { subjectIds, ...body } = parseOrThrow(courseBodySchema, request.body);
    const [row] = await unique('A course with this code', () =>
      db.insert(courses).values(body).$returningId(),
    );
    await academics.setCourseSubjects(row!.id, subjectIds);
    await audit(request, 'course.create', 'course', row!.id, `Added course ${body.name}`);
    reply.code(201);
    return (await academics.listCourses()).find((c) => c.id === row!.id);
  });

  app.put('/courses/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { subjectIds, ...body } = parseOrThrow(courseBodySchema, request.body);
    const res = await unique('A course with this code', () =>
      db.update(courses).set(body).where(eq(courses.id, id)),
    );
    if (!res[0].affectedRows) notFound('Course');
    await academics.setCourseSubjects(id, subjectIds);
    await audit(request, 'course.update', 'course', id, `Updated course ${body.name}`);
    return (await academics.listCourses()).find((c) => c.id === id);
  });

  // ---------- Batches ----------

  app.get('/batches', { preHandler: read }, async (request) => {
    const q = parseOrThrow(
      z.object({
        courseId: idSchema.optional(),
        centreId: idSchema.optional(),
        active: z.enum(['true', 'false']).optional(),
      }),
      request.query,
    );
    const me = actor(request);
    const items = await academics.listBatches({
      courseId: q.courseId,
      activeOnly: q.active === 'true',
      centreIds: (await centreScope.scope(me, q.centreId)) ?? undefined,
    });
    // Teachers see only the batches they teach.
    if (!can(request, 'batches.manage') && me.role === 'teacher') {
      return { items: items.filter((b) => b.teachers.some((t) => t.teacherId === me.id)) };
    }
    return { items };
  });

  app.get('/batches/:id', { preHandler: read }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    return academics.getBatch(id);
  });

  app.post('/batches', { preHandler: manage }, async (request, reply) => {
    const { teachers, ...body } = parseOrThrow(batchBodySchema, request.body);
    await academics.validateBatch({ ...body, teachers });
    const [row] = await unique('A batch with this code', () =>
      db.insert(batches).values(body).$returningId(),
    );
    await academics.setBatchTeachers(row!.id, teachers);
    await audit(request, 'batch.create', 'batch', row!.id, `Added batch ${body.name}`);
    reply.code(201);
    return academics.getBatch(row!.id);
  });

  app.put('/batches/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const { teachers, ...body } = parseOrThrow(batchBodySchema, request.body);
    await academics.validateBatch({ ...body, teachers });
    const res = await unique('A batch with this code', () =>
      db.update(batches).set(body).where(eq(batches.id, id)),
    );
    if (!res[0].affectedRows) notFound('Batch');
    await academics.setBatchTeachers(id, teachers);
    await audit(request, 'batch.update', 'batch', id, `Updated batch ${body.name}`);
    return academics.getBatch(id);
  });

  // ---------- Weekly timetable ----------

  app.get('/timetable/slots', { preHandler: read }, async (request) => {
    const q = parseOrThrow(
      z.object({
        batchId: idSchema.optional(),
        teacherId: idSchema.optional(),
        roomId: idSchema.optional(),
        activeOn: z.string().optional(),
      }),
      request.query,
    );
    return { items: await academics.listSlots(q) };
  });

  /** Lets the form show clashes before saving. */
  app.post('/timetable/slots/check', { preHandler: manage }, async (request) => {
    const body = parseOrThrow(slotBodySchema, request.body);
    const q = parseOrThrow(z.object({ excludeId: idSchema.optional() }), request.query);
    return { clashes: await academics.slotClashes(body, q.excludeId) };
  });

  app.post('/timetable/slots', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(slotBodySchema, request.body);
    await academics.validateSlotRefs(body);
    academics.throwClashes(await academics.slotClashes(body));
    const [row] = await db.insert(timetableSlots).values(body).$returningId();
    await audit(request, 'slot.create', 'timetable_slot', row!.id, 'Added a timetable slot', body);
    reply.code(201);
    return (await academics.listSlots({ batchId: body.batchId })).find((x) => x.id === row!.id);
  });

  app.put('/timetable/slots/:id', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(slotBodySchema, request.body);
    await academics.validateSlotRefs(body);
    academics.throwClashes(await academics.slotClashes(body, id));
    const res = await db.update(timetableSlots).set(body).where(eq(timetableSlots.id, id));
    if (!res[0].affectedRows) notFound('Timetable slot');
    await academics.resetFutureSessions(id);
    await audit(request, 'slot.update', 'timetable_slot', id, 'Changed a timetable slot', body);
    return (await academics.listSlots({ batchId: body.batchId })).find((x) => x.id === id);
  });

  /**
   * Ends a slot. Past classes stay (attendance hangs off them); future plain copies go.
   */
  app.delete('/timetable/slots/:id', { preHandler: manage }, async (request, reply) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const [slot] = await db.select().from(timetableSlots).where(eq(timetableSlots.id, id));
    if (!slot) notFound('Timetable slot');
    await academics.resetFutureSessions(id);
    const today = academics.today();
    const [{ n }] = (await db
      .select({ n: sql<number>`count(*)` })
      .from(classSessions)
      .where(eq(classSessions.slotId, id))) as [{ n: number }];
    if (Number(n) === 0) {
      await db.delete(timetableSlots).where(eq(timetableSlots.id, id));
    } else {
      // Keep the history; stop it from generating more classes.
      await db
        .update(timetableSlots)
        .set({ effectiveTo: today < slot.effectiveFrom ? slot.effectiveFrom : today })
        .where(eq(timetableSlots.id, id));
    }
    await audit(request, 'slot.delete', 'timetable_slot', id, 'Removed a timetable slot');
    reply.code(204);
  });

  // ---------- Classes (sessions) ----------

  app.get('/timetable/sessions', { preHandler: read }, async (request) => {
    const q = parseOrThrow(sessionQuerySchema, request.query);
    rangeCheck(q.from, q.to);
    const me = actor(request);
    if (!can(request, 'batches.manage') && me.role === 'teacher') {
      return { items: await academics.listSessions({ ...q, teacherId: me.id }) };
    }
    if (me.role === 'student' || me.role === 'parent') forbidden('Use /me/sessions instead.');
    return { items: await academics.listSessions(q) };
  });

  app.get('/me/sessions', { preHandler: requireAuth }, async (request) => {
    const q = parseOrThrow(sessionQuerySchema, request.query);
    rangeCheck(q.from, q.to);
    const me = actor(request);
    if (me.role === 'teacher') {
      return { items: await academics.listSessions({ from: q.from, to: q.to, teacherId: me.id }) };
    }
    // The super admin and owner can use the teacher app too; they see every class.
    if (seesAllCentres(me.role as Role)) {
      return {
        items: await academics.listSessions({ from: q.from, to: q.to, batchId: q.batchId }),
      };
    }
    const batchIds = await academics.myBatchIds(me.id, me.role, q.batchId);
    return { items: await academics.listSessions({ from: q.from, to: q.to, batchIds }) };
  });

  app.post('/timetable/sessions/check', { preHandler: manage }, async (request) => {
    const body = parseOrThrow(extraSessionBodySchema, request.body);
    const q = parseOrThrow(z.object({ excludeId: idSchema.optional() }), request.query);
    return { clashes: await academics.sessionClashes(body, q.excludeId) };
  });

  /** A one-off extra class. */
  app.post('/timetable/sessions', { preHandler: manage }, async (request, reply) => {
    const body = parseOrThrow(extraSessionBodySchema, request.body);
    await academics.validateSlotRefs(body);
    academics.throwClashes(await academics.sessionClashes(body));
    const [row] = await db
      .insert(classSessions)
      .values({ ...body, slotId: null })
      .$returningId();
    await audit(request, 'session.create', 'class_session', row!.id, `Extra class on ${body.date}`);
    reply.code(201);
    return academics.getSession(row!.id);
  });

  app.post('/timetable/sessions/:id/cancel', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(cancelSessionBodySchema, request.body);
    const session = await academics.getSession(id);
    if (session.status !== 'scheduled') conflict('Only a scheduled class can be cancelled.');
    await db
      .update(classSessions)
      .set({ status: 'cancelled', cancelReason: body.reason })
      .where(eq(classSessions.id, id));
    await audit(
      request,
      'session.cancel',
      'class_session',
      id,
      `Cancelled ${session.subjectName} for ${session.batchName} on ${session.date}`,
      { reason: body.reason },
    );
    let notified = 0;
    if (body.notify) {
      const userIds = await academics.audience(session.batchId);
      if (userIds.length) {
        const res = await s.notifier.notify({
          template: 'class.cancelled',
          params: {
            subject: session.subjectName,
            batch: session.batchName,
            date: session.date,
            time: session.startTime,
            reason: body.reason,
          },
          userIds,
          source: `session:${id}`,
        });
        notified = res.queued;
      }
    }
    return { ...(await academics.getSession(id)), notified };
  });

  app.post('/timetable/sessions/:id/reschedule', { preHandler: manage }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(rescheduleSessionBodySchema, request.body);
    const session = await academics.getSession(id);
    if (session.status !== 'scheduled') conflict('Only a scheduled class can be moved.');
    const next = {
      batchId: session.batchId,
      subjectId: session.subjectId,
      teacherId: body.teacherId ?? session.teacherId,
      roomId: body.roomId === undefined ? session.roomId : body.roomId,
      date: body.date,
      startTime: body.startTime,
      endTime: body.endTime,
    };
    await academics.validateSlotRefs(next);
    academics.throwClashes(await academics.sessionClashes(next, id));
    await db
      .update(classSessions)
      .set({
        teacherId: next.teacherId,
        roomId: next.roomId,
        date: next.date,
        startTime: next.startTime,
        endTime: next.endTime,
      })
      .where(eq(classSessions.id, id));
    await audit(
      request,
      'session.reschedule',
      'class_session',
      id,
      `Moved ${session.subjectName} for ${session.batchName} from ${session.date} ${session.startTime} to ${next.date} ${next.startTime}`,
    );
    return academics.getSession(id);
  });

  /** The teacher marks a class as taken, with the topic covered (feeds syllabus progress). */
  app.post('/timetable/sessions/:id/complete', { preHandler: requireAuth }, async (request) => {
    const { id } = parseOrThrow(idParamSchema, request.params);
    const body = parseOrThrow(completeSessionBodySchema, request.body);
    const session = await academics.getSession(id);
    const me = actor(request);
    if (!can(request, 'batches.manage') && session.teacherId !== me.id) forbidden();
    if (session.status === 'cancelled') conflict('This class was cancelled.');
    if (session.date > academics.today()) badRequest('This class has not happened yet.');
    if (body.topicId) {
      const [topic] = await db
        .select({ id: topics.id, subjectId: chapters.subjectId })
        .from(topics)
        .innerJoin(chapters, eq(chapters.id, topics.chapterId))
        .where(eq(topics.id, body.topicId));
      if (!topic || topic.subjectId !== session.subjectId)
        badRequest("Pick a topic from this class's subject.");
    }
    await db
      .update(classSessions)
      .set({ status: 'completed', topicId: body.topicId, notes: body.notes })
      .where(and(eq(classSessions.id, id), ne(classSessions.status, 'cancelled')));
    return academics.getSession(id);
  });
}
