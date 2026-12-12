import {
  addDays,
  chapterStats,
  importRow,
  istDate,
  parseCsv,
  pickQuestions,
  questionBodySchema,
  scoreAnswer,
  type Answer,
  type BatchChapters,
  type ChapterStat,
  type GeneratedPaper,
  type ImportResult,
  type ImportRowResult,
  type MyPractice,
  type PaperBlueprintInput,
  type PracticeFeedback,
  type PracticeSet,
  type PracticeSummary,
  type QuestionInput,
  type QuestionSource,
  type StudentChapters,
} from '@coaching/types';
import { and, desc, eq, gte, inArray, isNotNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { practiceStartSchema } from '@coaching/types';
import type { Services } from '../../core/services';
import {
  batches,
  chapters,
  courseSubjects,
  enrollments,
  practiceAnswers,
  practiceSets,
  questions,
  students,
  subjects,
  testAttempts,
  testQuestions,
  tests,
  topics,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService } from '../attendance/service';
import type { ExamsService } from '../exams/service';

type PracticeStart = z.output<typeof practiceStartSchema>;

interface Outcome {
  studentId: number;
  questionId: number;
  correct: boolean;
}

/**
 * Paper generator, bulk import, chapter analytics and practice sets, all on top of the
 * question bank. Analytics come from submitted online tests and practice answers.
 */
export class PracticeService {
  constructor(
    private s: Services,
    private exams: ExamsService,
    private admissions: AdmissionsService,
    private attendance: AttendanceService,
  ) {}

  private get db() {
    return this.s.db;
  }

  // ---------------- Paper generator ----------------

  async generate(blueprint: PaperBlueprintInput): Promise<GeneratedPaper> {
    const subjectIds = [...new Set(blueprint.rules.map((r) => r.subjectId))];
    const where = [inArray(questions.subjectId, subjectIds), eq(questions.active, true)];
    if (blueprint.previousYearOnly) where.push(isNotNull(questions.source));
    if (blueprint.source) {
      where.push(
        sql`${questions.source} like ${`%${blueprint.source.replace(/[%_\\]/g, (c) => `\\${c}`)}%`}`,
      );
    }
    if (blueprint.avoidUsedDays > 0) {
      const since = addDays(istDate(this.s.now()), -blueprint.avoidUsedDays);
      where.push(
        sql`${questions.id} not in (select ${testQuestions.questionId} from ${testQuestions}
          inner join ${tests} on ${tests.id} = ${testQuestions.testId} where ${tests.date} >= ${since})`,
      );
    }
    const pool = await this.db
      .select({
        id: questions.id,
        subjectId: questions.subjectId,
        chapterId: questions.chapterId,
        type: questions.type,
        difficulty: questions.difficulty,
      })
      .from(questions)
      .where(and(...where));
    const seed = blueprint.seed ?? Math.floor(Math.random() * 2 ** 31);
    const { ids, shortfalls } = pickQuestions(pool, blueprint.rules, seed);
    const list = await this.exams.questionsByIds(ids);
    const names = new Map(
      (
        await this.db
          .select({ id: subjects.id, name: subjects.name })
          .from(subjects)
          .where(inArray(subjects.id, subjectIds))
      ).map((r) => [r.id, r.name]),
    );
    return {
      seed,
      questions: list,
      shortfalls: shortfalls.map((x) => ({ ...x, subjectName: names.get(x.subjectId) ?? '' })),
      totalMarks: list.reduce((n, q) => n + q.marks, 0),
    };
  }

  /** Previous-year and other named sources in the bank, for the generator's filter. */
  async sources(): Promise<QuestionSource[]> {
    const rows = await this.db
      .select({
        source: questions.source,
        subject: subjects.name,
        n: sql<number>`count(*)`,
      })
      .from(questions)
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .where(and(isNotNull(questions.source), eq(questions.active, true)))
      .groupBy(questions.source, subjects.name);
    const m = new Map<string, QuestionSource>();
    for (const r of rows) {
      const e = m.get(r.source!) ?? { source: r.source!, count: 0, subjects: [] };
      e.count += Number(r.n);
      e.subjects.push(r.subject);
      m.set(r.source!, e);
    }
    return [...m.values()].sort((a, b) => b.source.localeCompare(a.source));
  }

  // ---------------- Bulk import ----------------

  async import(csv: string, dryRun: boolean, by: number): Promise<ImportResult> {
    const [header, ...rows] = parseCsv(csv);
    if (!header) badRequest('The file is empty.');
    const head = header.map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
    if (!head.includes('subject') || !head.includes('question') || !head.includes('type')) {
      badRequest('The first row needs the column names: subject, type and question at least.');
    }
    if (rows.length > 2000) badRequest('Import up to 2,000 questions at a time.');
    const look = {
      subjects: await this.db
        .select({ id: subjects.id, name: subjects.name, code: subjects.code })
        .from(subjects),
      chapters: await this.db
        .select({ id: chapters.id, subjectId: chapters.subjectId, name: chapters.name })
        .from(chapters),
      topics: await this.db
        .select({ id: topics.id, chapterId: topics.chapterId, name: topics.name })
        .from(topics),
    };
    const key = (subjectId: number, text: string) =>
      `${subjectId}:${text.toLowerCase().replace(/\s+/g, ' ').trim()}`;
    const existing = new Map<string, number>();
    for (const q of await this.db
      .select({ id: questions.id, subjectId: questions.subjectId, text: questions.text })
      .from(questions)) {
      existing.set(key(q.subjectId, q.text), q.id);
    }

    const out: ImportRowResult[] = [];
    const toCreate: QuestionInput[] = [];
    rows.forEach((cells, i) => {
      const row = i + 2;
      const r = importRow(head, cells, look);
      if (!r.body) {
        out.push({ row, ok: false, errors: r.errors, preview: null, duplicateOf: null });
        return;
      }
      const parsed = questionBodySchema.safeParse(r.body);
      if (!parsed.success) {
        out.push({
          row,
          ok: false,
          errors: parsed.error.issues.map((x) => x.message),
          preview: null,
          duplicateOf: null,
        });
        return;
      }
      const q = parsed.data;
      const subject = look.subjects.find((x) => x.id === q.subjectId)!;
      const preview = {
        subject: subject.name,
        chapter: look.chapters.find((c) => c.id === q.chapterId)?.name ?? null,
        type: q.type,
        text: q.text.slice(0, 160),
      };
      const k = key(q.subjectId, q.text);
      const dup = existing.get(k);
      if (dup !== undefined) {
        out.push({ row, ok: false, errors: [], preview, duplicateOf: dup });
        return;
      }
      existing.set(k, 0);
      toCreate.push(q);
      out.push({ row, ok: true, errors: [], preview, duplicateOf: null });
    });

    let created = 0;
    if (!dryRun && toCreate.length) {
      await this.db.transaction(async (tx) => {
        for (let i = 0; i < toCreate.length; i += 200) {
          await tx.insert(questions).values(
            toCreate.slice(i, i + 200).map((q) => ({
              subjectId: q.subjectId,
              chapterId: q.chapterId,
              topicId: q.topicId,
              type: q.type,
              difficulty: q.difficulty,
              text: q.text,
              options: q.options,
              correct: q.correct,
              numericAnswer: q.numericAnswer,
              tolerance: q.tolerance,
              solution: q.solution,
              marks: q.marks,
              negative: q.negative,
              tags: q.tags,
              source: q.source,
              createdBy: by,
            })),
          );
        }
      });
      created = toCreate.length;
    }
    return {
      rows: out,
      valid: toCreate.length,
      invalid: out.filter((r) => !r.ok && r.duplicateOf === null).length,
      duplicates: out.filter((r) => r.duplicateOf !== null).length,
      created,
    };
  }

  // ---------------- Chapter analytics ----------------

  /** Every checked answer of these students: submitted online tests and practice. */
  private async outcomes(studentIds: number[], subjectId?: number): Promise<Outcome[]> {
    if (!studentIds.length) return [];
    const attempts = await this.db
      .select({
        studentId: testAttempts.studentId,
        testId: testAttempts.testId,
        answers: testAttempts.answers,
      })
      .from(testAttempts)
      .where(and(inArray(testAttempts.studentId, studentIds), isNotNull(testAttempts.submittedAt)));
    const qIds = new Set<number>();
    for (const a of attempts) for (const k of Object.keys(a.answers)) qIds.add(Number(k));
    const qs = qIds.size
      ? await this.db
          .select({
            id: questions.id,
            subjectId: questions.subjectId,
            type: questions.type,
            correct: questions.correct,
            numericAnswer: questions.numericAnswer,
            tolerance: questions.tolerance,
          })
          .from(questions)
          .where(inArray(questions.id, [...qIds]))
      : [];
    const byId = new Map(qs.map((q) => [q.id, q]));
    const out: Outcome[] = [];
    for (const a of attempts) {
      for (const [k, answer] of Object.entries(a.answers)) {
        const q = byId.get(Number(k));
        if (!q || (subjectId && q.subjectId !== subjectId)) continue;
        const r = scoreAnswer(q, answer, 1, 0);
        if (r.correct !== null)
          out.push({ studentId: a.studentId, questionId: q.id, correct: r.correct });
      }
    }
    const practice = await this.db
      .select({
        studentId: practiceSets.studentId,
        questionId: practiceAnswers.questionId,
        correct: practiceAnswers.correct,
      })
      .from(practiceAnswers)
      .innerJoin(practiceSets, eq(practiceSets.id, practiceAnswers.setId))
      .where(
        and(
          inArray(practiceSets.studentId, studentIds),
          isNotNull(practiceAnswers.correct),
          subjectId ? eq(practiceSets.subjectId, subjectId) : undefined,
        ),
      );
    for (const p of practice)
      out.push({ studentId: p.studentId, questionId: p.questionId, correct: !!p.correct });
    return out;
  }

  private async withChapters(outcomes: Outcome[]) {
    const ids = [...new Set(outcomes.map((o) => o.questionId))];
    if (!ids.length) return [];
    const rows = await this.db
      .select({
        id: questions.id,
        subjectId: questions.subjectId,
        subjectName: subjects.name,
        subjectColor: subjects.color,
        chapterId: questions.chapterId,
        chapterName: chapters.name,
      })
      .from(questions)
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .leftJoin(chapters, eq(chapters.id, questions.chapterId))
      .where(inArray(questions.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return outcomes.map((o) => ({
      ...byId.get(o.questionId)!,
      studentId: o.studentId,
      correct: o.correct,
    }));
  }

  async studentChapters(studentId: number): Promise<StudentChapters> {
    const stats = chapterStats(await this.withChapters(await this.outcomes([studentId])));
    return {
      studentId,
      chapters: stats,
      weak: stats.filter((s) => s.weak).sort((a, b) => (a.accuracy ?? 0) - (b.accuracy ?? 0)),
    };
  }

  async checkBatch(batchId: number, who: { id: number; role: string; canManage: boolean }) {
    const [batch] = await this.db
      .select({ id: batches.id, name: batches.name })
      .from(batches)
      .where(eq(batches.id, batchId));
    if (!batch) notFound('Batch not found.');
    if (!who.canManage) {
      const mine = await this.attendance.teacherBatchIds(who.id);
      if (!mine.includes(batchId)) forbidden('You do not teach this batch.');
    }
    return batch;
  }

  async batchChapters(
    batchId: number,
    who: { id: number; role: string; canManage: boolean },
  ): Promise<BatchChapters> {
    const batch = await this.checkBatch(batchId, who);
    const roster = await this.db
      .select({ id: students.id, name: students.name })
      .from(enrollments)
      .innerJoin(students, eq(students.id, enrollments.studentId))
      .where(and(eq(enrollments.batchId, batchId), eq(enrollments.status, 'active')));
    const names = new Map(roster.map((r) => [r.id, r.name]));
    const rows = await this.withChapters(await this.outcomes(roster.map((r) => r.id)));
    const overall = chapterStats(rows);
    const perStudent = new Map<string, Array<{ id: number; name: string; accuracy: number }>>();
    const studentsIn = new Map<string, Set<number>>();
    for (const sid of names.keys()) {
      for (const st of chapterStats(rows.filter((r) => r.studentId === sid))) {
        const k = `${st.subjectId}:${st.chapterId ?? 0}`;
        const seen = studentsIn.get(k) ?? new Set<number>();
        seen.add(sid);
        studentsIn.set(k, seen);
        if (st.weak) {
          const list = perStudent.get(k) ?? [];
          list.push({ id: sid, name: names.get(sid)!, accuracy: st.accuracy ?? 0 });
          perStudent.set(k, list);
        }
      }
    }
    return {
      batchId,
      batchName: batch.name,
      rows: overall.map((st) => {
        const k = `${st.subjectId}:${st.chapterId ?? 0}`;
        return {
          ...st,
          weakStudents: (perStudent.get(k) ?? []).sort((a, b) => a.accuracy - b.accuracy),
          students: studentsIn.get(k)?.size ?? 0,
        };
      }),
    };
  }

  // ---------------- Practice ----------------

  private async studentFor(userId: number, role: string, studentId?: number) {
    const mine = await this.admissions.myStudentIds(userId, role);
    if (!mine.length) forbidden('Practice is for students and their parents.');
    const id = studentId ?? mine[0]!;
    if (!mine.includes(id)) forbidden('That is not your child.');
    return id;
  }

  private async studentSubjects(studentId: number) {
    return this.db
      .selectDistinct({ id: subjects.id, name: subjects.name, color: subjects.color })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .innerJoin(courseSubjects, eq(courseSubjects.courseId, batches.courseId))
      .innerJoin(subjects, eq(subjects.id, courseSubjects.subjectId))
      .where(and(eq(enrollments.studentId, studentId), eq(enrollments.status, 'active')))
      .orderBy(subjects.name);
  }

  async start(userId: number, role: string, body: PracticeStart): Promise<PracticeSet> {
    const studentId = await this.studentFor(userId, role, body.studentId);
    const allowed = await this.studentSubjects(studentId);
    if (!allowed.some((x) => x.id === body.subjectId))
      forbidden('That subject is not in your course.');
    // Fresh questions first: skip what this student answered in the last 30 days of practice.
    const since = new Date(this.s.now().getTime() - 30 * 86_400_000);
    const recent = await this.db
      .select({ q: practiceAnswers.questionId })
      .from(practiceAnswers)
      .innerJoin(practiceSets, eq(practiceSets.id, practiceAnswers.setId))
      .where(and(eq(practiceSets.studentId, studentId), gte(practiceAnswers.answeredAt, since)));
    const seen = new Set(recent.map((r) => r.q));
    const pool = (
      await this.db
        .select({
          id: questions.id,
          subjectId: questions.subjectId,
          chapterId: questions.chapterId,
          type: questions.type,
          difficulty: questions.difficulty,
        })
        .from(questions)
        .where(
          and(
            eq(questions.subjectId, body.subjectId),
            eq(questions.active, true),
            inArray(questions.type, ['single', 'multiple', 'numeric']),
            body.chapterIds.length ? inArray(questions.chapterId, body.chapterIds) : undefined,
          ),
        )
    ).filter((q) => !seen.has(q.id));
    const mix = body.difficulty
      ? { easy: 0, medium: 0, hard: 0, [body.difficulty]: 100 }
      : { easy: 30, medium: 50, hard: 20 };
    const rule = {
      subjectId: body.subjectId,
      chapterIds: body.chapterIds,
      count: body.count,
      types: [],
      mix,
    };
    let { ids } = pickQuestions(pool, [rule], this.s.now().getTime() % 2 ** 31);
    if (ids.length < body.count) {
      // Not enough new ones: allow repeats rather than a short set.
      const all = await this.db
        .select({
          id: questions.id,
          subjectId: questions.subjectId,
          chapterId: questions.chapterId,
          type: questions.type,
          difficulty: questions.difficulty,
        })
        .from(questions)
        .where(
          and(
            eq(questions.subjectId, body.subjectId),
            eq(questions.active, true),
            inArray(questions.type, ['single', 'multiple', 'numeric']),
            body.chapterIds.length ? inArray(questions.chapterId, body.chapterIds) : undefined,
          ),
        );
      ids = pickQuestions(all, [rule], this.s.now().getTime() % 2 ** 31).ids;
    }
    if (!ids.length)
      conflict('There are no questions for this yet. Your teachers are adding more.');
    const [row] = await this.db
      .insert(practiceSets)
      .values({
        studentId,
        subjectId: body.subjectId,
        chapterIds: body.chapterIds,
        questionIds: ids,
        createdBy: userId,
        createdAt: this.s.now(),
      })
      .$returningId();
    return this.get(row!.id, userId, role);
  }

  private async setRow(id: number, userId: number, role: string) {
    const [set] = await this.db.select().from(practiceSets).where(eq(practiceSets.id, id));
    if (!set) notFound('Practice set not found.');
    const mine = await this.admissions.myStudentIds(userId, role);
    if (!mine.includes(set.studentId)) forbidden('This practice set is not yours.');
    return set;
  }

  async get(id: number, userId: number, role: string): Promise<PracticeSet> {
    const set = await this.setRow(id, userId, role);
    const qs = await this.exams.questionsByIds(set.questionIds);
    const answers = await this.db
      .select()
      .from(practiceAnswers)
      .where(eq(practiceAnswers.setId, id));
    const given = new Map(answers.map((a) => [a.questionId, a]));
    const [subject] = await this.db
      .select({ name: subjects.name })
      .from(subjects)
      .where(eq(subjects.id, set.subjectId));
    const chapterNames = set.chapterIds.length
      ? (
          await this.db
            .select({ name: chapters.name })
            .from(chapters)
            .where(inArray(chapters.id, set.chapterIds))
        ).map((c) => c.name)
      : [];
    return {
      id: set.id,
      studentId: set.studentId,
      subjectId: set.subjectId,
      subjectName: subject?.name ?? '',
      chapterNames,
      questions: qs.map((q) => {
        const a = given.get(q.id);
        return {
          id: q.id,
          type: q.type,
          difficulty: q.difficulty,
          text: q.text,
          options: q.options,
          chapterName: q.chapterName,
          answered: a ? this.feedback(q, a.answer, a.correct) : null,
        };
      }),
      answered: answers.length,
      correct: answers.filter((a) => a.correct).length,
      createdAt: set.createdAt.toISOString(),
      completedAt: set.completedAt?.toISOString() ?? null,
    };
  }

  private feedback(
    q: { correct: string[]; numericAnswer: number | null; solution: string | null },
    answer: Answer,
    correct: boolean | null,
  ): PracticeFeedback {
    return {
      answer,
      correct,
      correctOptions: q.correct as PracticeFeedback['correctOptions'],
      numericAnswer: q.numericAnswer,
      solution: q.solution,
    };
  }

  async answer(id: number, userId: number, role: string, questionId: number, answer: Answer) {
    const set = await this.setRow(id, userId, role);
    if (!set.questionIds.includes(questionId)) badRequest('That question is not in this set.');
    const [q] = await this.exams.questionsByIds([questionId]);
    if (!q) notFound('Question not found.');
    const [prev] = await this.db
      .select()
      .from(practiceAnswers)
      .where(and(eq(practiceAnswers.setId, id), eq(practiceAnswers.questionId, questionId)));
    if (prev) return this.feedback(q, prev.answer, prev.correct);
    const { correct } = scoreAnswer(q, answer, 1, 0);
    if (correct === null) badRequest('Pick an answer first.');
    await this.db
      .insert(practiceAnswers)
      .values({ setId: id, questionId, answer, correct, answeredAt: this.s.now() });
    const [n] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(practiceAnswers)
      .where(eq(practiceAnswers.setId, id));
    if (Number(n?.n) >= set.questionIds.length && !set.completedAt) {
      await this.db
        .update(practiceSets)
        .set({ completedAt: this.s.now() })
        .where(eq(practiceSets.id, id));
    }
    return this.feedback(q, answer, correct);
  }

  private async summaries(studentId: number, limit: number): Promise<PracticeSummary[]> {
    const sets = await this.db
      .select({
        id: practiceSets.id,
        subjectName: subjects.name,
        chapterIds: practiceSets.chapterIds,
        questionIds: practiceSets.questionIds,
        createdAt: practiceSets.createdAt,
        completedAt: practiceSets.completedAt,
        answered: sql<number>`(select count(*) from practice_answers pa where pa.set_id = ${practiceSets.id})`,
        correct: sql<number>`(select count(*) from practice_answers pa where pa.set_id = ${practiceSets.id} and pa.correct = 1)`,
      })
      .from(practiceSets)
      .innerJoin(subjects, eq(subjects.id, practiceSets.subjectId))
      .where(eq(practiceSets.studentId, studentId))
      .orderBy(desc(practiceSets.createdAt), desc(practiceSets.id))
      .limit(limit);
    const chIds = [...new Set(sets.flatMap((s) => s.chapterIds))];
    const chNames = new Map(
      chIds.length
        ? (
            await this.db
              .select({ id: chapters.id, name: chapters.name })
              .from(chapters)
              .where(inArray(chapters.id, chIds))
          ).map((c) => [c.id, c.name])
        : [],
    );
    return sets.map((s) => ({
      id: s.id,
      subjectName: s.subjectName,
      chapterNames: s.chapterIds.map((c) => chNames.get(c) ?? '').filter(Boolean),
      total: s.questionIds.length,
      answered: Number(s.answered),
      correct: Number(s.correct),
      createdAt: s.createdAt.toISOString(),
      completedAt: s.completedAt?.toISOString() ?? null,
    }));
  }

  async mine(userId: number, role: string): Promise<MyPractice> {
    const ids = await this.admissions.myStudentIds(userId, role);
    if (!ids.length) return { students: [] };
    const rows = await this.db
      .select({ id: students.id, name: students.name })
      .from(students)
      .where(inArray(students.id, ids));
    return {
      students: await Promise.all(
        rows.map(async (st) => {
          const ch = await this.studentChapters(st.id);
          return {
            id: st.id,
            name: st.name,
            weak: ch.weak.slice(0, 8) as ChapterStat[],
            subjects: await this.studentSubjects(st.id),
            recent: await this.summaries(st.id, 10),
          };
        }),
      ),
    };
  }
}
