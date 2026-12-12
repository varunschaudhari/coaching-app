import {
  istDate,
  type SyllabusOverviewRow,
  type SyllabusProgress,
  type SyllabusSubject,
} from '@coaching/types';
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  batches,
  batchTeachers,
  chapters,
  classSessions,
  courses,
  courseSubjects,
  subjects,
  syllabusCoverage,
  topics,
  users,
} from '../../db/schema';
import { badRequest, forbidden, notFound } from '../../http';
import type { AttendanceService } from '../attendance/service';
import type { Assigner } from './service';

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const daysBetween = (a: string, b: string) =>
  (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000;
const r1 = (n: number) => Math.round(n * 10) / 10;

/**
 * How far each batch is through each subject. A topic counts as covered once a class on it is
 * marked taken, or once a teacher ticks it off by hand.
 */
export class SyllabusService {
  constructor(
    private readonly s: Services,
    private readonly attendance: AttendanceService,
  ) {}

  private get db() {
    return this.s.db;
  }

  today() {
    return istDate(this.s.now());
  }

  async visibleBatchIds(who: Assigner): Promise<number[] | null> {
    if (who.canManage) return null;
    return this.attendance.teacherBatchIds(who.id);
  }

  async checkBatch(batchId: number, who: Assigner) {
    const ids = await this.visibleBatchIds(who);
    if (ids && !ids.includes(batchId)) forbidden('You do not teach this batch.');
  }

  async progress(batchId: number): Promise<SyllabusProgress> {
    const [b] = await this.db
      .select({
        id: batches.id,
        name: batches.name,
        courseId: batches.courseId,
        courseName: courses.name,
        startsOn: batches.startsOn,
        endsOn: batches.endsOn,
      })
      .from(batches)
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(eq(batches.id, batchId));
    if (!b) notFound('Batch');

    const sessions = await this.db
      .select({
        id: classSessions.id,
        subjectId: classSessions.subjectId,
        topicId: classSessions.topicId,
        date: classSessions.date,
        startTime: classSessions.startTime,
        endTime: classSessions.endTime,
      })
      .from(classSessions)
      .where(and(eq(classSessions.batchId, batchId), eq(classSessions.status, 'completed')));
    const manual = await this.db
      .select()
      .from(syllabusCoverage)
      .where(eq(syllabusCoverage.batchId, batchId));
    const courseSubs = await this.db
      .select({ id: courseSubjects.subjectId })
      .from(courseSubjects)
      .where(eq(courseSubjects.courseId, b.courseId));
    const subjectIds = [
      ...new Set([...courseSubs.map((c) => c.id), ...sessions.map((x) => x.subjectId)]),
    ];
    const subjectRows = subjectIds.length
      ? await this.db
          .select()
          .from(subjects)
          .where(inArray(subjects.id, subjectIds))
          .orderBy(asc(subjects.name))
      : [];
    const chapterRows = subjectIds.length
      ? await this.db
          .select()
          .from(chapters)
          .where(inArray(chapters.subjectId, subjectIds))
          .orderBy(asc(chapters.sortOrder), asc(chapters.id))
      : [];
    const topicRows = chapterRows.length
      ? await this.db
          .select()
          .from(topics)
          .where(
            inArray(
              topics.chapterId,
              chapterRows.map((c) => c.id),
            ),
          )
          .orderBy(asc(topics.sortOrder), asc(topics.id))
      : [];
    const teachers = await this.db
      .select({ subjectId: batchTeachers.subjectId, name: users.name })
      .from(batchTeachers)
      .innerJoin(users, eq(users.id, batchTeachers.teacherId))
      .where(eq(batchTeachers.batchId, batchId));

    const out: SyllabusSubject[] = subjectRows.map((sub) => {
      const subSessions = sessions.filter((x) => x.subjectId === sub.id);
      const chs = chapterRows
        .filter((c) => c.subjectId === sub.id)
        .map((c) => {
          const ts = topicRows
            .filter((t) => t.chapterId === c.id)
            .map((t) => {
              const taught = subSessions.filter((x) => x.topicId === t.id);
              const m = manual.find((x) => x.topicId === t.id);
              const dates = [...taught.map((x) => x.date), ...(m ? [m.coveredOn] : [])].sort();
              return {
                id: t.id,
                name: t.name,
                coveredOn: dates[0] ?? null,
                classes: taught.length,
                manual: Boolean(m) && !taught.length,
              };
            });
          return {
            id: c.id,
            name: c.name,
            plannedHours: c.plannedHours,
            covered: ts.filter((t) => t.coveredOn).length,
            total: ts.length,
            topics: ts,
          };
        });
      const covered = chs.reduce((n, c) => n + c.covered, 0);
      const total = chs.reduce((n, c) => n + c.total, 0);
      const mins = subSessions.reduce(
        (n, x) => n + Math.max(0, minutes(x.endTime) - minutes(x.startTime)),
        0,
      );
      const last =
        subSessions
          .map((x) => x.date)
          .sort()
          .at(-1) ?? null;
      return {
        subjectId: sub.id,
        subjectName: sub.name,
        subjectColor: sub.color,
        teacherName: teachers.find((t) => t.subjectId === sub.id)?.name ?? null,
        topicsCovered: covered,
        topicsTotal: total,
        percent: total ? Math.round((covered / total) * 100) : 0,
        hoursTaken: r1(mins / 60),
        hoursPlanned: r1(chs.reduce((n, c) => n + c.plannedHours, 0)),
        lastTaught: last,
        chapters: chs,
      };
    });

    const span = daysBetween(b.startsOn, b.endsOn);
    const gone = daysBetween(b.startsOn, this.today());
    const timePercent =
      span > 0 ? Math.max(0, Math.min(100, Math.round((gone / span) * 100))) : null;
    return {
      batch: {
        id: b.id,
        name: b.name,
        courseName: b.courseName,
        startsOn: b.startsOn,
        endsOn: b.endsOn,
      },
      timePercent,
      subjects: out,
    };
  }

  async overview(who: Assigner): Promise<SyllabusOverviewRow[]> {
    const visible = await this.visibleBatchIds(who);
    const rows = await this.db
      .select({ id: batches.id })
      .from(batches)
      .where(
        and(
          eq(batches.isActive, true),
          visible ? inArray(batches.id, visible.length ? visible : [0]) : undefined,
        ),
      )
      .orderBy(asc(batches.name));
    const out: SyllabusOverviewRow[] = [];
    for (const r of rows) {
      const p = await this.progress(r.id);
      const covered = p.subjects.reduce((n, x) => n + x.topicsCovered, 0);
      const total = p.subjects.reduce((n, x) => n + x.topicsTotal, 0);
      out.push({
        batchId: p.batch.id,
        batchName: p.batch.name,
        timePercent: p.timePercent,
        subjects: p.subjects.map((x) => ({
          subjectId: x.subjectId,
          subjectName: x.subjectName,
          subjectColor: x.subjectColor,
          percent: x.percent,
        })),
        percent: total ? Math.round((covered / total) * 100) : 0,
      });
    }
    return out;
  }

  async mark(
    body: { batchId: number; topicIds: number[]; covered: boolean; date?: string },
    who: Assigner,
  ) {
    await this.checkBatch(body.batchId, who);
    const found = await this.db
      .select({ id: topics.id })
      .from(topics)
      .where(inArray(topics.id, body.topicIds));
    if (found.length !== new Set(body.topicIds).size)
      badRequest('One of the topics was not found.');
    const date = body.date ?? this.today();
    if (date > this.today()) badRequest('A topic cannot be covered in the future.');
    if (body.covered) {
      for (const topicId of new Set(body.topicIds)) {
        await this.db
          .insert(syllabusCoverage)
          .values({ batchId: body.batchId, topicId, coveredOn: date, markedBy: who.id })
          .onDuplicateKeyUpdate({ set: { coveredOn: date, markedBy: who.id } });
      }
    } else {
      await this.db
        .delete(syllabusCoverage)
        .where(
          and(
            eq(syllabusCoverage.batchId, body.batchId),
            inArray(syllabusCoverage.topicId, body.topicIds),
          ),
        );
      // Topics taught in a class stay covered; untick the class's topic to change that.
      const taught = await this.db
        .select({ id: classSessions.topicId })
        .from(classSessions)
        .where(
          and(
            eq(classSessions.batchId, body.batchId),
            eq(classSessions.status, 'completed'),
            isNotNull(classSessions.topicId),
            inArray(classSessions.topicId, body.topicIds),
          ),
        );
      if (taught.length) return { kept: [...new Set(taught.map((t) => t.id!))] };
    }
    return { kept: [] as number[] };
  }
}
