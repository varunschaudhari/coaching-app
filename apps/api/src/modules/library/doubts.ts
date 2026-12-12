import {
  doubtKeywords,
  doubtSimilarity,
  type Doubt,
  type DoubtDetail,
  type DoubtStats,
  type DoubtStatus,
  type MyDoubts,
  type SimilarDoubt,
} from '@coaching/types';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  batchTeachers,
  batches,
  chapters,
  doubtMessages,
  doubts,
  enrollments,
  students,
  subjects,
  users,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService } from '../attendance/service';
import type { FileReader, FilesService } from '../files/service';
import type { Assigner } from '../homework/service';

type Row = typeof doubts.$inferSelect;

export interface Me {
  id: number;
  role: string;
}

/**
 * Doubt solving. A student (or a parent for a child) asks with a photo, a subject and a
 * chapter; it goes to whoever teaches that subject to the student's batch. Teachers answer in
 * text, photos or a voice note, and the student marks it resolved or asks a follow-up.
 */
export class DoubtsService {
  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
    private readonly attendance: AttendanceService,
    private readonly files: FilesService,
  ) {
    files.access.doubt_message = (id, who) => this.canReadMessage(id, who);
  }

  private get db() {
    return this.s.db;
  }

  // ---------------- Access ----------------

  private async row(id: number): Promise<Row> {
    const [d] = await this.db.select().from(doubts).where(eq(doubts.id, id));
    if (!d) notFound('Doubt');
    return d;
  }

  /** Teachers see doubts given to them and any in the batches they teach. */
  private async staffCanSee(d: Row, who: Assigner) {
    if (who.canManage || d.assignedTo === who.id) return true;
    if (who.role !== 'teacher' || !d.batchId) return false;
    return (await this.attendance.teacherBatchIds(who.id)).includes(d.batchId);
  }

  async checkStaff(id: number, who: Assigner) {
    const d = await this.row(id);
    if (!(await this.staffCanSee(d, who))) forbidden('This doubt is for another teacher.');
    return d;
  }

  async checkFamily(id: number, me: Me) {
    const d = await this.row(id);
    const mine = await this.admissions.myStudentIds(me.id, me.role);
    if (!mine.includes(d.studentId)) forbidden();
    return d;
  }

  private async canReadMessage(messageId: number, who: FileReader) {
    if (who.isStaff) return true;
    const [m] = await this.db
      .select({ studentId: doubts.studentId })
      .from(doubtMessages)
      .innerJoin(doubts, eq(doubts.id, doubtMessages.doubtId))
      .where(eq(doubtMessages.id, messageId));
    if (!m) return false;
    return (await this.admissions.myStudentIds(who.userId, who.role)).includes(m.studentId);
  }

  // ---------------- Reading ----------------

  private async hydrate(rows: Row[]): Promise<Doubt[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const chapterIds = [...new Set(rows.map((r) => r.chapterId).filter((x): x is number => !!x))];
    const batchIds = [...new Set(rows.map((r) => r.batchId).filter((x): x is number => !!x))];
    const userIds = [...new Set(rows.map((r) => r.assignedTo).filter((x): x is number => !!x))];
    const [kids, subs, chaps, bats, staff, counts, firstMsgs] = await Promise.all([
      this.db
        .select({ id: students.id, name: students.name })
        .from(students)
        .where(inArray(students.id, [...new Set(rows.map((r) => r.studentId))])),
      this.db
        .select({ id: subjects.id, name: subjects.name, color: subjects.color })
        .from(subjects)
        .where(inArray(subjects.id, [...new Set(rows.map((r) => r.subjectId))])),
      chapterIds.length
        ? this.db
            .select({ id: chapters.id, name: chapters.name })
            .from(chapters)
            .where(inArray(chapters.id, chapterIds))
        : Promise.resolve([]),
      batchIds.length
        ? this.db
            .select({ id: batches.id, name: batches.name })
            .from(batches)
            .where(inArray(batches.id, batchIds))
        : Promise.resolve([]),
      userIds.length
        ? this.db
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(inArray(users.id, userIds))
        : Promise.resolve([]),
      this.db
        .select({ d: doubtMessages.doubtId, n: sql<number>`count(*)` })
        .from(doubtMessages)
        .where(inArray(doubtMessages.doubtId, ids))
        .groupBy(doubtMessages.doubtId),
      this.db
        .select({ id: sql<number>`min(${doubtMessages.id})`, d: doubtMessages.doubtId })
        .from(doubtMessages)
        .where(inArray(doubtMessages.doubtId, ids))
        .groupBy(doubtMessages.doubtId),
    ]);
    const fileMap = await this.files.refsFor(
      'doubt_message',
      firstMsgs.map((m) => Number(m.id)),
    );
    return rows.map((r) => {
      const sub = subs.find((x) => x.id === r.subjectId);
      const first = firstMsgs.find((m) => m.d === r.id);
      return {
        id: r.id,
        studentId: r.studentId,
        studentName: kids.find((k) => k.id === r.studentId)?.name ?? '',
        batchName: bats.find((b) => b.id === r.batchId)?.name ?? null,
        subjectId: r.subjectId,
        subjectName: sub?.name ?? '',
        subjectColor: sub?.color ?? null,
        chapterId: r.chapterId,
        chapterName: chaps.find((c) => c.id === r.chapterId)?.name ?? null,
        text: r.text,
        status: r.status,
        assignedToId: r.assignedTo,
        assignedToName: staff.find((u) => u.id === r.assignedTo)?.name ?? null,
        createdAt: r.createdAt.toISOString(),
        firstAnsweredAt: r.firstAnsweredAt?.toISOString() ?? null,
        lastActivityAt: r.lastActivityAt.toISOString(),
        messages: Number(counts.find((c) => c.d === r.id)?.n ?? 0),
        hasFiles: !!first && (fileMap.get(Number(first.id))?.length ?? 0) > 0,
      };
    });
  }

  /** The teacher's inbox: open doubts first, oldest first, then the rest by latest activity. */
  async list(
    q: { status?: DoubtStatus; subjectId?: number; scope: 'mine' | 'all' },
    who: Assigner,
  ): Promise<Doubt[]> {
    const where: SQL[] = [];
    if (q.status) where.push(eq(doubts.status, q.status));
    if (q.subjectId) where.push(eq(doubts.subjectId, q.subjectId));
    const teaching = who.role === 'teacher' ? await this.attendance.teacherBatchIds(who.id) : [];
    const inMyBatches = teaching.length ? inArray(doubts.batchId, teaching) : undefined;
    if (q.scope === 'mine' || !who.canManage) {
      const unclaimedHere = inMyBatches ? and(isNull(doubts.assignedTo), inMyBatches) : undefined;
      const visible =
        q.scope === 'mine'
          ? or(eq(doubts.assignedTo, who.id), unclaimedHere)
          : or(eq(doubts.assignedTo, who.id), inMyBatches);
      where.push(visible!);
    }
    const rows = await this.db
      .select()
      .from(doubts)
      .where(and(...where))
      .orderBy(
        sql`case when ${doubts.status} = 'open' then 0 else 1 end`,
        sql`case when ${doubts.status} = 'open' then ${doubts.lastActivityAt} end asc`,
        desc(doubts.lastActivityAt),
      )
      .limit(300);
    return this.hydrate(rows);
  }

  async get(id: number): Promise<DoubtDetail> {
    const d = await this.row(id);
    const [base] = await this.hydrate([d]);
    const msgs = await this.db
      .select({
        id: doubtMessages.id,
        authorId: doubtMessages.authorId,
        authorName: users.name,
        fromStaff: doubtMessages.fromStaff,
        body: doubtMessages.body,
        createdAt: doubtMessages.createdAt,
      })
      .from(doubtMessages)
      .leftJoin(users, eq(users.id, doubtMessages.authorId))
      .where(eq(doubtMessages.doubtId, id))
      .orderBy(asc(doubtMessages.createdAt), asc(doubtMessages.id));
    const fileMap = await this.files.refsFor(
      'doubt_message',
      msgs.map((m) => m.id),
    );
    return {
      ...base!,
      thread: msgs.map((m) => ({
        id: m.id,
        authorId: m.authorId,
        authorName: m.authorName ?? (m.fromStaff ? 'Teacher' : base!.studentName),
        fromStaff: m.fromStaff,
        body: m.body,
        files: fileMap.get(m.id) ?? [],
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async mine(me: Me): Promise<MyDoubts> {
    const ids = await this.admissions.myStudentIds(me.id, me.role);
    if (!ids.length) return { students: [] };
    const kids = await this.db
      .select({ id: students.id, name: students.name })
      .from(students)
      .where(inArray(students.id, ids));
    const rows = await this.db
      .select()
      .from(doubts)
      .where(inArray(doubts.studentId, ids))
      .orderBy(desc(doubts.lastActivityAt))
      .limit(300);
    const all = await this.hydrate(rows);
    return {
      students: kids.map((k) => ({
        id: k.id,
        name: k.name,
        items: all.filter((d) => d.studentId === k.id),
      })),
    };
  }

  /** Answered doubts that look like this one, so a student may find the answer already there. */
  async similar(
    q: { subjectId: number; chapterId?: number | null; text: string },
    excludeId?: number,
  ): Promise<SimilarDoubt[]> {
    const words = doubtKeywords(q.text);
    if (!words.length) return [];
    const rows = await this.db
      .select({
        id: doubts.id,
        text: doubts.text,
        keywords: doubts.keywords,
        chapterId: doubts.chapterId,
      })
      .from(doubts)
      .where(
        and(
          eq(doubts.subjectId, q.subjectId),
          isNotNull(doubts.firstAnsweredAt),
          excludeId ? ne(doubts.id, excludeId) : undefined,
        ),
      )
      .orderBy(desc(doubts.createdAt))
      .limit(500);
    const me = { words, chapterId: q.chapterId ?? null };
    const top = rows
      .map((r) => ({
        ...r,
        score: doubtSimilarity(me, {
          words: r.keywords.split(' ').filter(Boolean),
          chapterId: r.chapterId,
        }),
      }))
      .filter((r) => r.score >= 0.4)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    if (!top.length) return [];
    const ids = top.map((t) => t.id);
    const [answers, chaps] = await Promise.all([
      this.db
        .select({
          id: doubtMessages.id,
          d: doubtMessages.doubtId,
          body: doubtMessages.body,
          by: users.name,
        })
        .from(doubtMessages)
        .leftJoin(users, eq(users.id, doubtMessages.authorId))
        .where(and(inArray(doubtMessages.doubtId, ids), eq(doubtMessages.fromStaff, true)))
        .orderBy(asc(doubtMessages.id)),
      this.db
        .select({ id: chapters.id, name: chapters.name })
        .from(chapters)
        .where(
          inArray(
            chapters.id,
            top.map((t) => t.chapterId ?? 0),
          ),
        ),
    ]);
    const answerFiles = await this.files.refsFor(
      'doubt_message',
      answers.map((a) => a.id),
    );
    return top.map((t) => {
      const a = answers.find((x) => x.d === t.id);
      return {
        id: t.id,
        text: t.text,
        chapterName: chaps.find((c) => c.id === t.chapterId)?.name ?? null,
        answer: a?.body ?? null,
        answerHasFiles: !!a && (answerFiles.get(a.id)?.length ?? 0) > 0,
        answeredByName: a?.by ?? null,
        score: t.score,
      };
    });
  }

  /** For the owner: what is waiting, and how quickly each teacher answers. */
  async stats(): Promise<DoubtStats> {
    const since = new Date(this.s.now().getTime() - 30 * 24 * 60 * 60_000);
    const [open] = await this.db
      .select({ n: sql<number>`count(*)`, oldest: sql<Date | null>`min(${doubts.createdAt})` })
      .from(doubts)
      .where(eq(doubts.status, 'open'));
    const openBy = await this.db
      .select({ id: doubts.assignedTo, n: sql<number>`count(*)` })
      .from(doubts)
      .where(and(eq(doubts.status, 'open'), isNotNull(doubts.assignedTo)))
      .groupBy(doubts.assignedTo);
    const answeredBy = await this.db
      .select({
        id: doubts.firstAnsweredBy,
        n: sql<number>`count(*)`,
        avg: sql<number>`avg(timestampdiff(second, ${doubts.createdAt}, ${doubts.firstAnsweredAt}))`,
      })
      .from(doubts)
      .where(and(isNotNull(doubts.firstAnsweredBy), gte(doubts.firstAnsweredAt, since)))
      .groupBy(doubts.firstAnsweredBy);
    const ids = [
      ...new Set([...openBy, ...answeredBy].map((r) => r.id).filter((x): x is number => !!x)),
    ];
    const people = ids.length
      ? await this.db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, ids))
      : [];
    const oldest = open?.oldest ? new Date(open.oldest as unknown as string | Date) : null;
    return {
      open: Number(open?.n ?? 0),
      oldestOpenAt: oldest && !Number.isNaN(oldest.getTime()) ? oldest.toISOString() : null,
      teachers: ids
        .map((id) => {
          const a = answeredBy.find((r) => r.id === id);
          return {
            teacherId: id,
            name: people.find((p) => p.id === id)?.name ?? '',
            open: Number(openBy.find((r) => r.id === id)?.n ?? 0),
            answered: Number(a?.n ?? 0),
            avgFirstAnswerMinutes: a?.avg != null ? Math.round(Number(a.avg) / 60) : null,
          };
        })
        .sort((x, y) => (x.avgFirstAnswerMinutes ?? 1e9) - (y.avgFirstAnswerMinutes ?? 1e9)),
    };
  }

  // ---------------- Writing ----------------

  /** The batch of the student's that has this subject, and who teaches it there. */
  private async route(studentId: number, subjectId: number) {
    const active = await this.db
      .select({ batchId: enrollments.batchId })
      .from(enrollments)
      .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'active')));
    const ids = active.map((a) => a.batchId);
    if (!ids.length) return { batchId: null, teacherId: null };
    const [t] = await this.db
      .select({ batchId: batchTeachers.batchId, teacherId: batchTeachers.teacherId })
      .from(batchTeachers)
      .where(and(inArray(batchTeachers.batchId, ids), eq(batchTeachers.subjectId, subjectId)));
    return t ?? { batchId: ids[0]!, teacherId: null };
  }

  async ask(
    body: {
      studentId?: number;
      subjectId: number;
      chapterId?: number | null;
      text: string;
      fileIds: number[];
    },
    me: Me,
  ): Promise<DoubtDetail> {
    const mine = await this.admissions.myStudentIds(me.id, me.role);
    if (!mine.length) forbidden('Only students and parents can ask doubts.');
    const studentId = body.studentId ?? (mine.length === 1 ? mine[0] : undefined);
    if (!studentId) badRequest('Say which child this is for.');
    if (!mine.includes(studentId)) forbidden();
    const [subject] = await this.db.select().from(subjects).where(eq(subjects.id, body.subjectId));
    if (!subject) badRequest('Pick a subject.');
    if (body.chapterId) {
      const [ch] = await this.db.select().from(chapters).where(eq(chapters.id, body.chapterId));
      if (!ch || ch.subjectId !== body.subjectId) badRequest('That chapter is not in the subject.');
    }
    const { batchId, teacherId } = await this.route(studentId, body.subjectId);
    const now = this.s.now();
    const [row] = await this.db
      .insert(doubts)
      .values({
        studentId,
        batchId,
        subjectId: body.subjectId,
        chapterId: body.chapterId ?? null,
        text: body.text,
        keywords: doubtKeywords(body.text).join(' ').slice(0, 1000),
        assignedTo: teacherId,
        askedBy: me.id,
        lastActivityAt: now,
        createdAt: now,
      })
      .$returningId();
    const [msg] = await this.db
      .insert(doubtMessages)
      .values({
        doubtId: row!.id,
        authorId: me.id,
        fromStaff: false,
        body: body.text,
        createdAt: now,
      })
      .$returningId();
    await this.files.attach('doubt_message', msg!.id, body.fileIds, me.id);
    if (teacherId) await this.tellTeacher(teacherId, studentId, subject.name, row!.id);
    return this.get(row!.id);
  }

  private async tellTeacher(teacherId: number, studentId: number, subject: string, id: number) {
    const [st] = await this.db
      .select({ name: students.name })
      .from(students)
      .where(eq(students.id, studentId));
    await this.s.notifier.notify({
      template: 'doubt.asked',
      params: { student: st?.name ?? 'A student', subject },
      userIds: [teacherId],
      channels: ['push'],
      source: `doubt:${id}`,
    });
  }

  /** A teacher answers, or the family asks a follow-up. */
  async reply(
    id: number,
    body: { body: string | null; fileIds: number[] },
    me: Me,
    staff: Assigner | null,
  ): Promise<DoubtDetail> {
    const d = staff ? await this.checkStaff(id, staff) : await this.checkFamily(id, me);
    const now = this.s.now();
    const [msg] = await this.db
      .insert(doubtMessages)
      .values({ doubtId: id, authorId: me.id, fromStaff: !!staff, body: body.body, createdAt: now })
      .$returningId();
    await this.files.attach('doubt_message', msg!.id, body.fileIds, me.id);
    const [subject] = await this.db
      .select({ name: subjects.name })
      .from(subjects)
      .where(eq(subjects.id, d.subjectId));
    if (staff) {
      await this.db
        .update(doubts)
        .set({
          status: 'answered',
          assignedTo: d.assignedTo ?? me.id,
          firstAnsweredAt: d.firstAnsweredAt ?? now,
          firstAnsweredBy: d.firstAnsweredBy ?? me.id,
          lastActivityAt: now,
        })
        .where(eq(doubts.id, id));
      const [ch] = d.chapterId
        ? await this.db
            .select({ name: chapters.name })
            .from(chapters)
            .where(eq(chapters.id, d.chapterId))
        : [];
      await this.s.notifier.notify({
        template: 'doubt.answered',
        params: { chapter: ch?.name ?? subject?.name ?? 'your subject' },
        userIds: await this.admissions.studentAudience([d.studentId]),
        channels: ['push'],
        source: `doubt:${id}`,
      });
    } else {
      // A follow-up puts it back in the teacher's queue.
      await this.db
        .update(doubts)
        .set({ status: 'open', resolvedAt: null, lastActivityAt: now })
        .where(eq(doubts.id, id));
      if (d.assignedTo) await this.tellTeacher(d.assignedTo, d.studentId, subject?.name ?? '', id);
    }
    return this.get(id);
  }

  async resolve(id: number, me: Me, staff: Assigner | null): Promise<DoubtDetail> {
    const d = staff ? await this.checkStaff(id, staff) : await this.checkFamily(id, me);
    if (d.status === 'resolved') return this.get(id);
    if (!staff && !d.firstAnsweredAt)
      conflict('No teacher has answered yet. You can delete the doubt instead.');
    await this.db
      .update(doubts)
      .set({ status: 'resolved', resolvedAt: this.s.now(), lastActivityAt: this.s.now() })
      .where(eq(doubts.id, id));
    return this.get(id);
  }

  /** The owner hands a doubt to another teacher, or back to the batch's teachers. */
  async assign(id: number, teacherId: number | null): Promise<DoubtDetail> {
    const d = await this.row(id);
    if (teacherId) {
      const [u] = await this.db.select().from(users).where(eq(users.id, teacherId));
      if (!u || u.role !== 'teacher' || !u.isActive) badRequest('Pick an active teacher.');
    }
    await this.db.update(doubts).set({ assignedTo: teacherId }).where(eq(doubts.id, id));
    if (teacherId && teacherId !== d.assignedTo && d.status === 'open') {
      const [subject] = await this.db
        .select({ name: subjects.name })
        .from(subjects)
        .where(eq(subjects.id, d.subjectId));
      await this.tellTeacher(teacherId, d.studentId, subject?.name ?? '', id);
    }
    return this.get(id);
  }

  /** The family takes back a doubt nobody has answered yet. */
  async withdraw(id: number, me: Me) {
    const d = await this.checkFamily(id, me);
    if (d.firstAnsweredAt) conflict('A teacher has already answered this doubt.');
    const msgs = await this.db
      .select({ id: doubtMessages.id })
      .from(doubtMessages)
      .where(eq(doubtMessages.doubtId, id));
    for (const m of msgs) await this.files.attach('doubt_message', m.id, [], me.id);
    await this.db.delete(doubts).where(eq(doubts.id, id));
  }

  /** Open doubts waiting on a teacher, for the dashboard. */
  async openFor(who: Assigner): Promise<number> {
    const where: SQL[] = [eq(doubts.status, 'open')];
    if (!who.canManage) {
      const teaching = await this.attendance.teacherBatchIds(who.id);
      where.push(
        teaching.length
          ? or(
              eq(doubts.assignedTo, who.id),
              and(isNull(doubts.assignedTo), inArray(doubts.batchId, teaching)),
            )!
          : eq(doubts.assignedTo, who.id),
      );
    }
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(doubts)
      .where(and(...where));
    return Number(r?.n ?? 0);
  }
}
