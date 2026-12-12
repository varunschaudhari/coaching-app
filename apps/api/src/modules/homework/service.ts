import {
  addDays,
  istDate,
  type checkHomeworkBodySchema,
  type Grade,
  type Homework,
  type HomeworkDetail,
  type HomeworkInput,
  type MyHomework,
  type Submission,
  type SubmissionStatus,
} from '@coaching/types';
import { and, desc, eq, gte, inArray, lt, lte, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Services } from '../../core/services';
import {
  batches,
  enrollments,
  homework,
  homeworkBatches,
  homeworkSubmissions,
  students,
  subjects,
  users,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService } from '../attendance/service';
import type { FileReader, FilesService } from '../files/service';

export interface Assigner {
  id: number;
  role: string;
  canManage: boolean;
}

type Row = typeof homework.$inferSelect;
type CheckInput = z.output<typeof checkHomeworkBodySchema>;

const fmtDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

export class HomeworkService {
  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
    private readonly attendance: AttendanceService,
    private readonly files: FilesService,
  ) {
    files.access.homework = (id, who) => this.canRead(id, who);
    files.access.submission = (id, who) => this.canReadSubmission(id, who);
  }

  private get db() {
    return this.s.db;
  }

  today() {
    return istDate(this.s.now());
  }

  // ---------------- Access ----------------

  private async row(id: number): Promise<Row> {
    const [h] = await this.db.select().from(homework).where(eq(homework.id, id));
    if (!h) notFound('Homework');
    return h;
  }

  private async batchIdsOf(id: number) {
    const rows = await this.db
      .select({ id: homeworkBatches.batchId })
      .from(homeworkBatches)
      .where(eq(homeworkBatches.homeworkId, id));
    return rows.map((r) => r.id);
  }

  /** Teachers manage homework for the batches they teach, and homework they set. */
  async checkAccess(h: { id: number; createdBy: number | null }, who: Assigner) {
    if (who.canManage || h.createdBy === who.id) return;
    if (who.role !== 'teacher') forbidden();
    const mine = await this.attendance.teacherBatchIds(who.id);
    const ids = await this.batchIdsOf(h.id);
    if (!ids.some((b) => mine.includes(b)))
      forbidden('This homework is for batches you do not teach.');
  }

  private async canRead(id: number, who: FileReader) {
    if (who.isStaff) return true;
    const mine = await this.admissions.myBatchIds(who.userId, who.role);
    const ids = await this.batchIdsOf(id);
    return ids.some((b) => mine.includes(b));
  }

  private async canReadSubmission(id: number, who: FileReader) {
    if (who.isStaff) return true;
    const [sub] = await this.db
      .select({ studentId: homeworkSubmissions.studentId })
      .from(homeworkSubmissions)
      .where(eq(homeworkSubmissions.id, id));
    if (!sub) return false;
    const mine = await this.admissions.myStudentIds(who.userId, who.role);
    return mine.includes(sub.studentId);
  }

  // ---------------- Reading ----------------

  /** Students the homework is for: those in its batches on the day it was set. */
  async candidates(id: number, assignedOn: string) {
    const links = await this.db
      .select({ batchId: homeworkBatches.batchId, name: batches.name })
      .from(homeworkBatches)
      .innerJoin(batches, eq(batches.id, homeworkBatches.batchId))
      .where(eq(homeworkBatches.homeworkId, id));
    const seen = new Map<
      number,
      { id: number; name: string; admissionNo: string; batchName: string }
    >();
    for (const b of links) {
      for (const st of await this.admissions.rosterFor(b.batchId, assignedOn)) {
        if (!seen.has(st.id)) seen.set(st.id, { ...st, batchName: b.name });
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  private async hydrate(rows: Row[]): Promise<Homework[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [links, subs, creators, fileMap, counts] = await Promise.all([
      this.db
        .select({ hw: homeworkBatches.homeworkId, id: batches.id, name: batches.name })
        .from(homeworkBatches)
        .innerJoin(batches, eq(batches.id, homeworkBatches.batchId))
        .where(inArray(homeworkBatches.homeworkId, ids)),
      this.db
        .select({ id: subjects.id, name: subjects.name, color: subjects.color })
        .from(subjects)
        .where(inArray(subjects.id, [...new Set(rows.map((r) => r.subjectId))])),
      this.db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, [...new Set(rows.map((r) => r.createdBy ?? 0))])),
      this.files.refsFor('homework', ids),
      this.db
        .select({
          hw: homeworkSubmissions.homeworkId,
          submitted: sql<number>`sum(${homeworkSubmissions.status} in ('submitted','late','checked','returned') and ${homeworkSubmissions.submittedAt} is not null)`,
          late: sql<number>`sum(${homeworkSubmissions.status} = 'late')`,
          checked: sql<number>`sum(${homeworkSubmissions.status} = 'checked')`,
        })
        .from(homeworkSubmissions)
        .where(inArray(homeworkSubmissions.homeworkId, ids))
        .groupBy(homeworkSubmissions.homeworkId),
    ]);
    const out: Homework[] = [];
    for (const r of rows) {
      const sub = subs.find((x) => x.id === r.subjectId);
      const c = counts.find((x) => x.hw === r.id);
      out.push({
        id: r.id,
        title: r.title,
        description: r.description,
        subjectId: r.subjectId,
        subjectName: sub?.name ?? '',
        subjectColor: sub?.color ?? null,
        batches: links.filter((l) => l.hw === r.id).map((l) => ({ id: l.id, name: l.name })),
        dueDate: r.dueDate,
        assignedOn: r.assignedOn,
        maxMarks: r.maxMarks,
        allowLate: r.allowLate,
        files: fileMap.get(r.id) ?? [],
        createdById: r.createdBy,
        createdByName: creators.find((u) => u.id === r.createdBy)?.name ?? null,
        counts: {
          students: (await this.candidates(r.id, r.assignedOn)).length,
          submitted: Number(c?.submitted ?? 0),
          late: Number(c?.late ?? 0),
          checked: Number(c?.checked ?? 0),
        },
      });
    }
    return out;
  }

  async list(
    f: { batchId?: number; subjectId?: number; when?: 'open' | 'past'; from?: string; to?: string },
    who: Assigner,
  ): Promise<Homework[]> {
    const where: SQL[] = [];
    if (f.from) where.push(gte(homework.assignedOn, f.from));
    if (f.to) where.push(lte(homework.assignedOn, f.to));
    if (f.subjectId) where.push(eq(homework.subjectId, f.subjectId));
    if (f.when === 'open') where.push(gte(homework.dueDate, this.today()));
    if (f.when === 'past') where.push(lt(homework.dueDate, this.today()));
    if (f.batchId)
      where.push(
        sql`${homework.id} in (select homework_id from homework_batches where batch_id = ${f.batchId})`,
      );
    if (!who.canManage) {
      const mine = await this.attendance.teacherBatchIds(who.id);
      where.push(
        mine.length
          ? sql`(${homework.createdBy} = ${who.id} or ${homework.id} in (select homework_id from homework_batches where batch_id in (${sql.join(mine, sql`, `)})))`
          : eq(homework.createdBy, who.id),
      );
    }
    const rows = await this.db
      .select()
      .from(homework)
      .where(and(...where))
      .orderBy(desc(homework.dueDate), desc(homework.id))
      .limit(300);
    return this.hydrate(rows);
  }

  async get(id: number): Promise<HomeworkDetail> {
    const h = await this.row(id);
    const [base] = await this.hydrate([h]);
    return { ...base!, submissions: await this.submissions(h) };
  }

  private status(sub: typeof homeworkSubmissions.$inferSelect | undefined): SubmissionStatus {
    return sub ? sub.status : 'pending';
  }

  private async submissions(h: Row, onlyStudentIds?: number[]): Promise<Submission[]> {
    let cands = await this.candidates(h.id, h.assignedOn);
    if (onlyStudentIds) cands = cands.filter((c) => onlyStudentIds.includes(c.id));
    const rows = await this.db
      .select()
      .from(homeworkSubmissions)
      .where(eq(homeworkSubmissions.homeworkId, h.id));
    // Someone who left the batch but had already submitted still shows.
    const extra = rows.filter(
      (r) =>
        !cands.some((c) => c.id === r.studentId) &&
        (!onlyStudentIds || onlyStudentIds.includes(r.studentId)),
    );
    if (extra.length) {
      const more = await this.db
        .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
        .from(students)
        .where(
          inArray(
            students.id,
            extra.map((e) => e.studentId),
          ),
        );
      cands = [...cands, ...more.map((m) => ({ ...m, batchName: '' }))];
    }
    const fileMap = await this.files.refsFor(
      'submission',
      rows.map((r) => r.id),
    );
    const checkerIds = [...new Set(rows.map((r) => r.checkedBy).filter((x): x is number => !!x))];
    const checkers = checkerIds.length
      ? await this.db
          .select({ id: users.id, name: users.name })
          .from(users)
          .where(inArray(users.id, checkerIds))
      : [];
    return cands.map((c) => {
      const r = rows.find((x) => x.studentId === c.id);
      return {
        studentId: c.id,
        studentName: c.name,
        admissionNo: c.admissionNo,
        batchName: c.batchName,
        status: this.status(r),
        text: r?.text ?? null,
        files: r ? (fileMap.get(r.id) ?? []) : [],
        submittedAt: r?.submittedAt?.toISOString() ?? null,
        grade: (r?.grade as Grade | null) ?? null,
        marks: r?.marks ?? null,
        remark: r?.remark ?? null,
        checkedAt: r?.checkedAt?.toISOString() ?? null,
        checkedByName: checkers.find((u) => u.id === r?.checkedBy)?.name ?? null,
      };
    });
  }

  async owner(id: number) {
    const h = await this.row(id);
    return { id: h.id, createdBy: h.createdBy };
  }

  // ---------------- Writing ----------------

  async save(input: HomeworkInput, who: Assigner, id?: number): Promise<HomeworkDetail> {
    if (!who.canManage) {
      const mine = await this.attendance.teacherBatchIds(who.id);
      const foreign = input.batchIds.filter((b) => !mine.includes(b));
      if (foreign.length) forbidden('You can set homework only for batches you teach.');
    }
    const found = await this.db
      .select({ id: batches.id })
      .from(batches)
      .where(inArray(batches.id, input.batchIds));
    if (found.length !== input.batchIds.length) badRequest('One of the batches was not found.');
    const [subject] = await this.db.select().from(subjects).where(eq(subjects.id, input.subjectId));
    if (!subject) badRequest('Pick a subject.');

    let homeworkId = id;
    const values = {
      subjectId: input.subjectId,
      title: input.title,
      description: input.description,
      dueDate: input.dueDate,
      maxMarks: input.maxMarks,
      allowLate: input.allowLate,
    };
    if (id) {
      const h = await this.row(id);
      await this.checkAccess(h, who);
      if (input.dueDate < h.assignedOn) badRequest('The due date is before the day it was set.');
      await this.db.update(homework).set(values).where(eq(homework.id, id));
      await this.db.delete(homeworkBatches).where(eq(homeworkBatches.homeworkId, id));
    } else {
      const today = this.today();
      if (input.dueDate < today) badRequest('The due date has already passed.');
      const [row] = await this.db
        .insert(homework)
        .values({ ...values, assignedOn: today, createdBy: who.id })
        .$returningId();
      homeworkId = row!.id;
    }
    await this.db
      .insert(homeworkBatches)
      .values(input.batchIds.map((batchId) => ({ homeworkId: homeworkId!, batchId })));
    await this.files.attach('homework', homeworkId!, input.fileIds, who.id);

    if (!id && input.notify) {
      const audience = new Set<number>();
      for (const b of input.batchIds)
        for (const u of await this.admissions.batchAudience(b)) audience.add(u);
      await this.s.notifier.notify({
        template: 'homework.assigned',
        params: { subject: subject.name, title: input.title, dueDate: fmtDate(input.dueDate) },
        userIds: [...audience],
        channels: ['push'],
        source: `homework:${homeworkId}`,
      });
    }
    return this.get(homeworkId!);
  }

  async remove(id: number, who: Assigner) {
    const h = await this.row(id);
    await this.checkAccess(h, who);
    const [n] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(homeworkSubmissions)
      .where(eq(homeworkSubmissions.homeworkId, id));
    if (Number(n?.n ?? 0) > 0) conflict('Students have already submitted this homework.');
    await this.files.attach('homework', id, [], who.id);
    await this.db.delete(homework).where(eq(homework.id, id));
    return h;
  }

  /** A student hands in homework (or a parent for their child). */
  async submit(
    id: number,
    body: { studentId?: number; text: string | null; fileIds: number[] },
    me: { id: number; role: string },
  ) {
    const h = await this.row(id);
    const mine = await this.admissions.myStudentIds(me.id, me.role);
    if (!mine.length) forbidden('Only students and parents can hand in homework.');
    const studentId = body.studentId ?? (mine.length === 1 ? mine[0] : undefined);
    if (!studentId) badRequest('Say which child this is for.');
    if (!mine.includes(studentId)) forbidden();
    const cands = await this.candidates(id, h.assignedOn);
    if (!cands.some((c) => c.id === studentId)) forbidden('This homework is not for this student.');

    const late = this.today() > h.dueDate;
    if (late && !h.allowLate) conflict('The due date has passed and late work is not accepted.');
    const [existing] = await this.db
      .select()
      .from(homeworkSubmissions)
      .where(
        and(eq(homeworkSubmissions.homeworkId, id), eq(homeworkSubmissions.studentId, studentId)),
      );
    if (existing?.status === 'checked') conflict('This homework has already been checked.');

    const values = {
      status: late ? ('late' as const) : ('submitted' as const),
      text: body.text,
      submittedAt: this.s.now(),
      submittedBy: me.id,
    };
    let subId: number;
    if (existing) {
      await this.db
        .update(homeworkSubmissions)
        .set(values)
        .where(eq(homeworkSubmissions.id, existing.id));
      subId = existing.id;
    } else {
      const [row] = await this.db
        .insert(homeworkSubmissions)
        .values({ ...values, homeworkId: id, studentId })
        .$returningId();
      subId = row!.id;
    }
    await this.files.attach('submission', subId, body.fileIds, me.id);
    const [sub] = await this.submissions(h, [studentId]);
    return sub!;
  }

  /** The teacher grades work, including work handed in on paper. */
  async check(id: number, body: CheckInput, who: Assigner) {
    const h = await this.row(id);
    await this.checkAccess(h, who);
    const cands = await this.candidates(id, h.assignedOn);
    const existing = await this.db
      .select()
      .from(homeworkSubmissions)
      .where(eq(homeworkSubmissions.homeworkId, id));
    const now = this.s.now();
    const toNotify: Array<{ studentId: number; result: string }> = [];
    for (const e of body.entries) {
      const prev = existing.find((x) => x.studentId === e.studentId);
      if (!prev && !cands.some((c) => c.id === e.studentId))
        badRequest('One of the students is not in this homework.');
      const grade = h.maxMarks === null ? (e.grade ?? null) : null;
      const marks = h.maxMarks !== null ? (e.marks ?? null) : null;
      if (!e.returned) {
        if (h.maxMarks === null && !grade) badRequest('Give each student a grade.');
        if (h.maxMarks !== null && marks === null) badRequest('Give each student marks.');
        if (marks !== null && marks > h.maxMarks!) badRequest(`Marks can be up to ${h.maxMarks}.`);
      }
      const values = {
        status: e.returned ? ('returned' as const) : ('checked' as const),
        grade,
        marks,
        remark: e.remark,
        checkedAt: now,
        checkedBy: who.id,
      };
      if (prev) {
        await this.db
          .update(homeworkSubmissions)
          .set(values)
          .where(eq(homeworkSubmissions.id, prev.id));
      } else {
        await this.db
          .insert(homeworkSubmissions)
          .values({ ...values, homeworkId: id, studentId: e.studentId });
      }
      const wasSame =
        prev?.status === values.status && prev.grade === grade && prev.marks === marks;
      if (!wasSame) {
        toNotify.push({
          studentId: e.studentId,
          result: e.returned ? 'please redo it' : (grade ?? `${marks}/${h.maxMarks}`),
        });
      }
    }
    if (body.notify) {
      for (const n of toNotify) {
        await this.s.notifier.notify({
          template: 'homework.checked',
          params: { title: h.title, grade: n.result },
          userIds: await this.admissions.studentAudience([n.studentId]),
          channels: ['push'],
          source: `homework:${id}`,
        });
      }
    }
    return this.get(id);
  }

  // ---------------- Families ----------------

  async mine(userId: number, role: string): Promise<MyHomework> {
    const ids = await this.admissions.myStudentIds(userId, role);
    if (!ids.length) return { students: [] };
    const kids = await this.db
      .select({ id: students.id, name: students.name })
      .from(students)
      .where(inArray(students.id, ids));
    const since = addDays(this.today(), -60);
    const out: MyHomework['students'] = [];
    for (const kid of kids) {
      const bIds = (
        await this.db
          .selectDistinct({ id: enrollments.batchId })
          .from(enrollments)
          .where(and(eq(enrollments.studentId, kid.id), eq(enrollments.status, 'active')))
      ).map((b) => b.id);
      if (!bIds.length) {
        out.push({ id: kid.id, name: kid.name, items: [] });
        continue;
      }
      const rows = await this.db
        .select()
        .from(homework)
        .where(
          and(
            gte(homework.dueDate, since),
            sql`${homework.id} in (select homework_id from homework_batches where batch_id in (${sql.join(bIds, sql`, `)}))`,
          ),
        )
        .orderBy(desc(homework.dueDate))
        .limit(100);
      const hydrated = await this.hydrate(rows);
      const items: MyHomework['students'][number]['items'] = [];
      for (const hw of hydrated) {
        const row = rows.find((r) => r.id === hw.id)!;
        const [sub] = await this.submissions(row, [kid.id]);
        if (sub) items.push({ ...hw, submission: sub });
      }
      out.push({ id: kid.id, name: kid.name, items });
    }
    return { students: out };
  }

  /** Open homework still to check, for the dashboard. */
  async toCheck(who: Assigner): Promise<number> {
    const where: SQL[] = [inArray(homeworkSubmissions.status, ['submitted', 'late'])];
    if (!who.canManage) {
      const mine = await this.attendance.teacherBatchIds(who.id);
      where.push(
        mine.length
          ? sql`(${homework.createdBy} = ${who.id} or ${homework.id} in (select homework_id from homework_batches where batch_id in (${sql.join(mine, sql`, `)})))`
          : eq(homework.createdBy, who.id),
      );
    }
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(homeworkSubmissions)
      .innerJoin(homework, eq(homework.id, homeworkSubmissions.homeworkId))
      .where(and(...where));
    return Number(r?.n ?? 0);
  }
}
