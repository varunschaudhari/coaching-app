import {
  addDays,
  istDate,
  weekdayOf,
  type Batch,
  type BatchBody,
  type ClassSession,
  type Clash,
  type Course,
  type SlotBody,
  type TimetableSlot,
} from '@coaching/types';
import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { z } from 'zod';
import type { batchBodySchema, slotBodySchema } from '@coaching/types';
import type { Services } from '../../core/services';
import {
  academicYears,
  batches,
  batchTeachers,
  centres,
  classSessions,
  courses,
  courseSubjects,
  liveLinks,
  rooms,
  subjects,
  timetableSlots,
  topics,
  users,
} from '../../db/schema';
import { AppError } from '../../errors';
import { badRequest, notFound } from '../../http';

type BatchInput = z.infer<typeof batchBodySchema>;
type SlotInput = z.infer<typeof slotBodySchema>;

/** How far ahead the cron materialises class sessions. */
export const SESSION_HORIZON_DAYS = 28;
/** Largest range a single timetable request may cover. */
export const MAX_RANGE_DAYS = 93;

/** Returns the user ids that should hear about a batch's classes (students and parents). */
export type BatchAudience = (batchId: number) => Promise<number[]>;

const teacherUser = alias(users, 'teacher_user');
const classLive = alias(liveLinks, 'class_live');
const slotLive = alias(liveLinks, 'slot_live');

export class AcademicsService {
  /** Set by the admissions module once students and parents exist. */
  audience: BatchAudience = async () => [];

  constructor(private readonly s: Services) {}

  private get db() {
    return this.s.db;
  }

  today(): string {
    return istDate(this.s.now());
  }

  // ---------- Courses ----------

  async listCourses(): Promise<Course[]> {
    const rows = await this.db.select().from(courses).orderBy(asc(courses.name));
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const links = await this.db
      .select({
        courseId: courseSubjects.courseId,
        id: subjects.id,
        name: subjects.name,
        code: subjects.code,
        color: subjects.color,
      })
      .from(courseSubjects)
      .innerJoin(subjects, eq(subjects.id, courseSubjects.subjectId))
      .where(inArray(courseSubjects.courseId, ids))
      .orderBy(asc(subjects.name));
    const counts = await this.db
      .select({ courseId: batches.courseId, n: sql<number>`count(*)` })
      .from(batches)
      .where(inArray(batches.courseId, ids))
      .groupBy(batches.courseId);
    return rows.map((c) => ({
      id: c.id,
      name: c.name,
      code: c.code,
      target: c.target,
      description: c.description,
      durationMonths: c.durationMonths,
      isActive: c.isActive,
      subjects: links
        .filter((l) => l.courseId === c.id)
        .map(({ id, name, code, color }) => ({ id, name, code, color })),
      batchCount: Number(counts.find((x) => x.courseId === c.id)?.n ?? 0),
    }));
  }

  async setCourseSubjects(courseId: number, subjectIds: number[]) {
    const unique = [...new Set(subjectIds)];
    await this.assertExist(subjects, unique, 'Subject');
    await this.db.delete(courseSubjects).where(eq(courseSubjects.courseId, courseId));
    if (unique.length) {
      await this.db
        .insert(courseSubjects)
        .values(unique.map((subjectId) => ({ courseId, subjectId })));
    }
  }

  // ---------- Batches ----------

  async listBatches(
    filter: { courseId?: number; activeOnly?: boolean; centreIds?: number[] } = {},
  ): Promise<Batch[]> {
    const where: SQL[] = [];
    if (filter.centreIds) where.push(inArray(batches.centreId, filter.centreIds));
    if (filter.courseId) where.push(eq(batches.courseId, filter.courseId));
    if (filter.activeOnly) where.push(eq(batches.isActive, true));
    const rows = await this.db
      .select({
        b: batches,
        courseName: courses.name,
        centreName: centres.name,
        academicYearName: academicYears.name,
      })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .innerJoin(centres, eq(centres.id, batches.centreId))
      .innerJoin(academicYears, eq(academicYears.id, batches.academicYearId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(asc(batches.name));
    const ids = rows.map((r) => r.b.id);
    const teachers = ids.length ? await this.batchTeacherRows(ids) : [];
    const counts = ids.length ? await this.studentCounts(ids) : new Map<number, number>();
    return rows.map((r) => ({
      ...r.b,
      courseName: r.courseName,
      centreName: r.centreName,
      academicYearName: r.academicYearName,
      studentCount: counts.get(r.b.id) ?? 0,
      teachers: teachers.filter((t) => t.batchId === r.b.id).map(({ batchId: _b, ...t }) => t),
    }));
  }

  /** The batches a student or parent's children are in; set by the admissions module. */
  myBatchIds: (userId: number, role: string, onlyBatchId?: number) => Promise<number[]> =
    async () => [];

  /** Overridden by the admissions module, which owns enrolments. */
  studentCounts: (batchIds: number[]) => Promise<Map<number, number>> = async () => new Map();

  async getBatch(id: number): Promise<Batch> {
    const all = await this.listBatches();
    return all.find((b) => b.id === id) ?? notFound('Batch');
  }

  private async batchTeacherRows(batchIds: number[]) {
    return this.db
      .select({
        batchId: batchTeachers.batchId,
        subjectId: batchTeachers.subjectId,
        subjectName: subjects.name,
        teacherId: batchTeachers.teacherId,
        teacherName: users.name,
      })
      .from(batchTeachers)
      .innerJoin(subjects, eq(subjects.id, batchTeachers.subjectId))
      .innerJoin(users, eq(users.id, batchTeachers.teacherId))
      .where(inArray(batchTeachers.batchId, batchIds))
      .orderBy(asc(subjects.name));
  }

  async validateBatch(input: BatchInput) {
    const [course] = await this.db.select().from(courses).where(eq(courses.id, input.courseId));
    if (!course) badRequest('Pick a course that exists.');
    const [centre] = await this.db.select().from(centres).where(eq(centres.id, input.centreId));
    if (!centre) badRequest('Pick a centre that exists.');
    const [year] = await this.db
      .select()
      .from(academicYears)
      .where(eq(academicYears.id, input.academicYearId));
    if (!year) badRequest('Pick an academic year that exists.');
    if (input.defaultRoomId) {
      const [room] = await this.db.select().from(rooms).where(eq(rooms.id, input.defaultRoomId));
      if (!room || room.centreId !== input.centreId) badRequest('Pick a room at this centre.');
    }
    await this.validateTeachers(input.teachers);
  }

  private async validateTeachers(list: Array<{ subjectId: number; teacherId: number }>) {
    const subjectIds = [...new Set(list.map((t) => t.subjectId))];
    if (subjectIds.length !== list.length) badRequest('Each subject can have one teacher.');
    await this.assertExist(subjects, subjectIds, 'Subject');
    await this.assertTeachers(list.map((t) => t.teacherId));
  }

  async assertTeachers(ids: number[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return;
    const rows = await this.db
      .select({ id: users.id, role: users.role, isActive: users.isActive })
      .from(users)
      .where(inArray(users.id, unique));
    for (const id of unique) {
      const u = rows.find((r) => r.id === id);
      if (!u || u.role !== 'teacher' || !u.isActive) badRequest('Pick an active teacher.');
    }
  }

  async setBatchTeachers(batchId: number, list: Array<{ subjectId: number; teacherId: number }>) {
    await this.db.delete(batchTeachers).where(eq(batchTeachers.batchId, batchId));
    if (list.length) {
      await this.db.insert(batchTeachers).values(list.map((t) => ({ batchId, ...t })));
    }
  }

  // ---------- Timetable slots ----------

  async listSlots(filter: {
    batchId?: number;
    teacherId?: number;
    roomId?: number;
    activeOn?: string;
  }): Promise<TimetableSlot[]> {
    const where: SQL[] = [];
    if (filter.batchId) where.push(eq(timetableSlots.batchId, filter.batchId));
    if (filter.teacherId) where.push(eq(timetableSlots.teacherId, filter.teacherId));
    if (filter.roomId) where.push(eq(timetableSlots.roomId, filter.roomId));
    if (filter.activeOn) {
      where.push(lte(timetableSlots.effectiveFrom, filter.activeOn));
      where.push(
        or(isNull(timetableSlots.effectiveTo), gte(timetableSlots.effectiveTo, filter.activeOn))!,
      );
    }
    const rows = await this.db
      .select({
        s: timetableSlots,
        batchName: batches.name,
        subjectName: subjects.name,
        subjectColor: subjects.color,
        teacherName: users.name,
        roomName: rooms.name,
      })
      .from(timetableSlots)
      .innerJoin(batches, eq(batches.id, timetableSlots.batchId))
      .innerJoin(subjects, eq(subjects.id, timetableSlots.subjectId))
      .innerJoin(users, eq(users.id, timetableSlots.teacherId))
      .leftJoin(rooms, eq(rooms.id, timetableSlots.roomId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(asc(timetableSlots.weekday), asc(timetableSlots.startTime));
    return rows.map((r) => ({
      id: r.s.id,
      batchId: r.s.batchId,
      batchName: r.batchName,
      subjectId: r.s.subjectId,
      subjectName: r.subjectName,
      subjectColor: r.subjectColor,
      teacherId: r.s.teacherId,
      teacherName: r.teacherName,
      roomId: r.s.roomId,
      roomName: r.roomName,
      weekday: r.s.weekday,
      startTime: r.s.startTime,
      endTime: r.s.endTime,
      effectiveFrom: r.s.effectiveFrom,
      effectiveTo: r.s.effectiveTo,
    }));
  }

  async validateSlotRefs(input: {
    batchId: number;
    subjectId: number;
    teacherId: number;
    roomId: number | null;
  }) {
    const [batch] = await this.db.select().from(batches).where(eq(batches.id, input.batchId));
    if (!batch) badRequest('Pick a batch that exists.');
    const [subject] = await this.db.select().from(subjects).where(eq(subjects.id, input.subjectId));
    if (!subject) badRequest('Pick a subject that exists.');
    await this.assertTeachers([input.teacherId]);
    if (input.roomId) {
      const [room] = await this.db.select().from(rooms).where(eq(rooms.id, input.roomId));
      if (!room || !room.isActive) badRequest('Pick an active room.');
      if (room.centreId !== batch.centreId) badRequest("Pick a room at the batch's centre.");
    }
    return batch;
  }

  /**
   * Weekly slots that would overlap: same day, overlapping time and dates, sharing the
   * teacher, the room or the batch.
   */
  async slotClashes(input: SlotInput, excludeId?: number): Promise<Clash[]> {
    const who: SQL[] = [
      eq(timetableSlots.teacherId, input.teacherId),
      eq(timetableSlots.batchId, input.batchId),
    ];
    if (input.roomId) who.push(eq(timetableSlots.roomId, input.roomId));
    const where: SQL[] = [
      eq(timetableSlots.weekday, input.weekday),
      lt(timetableSlots.startTime, input.endTime),
      gt(timetableSlots.endTime, input.startTime),
      or(isNull(timetableSlots.effectiveTo), gte(timetableSlots.effectiveTo, input.effectiveFrom))!,
      or(...who)!,
    ];
    if (input.effectiveTo) where.push(lte(timetableSlots.effectiveFrom, input.effectiveTo));
    if (excludeId) where.push(ne(timetableSlots.id, excludeId));
    const rows = await this.db
      .select({
        s: timetableSlots,
        batchName: batches.name,
        teacherName: users.name,
        roomName: rooms.name,
      })
      .from(timetableSlots)
      .innerJoin(batches, eq(batches.id, timetableSlots.batchId))
      .innerJoin(users, eq(users.id, timetableSlots.teacherId))
      .leftJoin(rooms, eq(rooms.id, timetableSlots.roomId))
      .where(and(...where));
    const clashes: Clash[] = [];
    for (const r of rows) {
      const when = `${r.s.startTime}–${r.s.endTime}`;
      if (r.s.teacherId === input.teacherId)
        clashes.push({
          kind: 'teacher',
          slotId: r.s.id,
          description: `${r.teacherName} already teaches ${r.batchName} at ${when}.`,
        });
      if (input.roomId && r.s.roomId === input.roomId)
        clashes.push({
          kind: 'room',
          slotId: r.s.id,
          description: `${r.roomName} is booked by ${r.batchName} at ${when}.`,
        });
      if (r.s.batchId === input.batchId)
        clashes.push({
          kind: 'batch',
          slotId: r.s.id,
          description: `${r.batchName} already has a class at ${when}.`,
        });
    }
    return clashes;
  }

  /** One-off classes on a date: checked against the sessions already on that date. */
  async sessionClashes(
    input: {
      batchId: number;
      teacherId: number;
      roomId: number | null;
      date: string;
      startTime: string;
      endTime: string;
    },
    excludeId?: number,
  ): Promise<Clash[]> {
    await this.ensureSessions(input.date, input.date);
    const who: SQL[] = [
      eq(classSessions.teacherId, input.teacherId),
      eq(classSessions.batchId, input.batchId),
    ];
    if (input.roomId) who.push(eq(classSessions.roomId, input.roomId));
    const where: SQL[] = [
      eq(classSessions.date, input.date),
      ne(classSessions.status, 'cancelled'),
      lt(classSessions.startTime, input.endTime),
      gt(classSessions.endTime, input.startTime),
      or(...who)!,
    ];
    if (excludeId) where.push(ne(classSessions.id, excludeId));
    const rows = await this.sessionRows(and(...where)!);
    const clashes: Clash[] = [];
    for (const r of rows) {
      const when = `${r.startTime}–${r.endTime}`;
      if (r.teacherId === input.teacherId)
        clashes.push({
          kind: 'teacher',
          sessionId: r.id,
          description: `${r.teacherName} already teaches ${r.batchName} at ${when}.`,
        });
      if (input.roomId && r.roomId === input.roomId)
        clashes.push({
          kind: 'room',
          sessionId: r.id,
          description: `${r.roomName} is booked by ${r.batchName} at ${when}.`,
        });
      if (r.batchId === input.batchId)
        clashes.push({
          kind: 'batch',
          sessionId: r.id,
          description: `${r.batchName} already has a class at ${when}.`,
        });
    }
    return clashes;
  }

  throwClashes(clashes: Clash[]): void {
    if (clashes.length) {
      throw new AppError(409, 'timetable_clash', clashes[0]!.description, clashes);
    }
  }

  /**
   * After a slot changes, drop its future sessions that are still plain scheduled copies of
   * the slot, so they are regenerated with the new details. Today's and past classes stay.
   */
  async resetFutureSessions(slotId: number) {
    const today = this.today();
    await this.db
      .delete(classSessions)
      .where(
        and(
          eq(classSessions.slotId, slotId),
          eq(classSessions.status, 'scheduled'),
          gt(classSessions.date, today),
          sql`${classSessions.date} = ${classSessions.originDate}`,
          isNull(classSessions.notes),
        ),
      );
  }

  // ---------- Sessions ----------

  /** Creates the class rows for every slot on every date in the range (idempotent). */
  async ensureSessions(from: string, to: string): Promise<number> {
    const slots = await this.db
      .select({
        s: timetableSlots,
        batchStart: batches.startsOn,
        batchEnd: batches.endsOn,
        batchActive: batches.isActive,
      })
      .from(timetableSlots)
      .innerJoin(batches, eq(batches.id, timetableSlots.batchId))
      .where(
        and(
          lte(timetableSlots.effectiveFrom, to),
          or(isNull(timetableSlots.effectiveTo), gte(timetableSlots.effectiveTo, from)),
          eq(batches.isActive, true),
        ),
      );
    if (!slots.length) return 0;
    const rows: Array<typeof classSessions.$inferInsert> = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const wd = weekdayOf(d);
      for (const { s, batchStart, batchEnd } of slots) {
        if (s.weekday !== wd) continue;
        if (d < s.effectiveFrom || (s.effectiveTo && d > s.effectiveTo)) continue;
        if (d < batchStart || d > batchEnd) continue;
        rows.push({
          slotId: s.id,
          batchId: s.batchId,
          subjectId: s.subjectId,
          teacherId: s.teacherId,
          roomId: s.roomId,
          date: d,
          originDate: d,
          startTime: s.startTime,
          endTime: s.endTime,
        });
      }
    }
    for (let i = 0; i < rows.length; i += 500) {
      await this.db
        .insert(classSessions)
        .ignore()
        .values(rows.slice(i, i + 500));
    }
    return rows.length;
  }

  async listSessions(filter: {
    from: string;
    to: string;
    batchId?: number;
    batchIds?: number[];
    teacherId?: number;
    roomId?: number;
  }): Promise<ClassSession[]> {
    await this.ensureSessions(filter.from, filter.to);
    const where: SQL[] = [gte(classSessions.date, filter.from), lte(classSessions.date, filter.to)];
    if (filter.batchId) where.push(eq(classSessions.batchId, filter.batchId));
    if (filter.batchIds) {
      if (!filter.batchIds.length) return [];
      where.push(inArray(classSessions.batchId, filter.batchIds));
    }
    if (filter.teacherId) where.push(eq(classSessions.teacherId, filter.teacherId));
    if (filter.roomId) where.push(eq(classSessions.roomId, filter.roomId));
    return this.sessionRows(and(...where)!);
  }

  async getSession(id: number): Promise<ClassSession> {
    const [row] = await this.sessionRows(eq(classSessions.id, id));
    return row ?? notFound('Class');
  }

  private async sessionRows(where: SQL): Promise<ClassSession[]> {
    const rows = await this.db
      .select({
        c: classSessions,
        batchName: batches.name,
        subjectName: subjects.name,
        subjectColor: subjects.color,
        teacherName: teacherUser.name,
        roomName: rooms.name,
        topicName: topics.name,
        classLive: {
          provider: classLive.provider,
          autoAttendance: classLive.autoAttendance,
        },
        slotLive: { provider: slotLive.provider, autoAttendance: slotLive.autoAttendance },
      })
      .from(classSessions)
      .innerJoin(batches, eq(batches.id, classSessions.batchId))
      .innerJoin(subjects, eq(subjects.id, classSessions.subjectId))
      .innerJoin(teacherUser, eq(teacherUser.id, classSessions.teacherId))
      .leftJoin(rooms, eq(rooms.id, classSessions.roomId))
      .leftJoin(topics, eq(topics.id, classSessions.topicId))
      .leftJoin(classLive, eq(classLive.sessionId, classSessions.id))
      .leftJoin(slotLive, eq(slotLive.slotId, classSessions.slotId))
      .where(where)
      .orderBy(asc(classSessions.date), asc(classSessions.startTime), asc(batches.name));
    return rows.map((r) => ({
      id: r.c.id,
      slotId: r.c.slotId,
      batchId: r.c.batchId,
      batchName: r.batchName,
      subjectId: r.c.subjectId,
      subjectName: r.subjectName,
      subjectColor: r.subjectColor,
      teacherId: r.c.teacherId,
      teacherName: r.teacherName,
      roomId: r.c.roomId,
      roomName: r.roomName,
      date: r.c.date,
      startTime: r.c.startTime,
      endTime: r.c.endTime,
      status: r.c.status,
      topicId: r.c.topicId,
      topicName: r.topicName,
      notes: r.c.notes,
      cancelReason: r.c.cancelReason,
      live: r.classLive?.provider
        ? {
            provider: r.classLive.provider,
            autoAttendance: r.classLive.autoAttendance ?? true,
            scope: 'class' as const,
          }
        : r.slotLive?.provider
          ? {
              provider: r.slotLive.provider,
              autoAttendance: r.slotLive.autoAttendance ?? true,
              scope: 'weekly' as const,
            }
          : null,
    }));
  }

  // ---------- helpers ----------

  async assertExist(
    table: typeof subjects | typeof batches | typeof topics,
    ids: number[],
    what: string,
  ) {
    if (!ids.length) return;
    const rows = await this.db.select({ id: table.id }).from(table).where(inArray(table.id, ids));
    if (rows.length !== new Set(ids).size) badRequest(`${what} not found.`);
  }
}

export type { BatchBody, SlotBody };
