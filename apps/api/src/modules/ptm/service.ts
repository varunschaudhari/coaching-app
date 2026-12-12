import {
  addDays,
  formatDay,
  istDate,
  istDateTime,
  ptmSlotTimes,
  PTM_MODE_LABELS,
  type PtmEvent,
  type PtmEventDetail,
  type PtmEventInput,
  type PtmFamilyEvent,
  type PtmSlot,
  type PtmTeacherDay,
} from '@coaching/types';
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/mysql-core';
import type { Services } from '../../core/services';
import {
  batchTeachers,
  batches,
  enrollments,
  ptmEventBatches,
  ptmEvents,
  ptmEventTeachers,
  ptmSlots,
  students,
  subjects,
  users,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';

type EventRow = typeof ptmEvents.$inferSelect;

export interface PtmActor {
  id: number;
  role: string;
  canManage: boolean;
}

/** 17:30 → 5:30 pm */
function clock(hhmm: string) {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
}

const booker = alias(users, 'ptm_booker');

export class PtmService {
  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
  ) {}

  private get db() {
    return this.s.db;
  }

  private today() {
    return istDate(this.s.now());
  }

  // ---------------- Reading ----------------

  private async decorate(rows: EventRow[]): Promise<PtmEvent[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [bs, ts, counts] = await Promise.all([
      this.db
        .select({ eventId: ptmEventBatches.eventId, id: batches.id, name: batches.name })
        .from(ptmEventBatches)
        .innerJoin(batches, eq(batches.id, ptmEventBatches.batchId))
        .where(inArray(ptmEventBatches.eventId, ids))
        .orderBy(asc(batches.name)),
      this.db
        .select({ eventId: ptmEventTeachers.eventId, id: users.id, name: users.name })
        .from(ptmEventTeachers)
        .innerJoin(users, eq(users.id, ptmEventTeachers.teacherId))
        .where(inArray(ptmEventTeachers.eventId, ids))
        .orderBy(asc(users.name)),
      this.db
        .select({
          eventId: ptmSlots.eventId,
          total: sql<number>`count(*)`,
          booked: sql<number>`sum(case when ${ptmSlots.status} = 'booked' then 1 else 0 end)`,
        })
        .from(ptmSlots)
        .where(inArray(ptmSlots.eventId, ids))
        .groupBy(ptmSlots.eventId),
    ]);
    return rows.map((r) => {
      const c = counts.find((x) => x.eventId === r.id);
      return {
        id: r.id,
        title: r.title,
        date: r.date,
        startTime: r.startTime,
        endTime: r.endTime,
        slotMinutes: r.slotMinutes,
        gapMinutes: r.gapMinutes,
        mode: r.mode,
        location: r.location,
        notes: r.notes,
        status: r.status,
        cancelReason: r.cancelReason,
        publishedAt: r.publishedAt?.toISOString() ?? null,
        batches: bs.filter((b) => b.eventId === r.id).map(({ id, name }) => ({ id, name })),
        teachers: ts.filter((t) => t.eventId === r.id).map(({ id, name }) => ({ id, name })),
        slotCount: Number(c?.total ?? 0),
        bookedCount: Number(c?.booked ?? 0),
      };
    });
  }

  private async row(id: number): Promise<EventRow> {
    const [r] = await this.db.select().from(ptmEvents).where(eq(ptmEvents.id, id));
    if (!r) notFound('Meeting');
    return r;
  }

  async list(scope: 'upcoming' | 'past' | 'all'): Promise<PtmEvent[]> {
    const today = this.today();
    const rows = await this.db
      .select()
      .from(ptmEvents)
      .where(
        scope === 'upcoming'
          ? gte(ptmEvents.date, today)
          : scope === 'past'
            ? lt(ptmEvents.date, today)
            : undefined,
      )
      .orderBy(scope === 'upcoming' ? asc(ptmEvents.date) : desc(ptmEvents.date))
      .limit(200);
    return this.decorate(rows);
  }

  async get(id: number): Promise<PtmEvent> {
    const [e] = await this.decorate([await this.row(id)]);
    return e!;
  }

  private async slotsFor(where: ReturnType<typeof and>): Promise<PtmSlot[]> {
    const rows = await this.db
      .select({
        id: ptmSlots.id,
        eventId: ptmSlots.eventId,
        teacherId: ptmSlots.teacherId,
        teacherName: users.name,
        startTime: ptmSlots.startTime,
        endTime: ptmSlots.endTime,
        status: ptmSlots.status,
        studentId: ptmSlots.studentId,
        studentName: students.name,
        bookedByName: booker.name,
        note: ptmSlots.note,
        attended: ptmSlots.attended,
        outcome: ptmSlots.outcome,
      })
      .from(ptmSlots)
      .innerJoin(users, eq(users.id, ptmSlots.teacherId))
      .leftJoin(students, eq(students.id, ptmSlots.studentId))
      .leftJoin(booker, eq(booker.id, ptmSlots.bookedBy))
      .where(where)
      .orderBy(asc(users.name), asc(ptmSlots.startTime));
    const studentIds = [...new Set(rows.flatMap((r) => (r.studentId ? [r.studentId] : [])))];
    const batchOf = new Map<number, string>();
    if (studentIds.length) {
      const bs = await this.db
        .select({ studentId: enrollments.studentId, name: batches.name })
        .from(enrollments)
        .innerJoin(batches, eq(batches.id, enrollments.batchId))
        .where(and(inArray(enrollments.studentId, studentIds), eq(enrollments.status, 'active')));
      for (const b of bs) if (!batchOf.has(b.studentId)) batchOf.set(b.studentId, b.name);
    }
    return rows.map((r) => ({
      ...r,
      batchName: r.studentId ? (batchOf.get(r.studentId) ?? null) : null,
    }));
  }

  async detail(id: number): Promise<PtmEventDetail> {
    const event = await this.get(id);
    return { ...event, slots: await this.slotsFor(and(eq(ptmSlots.eventId, id))) };
  }

  async isTeacherIn(eventId: number, teacherId: number): Promise<boolean> {
    const [r] = await this.db
      .select({ id: ptmEventTeachers.teacherId })
      .from(ptmEventTeachers)
      .where(and(eq(ptmEventTeachers.eventId, eventId), eq(ptmEventTeachers.teacherId, teacherId)));
    return !!r;
  }

  // ---------------- Setting up ----------------

  private async checkInput(input: PtmEventInput) {
    const teachers = await this.db
      .select({ id: users.id, role: users.role, isActive: users.isActive })
      .from(users)
      .where(inArray(users.id, input.teacherIds));
    if (
      teachers.length !== new Set(input.teacherIds).size ||
      teachers.some((t) => t.role !== 'teacher' || !t.isActive)
    )
      badRequest('Pick active teachers only.');
    const bs = await this.db
      .select({ id: batches.id })
      .from(batches)
      .where(inArray(batches.id, input.batchIds));
    if (bs.length !== new Set(input.batchIds).size) badRequest('One of the batches was not found.');
  }

  private async writeLinks(eventId: number, input: PtmEventInput) {
    await this.db.delete(ptmEventBatches).where(eq(ptmEventBatches.eventId, eventId));
    await this.db.delete(ptmEventTeachers).where(eq(ptmEventTeachers.eventId, eventId));
    await this.db
      .insert(ptmEventBatches)
      .values([...new Set(input.batchIds)].map((batchId) => ({ eventId, batchId })));
    await this.db
      .insert(ptmEventTeachers)
      .values([...new Set(input.teacherIds)].map((teacherId) => ({ eventId, teacherId })));
  }

  /**
   * Makes each teacher's slots fit the times. Booked slots are always kept; open or blocked
   * slots outside the new times are removed, and a teacher taken off the meeting loses their
   * free slots but keeps any booked ones (the office has to cancel those by hand).
   */
  private async syncSlots(eventId: number, input: PtmEventInput) {
    const times = ptmSlotTimes(input.startTime, input.endTime, input.slotMinutes, input.gapMinutes);
    const existing = await this.db
      .select({
        id: ptmSlots.id,
        teacherId: ptmSlots.teacherId,
        startTime: ptmSlots.startTime,
        endTime: ptmSlots.endTime,
        status: ptmSlots.status,
      })
      .from(ptmSlots)
      .where(eq(ptmSlots.eventId, eventId));
    const keep = new Set<number>();
    const add: Array<typeof ptmSlots.$inferInsert> = [];
    for (const teacherId of new Set(input.teacherIds)) {
      for (const t of times) {
        const same = existing.find(
          (x) =>
            x.teacherId === teacherId && x.startTime === t.startTime && x.endTime === t.endTime,
        );
        if (same) keep.add(same.id);
        else if (
          !existing.some(
            (x) =>
              x.teacherId === teacherId && x.startTime === t.startTime && x.status === 'booked',
          )
        )
          add.push({ eventId, teacherId, ...t });
      }
    }
    const drop = existing.filter((x) => !keep.has(x.id) && x.status !== 'booked').map((x) => x.id);
    if (drop.length) await this.db.delete(ptmSlots).where(inArray(ptmSlots.id, drop));
    if (add.length) await this.db.insert(ptmSlots).values(add);
  }

  async create(input: PtmEventInput, by: number): Promise<PtmEventDetail> {
    if (input.date < this.today()) badRequest('Pick today or a later date.');
    await this.checkInput(input);
    const res = await this.db.insert(ptmEvents).values({
      title: input.title,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      slotMinutes: input.slotMinutes,
      gapMinutes: input.gapMinutes,
      mode: input.mode,
      location: input.location,
      notes: input.notes,
      createdBy: by,
    });
    const id = Number(res[0].insertId);
    await this.writeLinks(id, input);
    await this.syncSlots(id, input);
    return this.detail(id);
  }

  async update(id: number, input: PtmEventInput): Promise<PtmEventDetail> {
    const e = await this.row(id);
    if (e.status === 'cancelled') conflict('This meeting is cancelled.');
    if (e.date < this.today()) conflict('This meeting has already happened.');
    if (input.date < this.today()) badRequest('Pick today or a later date.');
    await this.checkInput(input);
    if (e.status === 'published') {
      const [b] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(ptmSlots)
        .where(and(eq(ptmSlots.eventId, id), eq(ptmSlots.status, 'booked')));
      const changesTime =
        input.date !== e.date ||
        input.startTime !== e.startTime ||
        input.endTime !== e.endTime ||
        input.slotMinutes !== e.slotMinutes ||
        input.gapMinutes !== e.gapMinutes;
      if (Number(b?.n ?? 0) && changesTime)
        conflict(
          'Parents have already booked times. Cancel this meeting and make a new one to change the day or times.',
        );
    }
    await this.db
      .update(ptmEvents)
      .set({
        title: input.title,
        date: input.date,
        startTime: input.startTime,
        endTime: input.endTime,
        slotMinutes: input.slotMinutes,
        gapMinutes: input.gapMinutes,
        mode: input.mode,
        location: input.location,
        notes: input.notes,
      })
      .where(eq(ptmEvents.id, id));
    await this.writeLinks(id, input);
    await this.syncSlots(id, input);
    return this.detail(id);
  }

  /** Opens booking and tells the families of every student in the batches. */
  async publish(id: number): Promise<{ event: PtmEvent; notified: number }> {
    const e = await this.row(id);
    if (e.status !== 'draft') conflict('This meeting is already published or cancelled.');
    if (e.date < this.today()) conflict('This meeting date has passed.');
    await this.db
      .update(ptmEvents)
      .set({ status: 'published', publishedAt: this.s.now() })
      .where(eq(ptmEvents.id, id));
    const event = await this.get(id);
    const audience = new Set<number>();
    for (const b of event.batches)
      for (const u of await this.admissions.batchAudience(b.id)) audience.add(u);
    const institute = await this.s.settings.get('institute');
    if (audience.size)
      await this.s.notifier.notify({
        template: 'ptm.published',
        params: { title: e.title, date: formatDay(e.date), institute: institute.name },
        userIds: [...audience],
        source: `ptm:${id}`,
      });
    return { event, notified: audience.size };
  }

  async cancel(id: number, reason: string | null): Promise<PtmEvent> {
    const e = await this.row(id);
    if (e.status === 'cancelled') conflict('This meeting is already cancelled.');
    await this.db
      .update(ptmEvents)
      .set({ status: 'cancelled', cancelReason: reason })
      .where(eq(ptmEvents.id, id));
    if (e.status === 'published' && e.date >= this.today()) {
      const booked = await this.db
        .select({ bookedBy: ptmSlots.bookedBy, teacherId: ptmSlots.teacherId })
        .from(ptmSlots)
        .where(and(eq(ptmSlots.eventId, id), eq(ptmSlots.status, 'booked')));
      const userIds = [
        ...new Set(booked.flatMap((b) => [b.teacherId, ...(b.bookedBy ? [b.bookedBy] : [])])),
      ];
      const institute = await this.s.settings.get('institute');
      if (userIds.length)
        await this.s.notifier.notify({
          template: 'ptm.cancelled',
          params: {
            title: e.title,
            date: formatDay(e.date),
            reason: reason ? `${reason}.`.replace(/\.\.$/, '.') : 'We will share a new date soon.',
            institute: institute.name,
          },
          userIds,
          source: `ptm:${id}:cancel`,
        });
    }
    return this.get(id);
  }

  private async slot(slotId: number) {
    const [r] = await this.db
      .select({ slot: ptmSlots, event: ptmEvents })
      .from(ptmSlots)
      .innerJoin(ptmEvents, eq(ptmEvents.id, ptmSlots.eventId))
      .where(eq(ptmSlots.id, slotId));
    if (!r) notFound('Slot');
    return r;
  }

  /** Staff, or the slot's own teacher, can take a free slot out of booking (a break). */
  async setBlocked(slotId: number, blocked: boolean, who: PtmActor): Promise<PtmSlot> {
    const { slot, event } = await this.slot(slotId);
    if (!who.canManage && slot.teacherId !== who.id) forbidden();
    if (event.status === 'cancelled') conflict('This meeting is cancelled.');
    if (slot.status === 'booked')
      conflict('A parent has booked this time. Cancel the booking first.');
    await this.db
      .update(ptmSlots)
      .set({ status: blocked ? 'blocked' : 'open' })
      .where(eq(ptmSlots.id, slotId));
    return (await this.slotsFor(and(eq(ptmSlots.id, slotId))))[0]!;
  }

  // ---------------- Families ----------------

  private async familyStudents(userId: number, role: string) {
    const ids = await this.admissions.myStudentIds(userId, role);
    if (!ids.length) return [];
    return this.db
      .select({ id: students.id, name: students.name, batchId: enrollments.batchId })
      .from(students)
      .innerJoin(enrollments, eq(enrollments.studentId, students.id))
      .where(
        and(
          inArray(students.id, ids),
          eq(enrollments.status, 'active'),
          eq(students.status, 'active'),
        ),
      );
  }

  /** Published meetings from today on that any of the family's children can book. */
  async familyEvents(userId: number, role: string): Promise<PtmFamilyEvent[]> {
    const kids = await this.familyStudents(userId, role);
    if (!kids.length) return [];
    const batchIds = [...new Set(kids.map((k) => k.batchId))];
    const rows = await this.db
      .selectDistinct({ e: ptmEvents })
      .from(ptmEvents)
      .innerJoin(ptmEventBatches, eq(ptmEventBatches.eventId, ptmEvents.id))
      .where(
        and(
          inArray(ptmEventBatches.batchId, batchIds),
          eq(ptmEvents.status, 'published'),
          gte(ptmEvents.date, this.today()),
        ),
      )
      .orderBy(asc(ptmEvents.date));
    const events = await this.decorate(rows.map((r) => r.e));
    if (!events.length) return [];
    const kidIds = [...new Set(kids.map((k) => k.id))];
    const [slots, subjectRows] = await Promise.all([
      this.db
        .select({
          id: ptmSlots.id,
          eventId: ptmSlots.eventId,
          teacherId: ptmSlots.teacherId,
          startTime: ptmSlots.startTime,
          endTime: ptmSlots.endTime,
          status: ptmSlots.status,
        })
        .from(ptmSlots)
        .where(
          inArray(
            ptmSlots.eventId,
            events.map((e) => e.id),
          ),
        )
        .orderBy(asc(ptmSlots.startTime)),
      this.db
        .select({
          batchId: batchTeachers.batchId,
          teacherId: batchTeachers.teacherId,
          subject: subjects.name,
        })
        .from(batchTeachers)
        .innerJoin(subjects, eq(subjects.id, batchTeachers.subjectId))
        .where(inArray(batchTeachers.batchId, batchIds)),
    ]);
    const bookings = await this.slotsFor(
      and(
        inArray(
          ptmSlots.eventId,
          events.map((e) => e.id),
        ),
        eq(ptmSlots.status, 'booked'),
        inArray(ptmSlots.studentId, kidIds),
      ),
    );
    return events.map((e) => {
      const eventBatchIds = new Set(e.batches.map((b) => b.id));
      const eligible = kids.filter((k) => eventBatchIds.has(k.batchId));
      const eligibleBatches = new Set(eligible.map((k) => k.batchId));
      return {
        ...e,
        students: [...new Map(eligible.map((k) => [k.id, { id: k.id, name: k.name }])).values()],
        teachers: e.teachers.map((t) => ({
          ...t,
          subjects: [
            ...new Set(
              subjectRows
                .filter((r) => r.teacherId === t.id && eligibleBatches.has(r.batchId))
                .map((r) => r.subject),
            ),
          ].sort(),
          slots: slots
            .filter((s) => s.eventId === e.id && s.teacherId === t.id && s.status !== 'blocked')
            .map((s) => ({
              id: s.id,
              startTime: s.startTime,
              endTime: s.endTime,
              free: s.status === 'open',
            })),
        })),
        // The teacher's notes are for staff only.
        bookings: bookings.filter((b) => b.eventId === e.id).map((b) => ({ ...b, outcome: null })),
      };
    });
  }

  /** A parent books one slot per teacher for each child, at times that don't clash. */
  async book(
    user: { id: number; role: string; name: string },
    slotId: number,
    studentId: number,
    note: string | null,
  ): Promise<PtmSlot> {
    if (user.role !== 'parent') forbidden('Parents book meetings from the parent app.');
    const kids = await this.familyStudents(user.id, user.role);
    const kid = kids.filter((k) => k.id === studentId);
    if (!kid.length) forbidden('This student is not linked to your account.');
    const { slot, event } = await this.slot(slotId);
    if (event.status !== 'published') conflict('Booking is not open for this meeting.');
    const start = istDateTime(event.date, slot.startTime);
    if (start.getTime() <= this.s.now().getTime()) conflict('This time has already passed.');
    const [inBatch] = await this.db
      .select({ id: ptmEventBatches.batchId })
      .from(ptmEventBatches)
      .where(
        and(
          eq(ptmEventBatches.eventId, event.id),
          inArray(
            ptmEventBatches.batchId,
            kid.map((k) => k.batchId),
          ),
        ),
      );
    if (!inBatch) forbidden("This meeting isn't for your child's batch.");
    if (slot.status !== 'open') conflict('Someone has just booked this time. Pick another.');

    const mine = await this.db
      .select({ teacherId: ptmSlots.teacherId, startTime: ptmSlots.startTime })
      .from(ptmSlots)
      .where(
        and(
          eq(ptmSlots.eventId, event.id),
          eq(ptmSlots.studentId, studentId),
          eq(ptmSlots.status, 'booked'),
        ),
      );
    if (mine.some((m) => m.teacherId === slot.teacherId))
      conflict('You already have a time with this teacher. Cancel it first to change it.');
    // Every teacher's slots in one meeting share the same times, so a clash starts together.
    if (mine.some((m) => m.startTime === slot.startTime))
      conflict('You have another meeting at this time.');

    const res = await this.db
      .update(ptmSlots)
      .set({
        status: 'booked',
        studentId,
        bookedBy: user.id,
        bookedAt: this.s.now(),
        note,
        attended: null,
        outcome: null,
        remindedAt: null,
      })
      .where(and(eq(ptmSlots.id, slotId), eq(ptmSlots.status, 'open')));
    if (!res[0].affectedRows) conflict('Someone has just booked this time. Pick another.');

    const booked = (await this.slotsFor(and(eq(ptmSlots.id, slotId))))[0]!;
    await this.s.notifier.notify({
      template: 'ptm.booked',
      params: {
        teacher: booked.teacherName,
        date: formatDay(event.date),
        time: clock(slot.startTime),
      },
      userIds: [user.id],
      source: `ptm-slot:${slotId}`,
    });
    await this.s.notifier.notify({
      template: 'ptm.teacher_booked',
      params: {
        student: booked.studentName ?? 'A student',
        date: formatDay(event.date),
        time: clock(slot.startTime),
      },
      userIds: [slot.teacherId],
      channels: ['push'],
      source: `ptm-slot:${slotId}`,
    });
    return booked;
  }

  /** The parent who booked, or the office, can free the time until it starts. */
  async cancelBooking(slotId: number, who: PtmActor): Promise<PtmSlot> {
    const { slot, event } = await this.slot(slotId);
    if (slot.status !== 'booked') conflict('This time is not booked.');
    if (!who.canManage) {
      if (slot.bookedBy !== who.id) {
        const mine = await this.admissions.myStudentIds(who.id, who.role);
        if (who.role !== 'parent' || !slot.studentId || !mine.includes(slot.studentId)) forbidden();
      }
      if (istDateTime(event.date, slot.startTime).getTime() <= this.s.now().getTime())
        conflict('This meeting has already started.');
    }
    await this.db
      .update(ptmSlots)
      .set({
        status: 'open',
        studentId: null,
        bookedBy: null,
        bookedAt: null,
        note: null,
        remindedAt: null,
      })
      .where(eq(ptmSlots.id, slotId));
    return (await this.slotsFor(and(eq(ptmSlots.id, slotId))))[0]!;
  }

  // ---------------- Teachers ----------------

  /** A teacher's meetings from a week ago on, with their own slots. */
  async teacherSchedule(teacherId: number): Promise<PtmTeacherDay[]> {
    const rows = await this.db
      .select({ e: ptmEvents })
      .from(ptmEvents)
      .innerJoin(ptmEventTeachers, eq(ptmEventTeachers.eventId, ptmEvents.id))
      .where(
        and(
          eq(ptmEventTeachers.teacherId, teacherId),
          ne(ptmEvents.status, 'draft'),
          gte(ptmEvents.date, addDays(this.today(), -7)),
        ),
      )
      .orderBy(asc(ptmEvents.date));
    const events = await this.decorate(rows.map((r) => r.e));
    if (!events.length) return [];
    const slots = await this.slotsFor(
      and(
        inArray(
          ptmSlots.eventId,
          events.map((e) => e.id),
        ),
        eq(ptmSlots.teacherId, teacherId),
      ),
    );
    return events.map((e) => ({ ...e, slots: slots.filter((s) => s.eventId === e.id) }));
  }

  async recordOutcome(
    slotId: number,
    body: { attended: boolean; outcome: string | null },
    who: PtmActor,
  ): Promise<PtmSlot> {
    const { slot, event } = await this.slot(slotId);
    if (!who.canManage && slot.teacherId !== who.id) forbidden();
    if (slot.status !== 'booked') conflict('Nobody booked this time.');
    if (istDateTime(event.date, slot.startTime).getTime() > this.s.now().getTime())
      conflict('You can note how it went once the meeting has started.');
    await this.db
      .update(ptmSlots)
      .set({ attended: body.attended, outcome: body.outcome })
      .where(eq(ptmSlots.id, slotId));
    return (await this.slotsFor(and(eq(ptmSlots.id, slotId))))[0]!;
  }

  // ---------------- Reminders ----------------

  /** The evening before, each family with a booking gets one reminder per slot. */
  async remindTomorrow(date: string): Promise<number> {
    const tomorrow = addDays(date, 1);
    const due = await this.db
      .select({
        id: ptmSlots.id,
        bookedBy: ptmSlots.bookedBy,
        startTime: ptmSlots.startTime,
        teacherName: users.name,
        studentName: students.name,
        mode: ptmEvents.mode,
        location: ptmEvents.location,
      })
      .from(ptmSlots)
      .innerJoin(ptmEvents, eq(ptmEvents.id, ptmSlots.eventId))
      .innerJoin(users, eq(users.id, ptmSlots.teacherId))
      .leftJoin(students, eq(students.id, ptmSlots.studentId))
      .where(
        and(
          eq(ptmEvents.date, tomorrow),
          eq(ptmEvents.status, 'published'),
          eq(ptmSlots.status, 'booked'),
          isNull(ptmSlots.remindedAt),
        ),
      );
    for (const d of due) {
      if (d.bookedBy)
        await this.s.notifier.notify({
          template: 'ptm.reminder',
          params: {
            teacher: d.teacherName,
            student: d.studentName ?? 'your child',
            date: formatDay(tomorrow),
            time: clock(d.startTime),
            place:
              d.mode === 'video'
                ? 'by video call (the link is in the app)'
                : (d.location ?? PTM_MODE_LABELS.in_person.toLowerCase()),
          },
          userIds: [d.bookedBy],
          source: `ptm-slot:${d.id}:remind`,
        });
      await this.db.update(ptmSlots).set({ remindedAt: this.s.now() }).where(eq(ptmSlots.id, d.id));
    }
    return due.length;
  }
}
