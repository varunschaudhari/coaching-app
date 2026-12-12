import {
  addDays,
  attendanceCounts,
  formatDay,
  istDate,
  istDateTime,
  percentBand,
  PERCENT_BANDS,
  rankScores,
  round2,
  scoreAnswer,
  type Answer,
  type Attempt,
  type MarksInput,
  type MarksSheet,
  type MyTests,
  type Question,
  type QuestionInput,
  type QuestionQuery,
  type ReportCard,
  type ResultRow,
  type StudentTestResult,
  type Test,
  type TestDetail,
  type TestInput,
  type TestResults,
  type TestStatus,
} from '@coaching/types';
import { and, asc, desc, eq, gte, inArray, like, lte, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Services } from '../../core/services';
import {
  batches,
  chapters,
  courses,
  enrollments,
  guardians,
  questions,
  studentGuardians,
  students,
  subjects,
  testAttempts,
  testBatches,
  testQuestions,
  testResults,
  tests,
  testSubjects,
  topics,
  users,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import type { AttendanceService } from '../attendance/service';

/** Who is asking. Owners and coordinators (batches.manage) see every test. */
export interface Examiner {
  id: number;
  role: string;
  canManage: boolean;
}

type TestRow = typeof tests.$inferSelect;
type QuestionRow = typeof questions.$inferSelect;

/** 17:30 → 5:30 pm */
function clock(hhmm: string) {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'pm' : 'am'}`;
}

const pct = (n: number, d: number) => (d > 0 ? round2((n / d) * 100) : null);
const avg = (xs: number[]) =>
  xs.length ? round2(xs.reduce((s, x) => s + x, 0) / xs.length) : null;
function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : round2((s[mid - 1]! + s[mid]!) / 2);
}

/** A stable shuffle seeded by a number, so a student sees the same order on every load. */
function seededShuffle<T>(items: T[], seed: number): T[] {
  const out = [...items];
  let x = seed || 1;
  for (let i = out.length - 1; i > 0; i--) {
    x = (x * 1103515245 + 12345) % 2147483648;
    const j = x % (i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export class ExamsService {
  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
    private readonly attendance: AttendanceService,
  ) {}

  private get db() {
    return this.s.db;
  }

  private today() {
    return istDate(this.s.now());
  }

  // ---------------- Question bank ----------------

  private questionSelect() {
    return this.db
      .select({
        q: questions,
        subjectName: subjects.name,
        chapterName: chapters.name,
        topicName: topics.name,
        createdByName: users.name,
        usedIn: sql<number>`(select count(*) from test_questions tq where tq.question_id = ${questions.id})`,
      })
      .from(questions)
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .leftJoin(chapters, eq(chapters.id, questions.chapterId))
      .leftJoin(topics, eq(topics.id, questions.topicId))
      .leftJoin(users, eq(users.id, questions.createdBy));
  }

  private toQuestion(r: {
    q: QuestionRow;
    subjectName: string;
    chapterName: string | null;
    topicName: string | null;
    createdByName: string | null;
    usedIn: number;
  }): Question {
    const { q } = r;
    return {
      id: q.id,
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
      active: q.active,
      subjectName: r.subjectName,
      chapterName: r.chapterName,
      topicName: r.topicName,
      createdByName: r.createdByName,
      usedIn: Number(r.usedIn),
      createdAt: q.createdAt.toISOString(),
    };
  }

  async listQuestions(f: QuestionQuery) {
    const where: SQL[] = [];
    if (f.subjectId) where.push(eq(questions.subjectId, f.subjectId));
    if (f.chapterId) where.push(eq(questions.chapterId, f.chapterId));
    if (f.topicId) where.push(eq(questions.topicId, f.topicId));
    if (f.type) where.push(eq(questions.type, f.type));
    if (f.difficulty) where.push(eq(questions.difficulty, f.difficulty));
    if (f.tag)
      where.push(like(questions.tags, `%"${f.tag.toLowerCase().replace(/["%_\\]/g, '')}"%`));
    where.push(eq(questions.active, f.active !== 'false'));
    if (f.q) {
      const term = `%${f.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      where.push(or(like(questions.text, term), like(questions.source, term))!);
    }
    const cond = and(...where);
    const [count] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(questions)
      .where(cond);
    const rows = await this.questionSelect()
      .where(cond)
      .orderBy(desc(questions.id))
      .limit(f.pageSize)
      .offset((f.page - 1) * f.pageSize);
    return {
      items: rows.map((r) => this.toQuestion(r)),
      total: Number(count?.n ?? 0),
      page: f.page,
      pageSize: f.pageSize,
    };
  }

  async getQuestion(id: number): Promise<Question> {
    const [row] = await this.questionSelect().where(eq(questions.id, id));
    if (!row) notFound('Question not found.');
    return this.toQuestion(row);
  }

  /** Questions by id, in the order asked. */
  async questionsByIds(ids: number[]): Promise<Question[]> {
    if (!ids.length) return [];
    const rows = await this.questionSelect().where(inArray(questions.id, ids));
    const byId = new Map(rows.map((r) => [r.q.id, this.toQuestion(r)]));
    return ids.map((id) => byId.get(id)).filter((q): q is Question => !!q);
  }

  private async checkTaxonomy(q: QuestionInput) {
    const [subject] = await this.db.select().from(subjects).where(eq(subjects.id, q.subjectId));
    if (!subject) badRequest('Pick a subject.');
    if (q.chapterId) {
      const [ch] = await this.db.select().from(chapters).where(eq(chapters.id, q.chapterId));
      if (!ch || ch.subjectId !== q.subjectId) badRequest('That chapter is not in this subject.');
    }
    if (q.topicId) {
      const [tp] = await this.db.select().from(topics).where(eq(topics.id, q.topicId));
      if (!tp || tp.chapterId !== q.chapterId) badRequest('That topic is not in this chapter.');
    }
  }

  async saveQuestion(q: QuestionInput, by: number, id?: number): Promise<Question> {
    await this.checkTaxonomy(q);
    const values = {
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
    };
    if (id) {
      const existing = await this.getQuestion(id);
      if (existing.type !== q.type && existing.usedIn) {
        conflict(
          'This question is used in a test, so its type cannot change. Add a new question instead.',
        );
      }
      await this.db.update(questions).set(values).where(eq(questions.id, id));
      return this.getQuestion(id);
    }
    const [res] = await this.db
      .insert(questions)
      .values({ ...values, createdBy: by })
      .$returningId();
    return this.getQuestion(res!.id);
  }

  async setQuestionActive(id: number, active: boolean) {
    await this.getQuestion(id);
    await this.db.update(questions).set({ active }).where(eq(questions.id, id));
    return this.getQuestion(id);
  }

  // ---------------- Tests ----------------

  private async teacherBatchIds(teacherId: number) {
    return this.attendance.teacherBatchIds(teacherId);
  }

  /** Teachers manage tests for the batches they teach, and tests they made. */
  async checkAccess(test: { id: number; createdBy: number | null }, who: Examiner) {
    if (who.canManage || test.createdBy === who.id) return;
    if (who.role !== 'teacher') forbidden();
    const mine = await this.teacherBatchIds(who.id);
    const rows = await this.db
      .select({ batchId: testBatches.batchId })
      .from(testBatches)
      .where(eq(testBatches.testId, test.id));
    if (!rows.some((r) => mine.includes(r.batchId)))
      forbidden('This test is for batches you do not teach.');
  }

  private async row(id: number): Promise<TestRow> {
    const [t] = await this.db.select().from(tests).where(eq(tests.id, id));
    if (!t) notFound('Test not found.');
    return t;
  }

  /** Students in the test's batches on the test date, with their batch. */
  async candidates(testId: number, date: string) {
    const links = await this.db
      .select({ batchId: testBatches.batchId, name: batches.name })
      .from(testBatches)
      .innerJoin(batches, eq(batches.id, testBatches.batchId))
      .where(eq(testBatches.testId, testId));
    const seen = new Map<
      number,
      { id: number; name: string; admissionNo: string; batchName: string }
    >();
    for (const b of links) {
      for (const st of await this.admissions.rosterFor(b.batchId, date)) {
        if (!seen.has(st.id)) seen.set(st.id, { ...st, batchName: b.name });
      }
    }
    return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  private async hydrate(rows: TestRow[]): Promise<Test[]> {
    if (!rows.length) return [];
    const ids = rows.map((t) => t.id);
    const [bs, ss, qc, entered, creators] = await Promise.all([
      this.db
        .select({ testId: testBatches.testId, id: batches.id, name: batches.name })
        .from(testBatches)
        .innerJoin(batches, eq(batches.id, testBatches.batchId))
        .where(inArray(testBatches.testId, ids))
        .orderBy(asc(batches.name)),
      this.db
        .select({
          testId: testSubjects.testId,
          subjectId: testSubjects.subjectId,
          subjectName: subjects.name,
          subjectColor: subjects.color,
          maxMarks: testSubjects.maxMarks,
        })
        .from(testSubjects)
        .innerJoin(subjects, eq(subjects.id, testSubjects.subjectId))
        .where(inArray(testSubjects.testId, ids))
        .orderBy(asc(testSubjects.sortOrder)),
      this.db
        .select({ testId: testQuestions.testId, n: sql<number>`count(*)` })
        .from(testQuestions)
        .where(inArray(testQuestions.testId, ids))
        .groupBy(testQuestions.testId),
      this.db
        .select({ testId: testResults.testId, n: sql<number>`count(*)` })
        .from(testResults)
        .where(inArray(testResults.testId, ids))
        .groupBy(testResults.testId),
      this.db
        .select({ id: users.id, name: users.name })
        .from(users)
        .where(inArray(users.id, [...new Set(rows.map((t) => t.createdBy ?? 0))])),
    ]);
    const counts = await this.admissions.studentCounts([...new Set(bs.map((b) => b.id))]);
    return rows.map((t) => {
      const subs = ss.filter((x) => x.testId === t.id).map(({ testId: _t, ...x }) => x);
      const mine = bs.filter((b) => b.testId === t.id).map(({ testId: _t, ...b }) => b);
      return {
        id: t.id,
        name: t.name,
        kind: t.kind,
        mode: t.mode,
        status: t.status,
        date: t.date,
        startTime: t.startTime,
        durationMinutes: t.durationMinutes,
        instructions: t.instructions,
        shuffle: t.shuffle,
        batches: mine,
        subjects: subs,
        maxMarks: round2(subs.reduce((s, x) => s + x.maxMarks, 0)),
        questionCount: Number(qc.find((x) => x.testId === t.id)?.n ?? 0),
        candidates: mine.reduce((s, b) => s + (counts.get(b.id) ?? 0), 0),
        entered: Number(entered.find((x) => x.testId === t.id)?.n ?? 0),
        createdByName: creators.find((c) => c.id === t.createdBy)?.name ?? null,
        publishedAt: t.publishedAt?.toISOString() ?? null,
      };
    });
  }

  async listTests(
    f: { status?: TestStatus; batchId?: number; from?: string; to?: string },
    who: Examiner,
  ): Promise<Test[]> {
    const where: SQL[] = [];
    if (f.status) where.push(eq(tests.status, f.status));
    if (f.from) where.push(gte(tests.date, f.from));
    if (f.to) where.push(lte(tests.date, f.to));
    if (f.batchId) {
      where.push(
        sql`${tests.id} in (select test_id from test_batches where batch_id = ${f.batchId})`,
      );
    }
    if (!who.canManage) {
      const mine = await this.teacherBatchIds(who.id);
      where.push(
        or(
          eq(tests.createdBy, who.id),
          mine.length
            ? sql`${tests.id} in (select test_id from test_batches where batch_id in (${sql.join(mine, sql`, `)}))`
            : sql`false`,
        )!,
      );
    }
    const rows = await this.db
      .select()
      .from(tests)
      .where(and(...where))
      .orderBy(desc(tests.date), desc(tests.id))
      .limit(300);
    return this.hydrate(rows);
  }

  async getTest(id: number): Promise<TestDetail> {
    const t = await this.row(id);
    const [test] = await this.hydrate([t]);
    const qs = await this.db
      .select({
        q: questions,
        subjectName: subjects.name,
        chapterName: chapters.name,
        topicName: topics.name,
        createdByName: users.name,
        usedIn: sql<number>`(select count(*) from test_questions tq where tq.question_id = ${questions.id})`,
        order: testQuestions.sortOrder,
        testMarks: testQuestions.marks,
        testNegative: testQuestions.negative,
      })
      .from(testQuestions)
      .innerJoin(questions, eq(questions.id, testQuestions.questionId))
      .innerJoin(subjects, eq(subjects.id, questions.subjectId))
      .leftJoin(chapters, eq(chapters.id, questions.chapterId))
      .leftJoin(topics, eq(topics.id, questions.topicId))
      .leftJoin(users, eq(users.id, questions.createdBy))
      .where(eq(testQuestions.testId, id))
      .orderBy(asc(testQuestions.sortOrder));
    return {
      ...test!,
      questions: qs.map((r) => ({
        ...this.toQuestion(r),
        order: r.order,
        testMarks: r.testMarks,
        testNegative: r.testNegative,
      })),
    };
  }

  async testOwner(id: number) {
    const t = await this.row(id);
    return { id: t.id, createdBy: t.createdBy };
  }

  async saveTest(input: TestInput, who: Examiner, id?: number): Promise<TestDetail> {
    // Batches the teacher may set tests for.
    if (!who.canManage) {
      const mine = await this.teacherBatchIds(who.id);
      if (input.batchIds.some((b) => !mine.includes(b))) {
        forbidden('You can set tests only for batches you teach.');
      }
    }
    const found = await this.db
      .select({ id: batches.id })
      .from(batches)
      .where(inArray(batches.id, input.batchIds));
    if (found.length !== input.batchIds.length) badRequest('Pick batches that exist.');

    let subjectRows = input.subjects;
    let questionRows: Array<{
      questionId: number;
      sortOrder: number;
      marks: number;
      negative: number;
    }> = [];
    if (input.mode === 'online') {
      const qs = await this.db
        .select()
        .from(questions)
        .where(
          inArray(
            questions.id,
            input.questions.map((q) => q.questionId),
          ),
        );
      if (qs.length !== input.questions.length)
        badRequest('Some questions are no longer in the bank.');
      if (qs.some((q) => q.type === 'subjective')) {
        badRequest('Written-answer questions cannot be marked online. Use a paper test for them.');
      }
      questionRows = input.questions.map((iq, i) => {
        const q = qs.find((x) => x.id === iq.questionId)!;
        return {
          questionId: q.id,
          sortOrder: i + 1,
          marks: iq.marks ?? q.marks,
          negative: iq.negative ?? q.negative,
        };
      });
      const bySubject = new Map<number, number>();
      for (const r of questionRows) {
        const subjectId = qs.find((x) => x.id === r.questionId)!.subjectId;
        bySubject.set(subjectId, round2((bySubject.get(subjectId) ?? 0) + r.marks));
      }
      subjectRows = [...bySubject.entries()].map(([subjectId, maxMarks]) => ({
        subjectId,
        maxMarks,
      }));
    } else {
      const found = await this.db
        .select({ id: subjects.id })
        .from(subjects)
        .where(
          inArray(
            subjects.id,
            subjectRows.map((x) => x.subjectId),
          ),
        );
      if (found.length !== subjectRows.length) badRequest('Pick subjects that exist.');
    }

    if (id) {
      const existing = await this.row(id);
      await this.checkAccess(existing, who);
      if (existing.status === 'published')
        conflict('Results are out. Unpublish the results to change the test.');
      const [started] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(testAttempts)
        .where(eq(testAttempts.testId, id));
      if (Number(started?.n) && (existing.mode !== input.mode || input.mode === 'online')) {
        const before = await this.getTest(id);
        const same =
          before.questions.map((q) => `${q.id}:${q.testMarks}:${q.testNegative}`).join() ===
          questionRows.map((q) => `${q.questionId}:${q.marks}:${q.negative}`).join();
        if (!same || existing.mode !== input.mode) {
          conflict('Students have started this test, so its questions can no longer change.');
        }
      }
      const [entered] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(testResults)
        .where(eq(testResults.testId, id));
      if (Number(entered?.n) && input.mode === 'offline') {
        const before = await this.db.select().from(testSubjects).where(eq(testSubjects.testId, id));
        const removed = before.filter((b) => !subjectRows.some((x) => x.subjectId === b.subjectId));
        if (removed.length)
          conflict('Marks are entered for a subject you removed. Clear them first.');
      }
    }

    const values = {
      name: input.name,
      kind: input.kind,
      mode: input.mode,
      date: input.date,
      startTime: input.startTime,
      durationMinutes: input.durationMinutes,
      instructions: input.instructions,
      shuffle: input.shuffle,
    };
    const testId = await this.db.transaction(async (tx) => {
      let tid = id;
      if (tid) {
        await tx.update(tests).set(values).where(eq(tests.id, tid));
        await tx.delete(testBatches).where(eq(testBatches.testId, tid));
        await tx.delete(testSubjects).where(eq(testSubjects.testId, tid));
        await tx.delete(testQuestions).where(eq(testQuestions.testId, tid));
      } else {
        const [res] = await tx
          .insert(tests)
          .values({ ...values, status: 'draft', createdBy: who.id })
          .$returningId();
        tid = res!.id;
      }
      await tx
        .insert(testBatches)
        .values(input.batchIds.map((batchId) => ({ testId: tid!, batchId })));
      await tx
        .insert(testSubjects)
        .values(subjectRows.map((x, i) => ({ testId: tid!, ...x, sortOrder: i })));
      if (questionRows.length) {
        await tx.insert(testQuestions).values(questionRows.map((q) => ({ testId: tid!, ...q })));
      }
      return tid;
    });
    if (id) await this.recompute(testId);
    return this.getTest(testId);
  }

  /** Draft → scheduled: families see it as upcoming. */
  async schedule(id: number, who: Examiner) {
    const t = await this.row(id);
    await this.checkAccess(t, who);
    if (t.status !== 'draft') conflict('Only a draft can be scheduled.');
    await this.db.update(tests).set({ status: 'scheduled' }).where(eq(tests.id, id));
    const audience = await this.audienceFor(id);
    if (audience.length && t.date >= this.today()) {
      await this.s.notifier.notify({
        template: 'test.scheduled',
        params: {
          test: t.name,
          date: formatDay(t.date),
          time: t.startTime ? clock(t.startTime) : 'class time',
        },
        userIds: audience,
        channels: ['push'],
        source: `test:${id}:scheduled`,
      });
    }
    return this.getTest(id);
  }

  private async audienceFor(testId: number) {
    const links = await this.db.select().from(testBatches).where(eq(testBatches.testId, testId));
    const ids = new Set<number>();
    for (const l of links)
      for (const u of await this.admissions.batchAudience(l.batchId)) ids.add(u);
    return [...ids];
  }

  async deleteTest(id: number, who: Examiner) {
    const t = await this.row(id);
    await this.checkAccess(t, who);
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(testResults)
      .where(eq(testResults.testId, id));
    const [a] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(testAttempts)
      .where(eq(testAttempts.testId, id));
    if (Number(r?.n) || Number(a?.n))
      conflict('This test has marks or attempts and cannot be deleted.');
    await this.db.delete(tests).where(eq(tests.id, id));
    return t;
  }

  // ---------------- Marks ----------------

  async marksSheet(id: number, who: Examiner): Promise<MarksSheet> {
    const t = await this.row(id);
    await this.checkAccess(t, who);
    const [test] = await this.hydrate([t]);
    const cands = await this.candidates(id, t.date);
    const results = await this.db.select().from(testResults).where(eq(testResults.testId, id));
    const attempts = await this.db
      .select({ studentId: testAttempts.studentId, submittedAt: testAttempts.submittedAt })
      .from(testAttempts)
      .where(eq(testAttempts.testId, id));
    const extra = results
      .filter((r) => !cands.some((c) => c.id === r.studentId))
      .map((r) => r.studentId);
    const extraRows = extra.length
      ? await this.db
          .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
          .from(students)
          .where(inArray(students.id, extra))
      : [];
    const all = [...cands, ...extraRows.map((x) => ({ ...x, batchName: '' }))];
    return {
      test: test!,
      editable:
        t.mode === 'offline' && t.status !== 'draft' && (t.status !== 'published' || who.canManage),
      rows: all.map((c) => {
        const r = results.find((x) => x.studentId === c.id);
        const scores: Record<number, number | null> = {};
        for (const sub of test!.subjects) scores[sub.subjectId] = r?.scores[sub.subjectId] ?? null;
        return {
          studentId: c.id,
          name: c.name,
          admissionNo: c.admissionNo,
          batchName: c.batchName,
          absent: r?.absent ?? false,
          scores,
          submittedAt:
            attempts.find((a) => a.studentId === c.id)?.submittedAt?.toISOString() ?? null,
        };
      }),
    };
  }

  async saveMarks(id: number, body: MarksInput, who: Examiner) {
    const t = await this.row(id);
    await this.checkAccess(t, who);
    if (t.mode === 'online') conflict('Online tests are marked automatically.');
    if (t.status === 'draft') conflict('Schedule the test before entering marks.');
    if (t.status === 'published' && !who.canManage) {
      forbidden('Results are out. Ask the owner to correct marks.');
    }
    if (t.date > this.today()) badRequest('Marks can be entered once the test has been held.');
    const subs = await this.db.select().from(testSubjects).where(eq(testSubjects.testId, id));
    const cands = await this.candidates(id, t.date);
    const existing = await this.db
      .select({ studentId: testResults.studentId })
      .from(testResults)
      .where(eq(testResults.testId, id));
    const allowed = new Set([...cands.map((c) => c.id), ...existing.map((e) => e.studentId)]);
    const ids = body.entries.map((e) => e.studentId);
    if (new Set(ids).size !== ids.length) badRequest('A student is listed twice.');
    if (ids.some((x) => !allowed.has(x)))
      badRequest('Some students are not in this test’s batches.');
    for (const e of body.entries) {
      for (const sc of e.scores) {
        const sub = subs.find((x) => x.subjectId === sc.subjectId);
        if (!sub) badRequest('Marks are for a subject that is not in this test.');
        if (sc.marks !== null && (sc.marks > sub.maxMarks || sc.marks < -sub.maxMarks)) {
          badRequest(`Marks must be between -${sub.maxMarks} and ${sub.maxMarks}.`);
        }
      }
    }
    await this.db.transaction(async (tx) => {
      for (const e of body.entries) {
        const scores: Record<string, number | null> = {};
        for (const sub of subs) {
          scores[sub.subjectId] = e.absent
            ? null
            : (e.scores.find((x) => x.subjectId === sub.subjectId)?.marks ?? null);
        }
        await tx
          .insert(testResults)
          .values({
            testId: id,
            studentId: e.studentId,
            absent: e.absent,
            scores,
            subjectRanks: {},
            enteredBy: who.id,
          })
          .onDuplicateKeyUpdate({ set: { absent: e.absent, scores, enteredBy: who.id } });
      }
    });
    await this.recompute(id);
    // A correction after results are out reaches families who have not heard yet.
    if (t.status === 'published') await this.notifyResults(id);
    return this.marksSheet(id, who);
  }

  /** Totals, percentages and ranks for every row of a test, stored for fast reads. */
  async recompute(testId: number) {
    const subs = await this.db.select().from(testSubjects).where(eq(testSubjects.testId, testId));
    const max = subs.reduce((s, x) => s + x.maxMarks, 0);
    const rows = await this.db.select().from(testResults).where(eq(testResults.testId, testId));
    const totals = new Map<number, number | null>();
    for (const r of rows) {
      const vals = subs
        .map((x) => r.scores[x.subjectId])
        .filter((v): v is number => typeof v === 'number');
      totals.set(r.id, r.absent || !vals.length ? null : round2(vals.reduce((s, v) => s + v, 0)));
    }
    const ranks = rankScores(rows, (r) => totals.get(r.id) ?? null);
    const subjectRanks = new Map<number, Record<string, number | null>>();
    for (const sub of subs) {
      const sr = rankScores(rows, (r) => (r.absent ? null : (r.scores[sub.subjectId] ?? null)));
      for (const r of rows) {
        const m = subjectRanks.get(r.id) ?? {};
        m[sub.subjectId] = sr.get(r) ?? null;
        subjectRanks.set(r.id, m);
      }
    }
    for (const r of rows) {
      const total = totals.get(r.id) ?? null;
      await this.db
        .update(testResults)
        .set({
          total,
          percent: total === null ? null : pct(total, max),
          rank: ranks.get(r) ?? null,
          subjectRanks: subjectRanks.get(r.id) ?? {},
        })
        .where(eq(testResults.id, r.id));
    }
  }

  // ---------------- Publishing ----------------

  async publish(id: number, who: Examiner, opts: { markMissingAbsent: boolean }) {
    const t = await this.row(id);
    await this.checkAccess(t, who);
    if (t.status === 'draft') conflict('Schedule and hold the test before publishing results.');
    if (t.date > this.today()) conflict('Results can be published after the test date.');
    if (t.mode === 'online') {
      const end =
        istDateTime(t.date, t.startTime ?? '00:00').getTime() + t.durationMinutes * 60_000;
      if (this.s.now().getTime() < end) conflict('The online test is still running.');
      await this.closeExpiredAttempts(id);
    }
    const cands = await this.candidates(id, t.date);
    const results = await this.db
      .select({ studentId: testResults.studentId })
      .from(testResults)
      .where(eq(testResults.testId, id));
    const missing = cands.filter((c) => !results.some((r) => r.studentId === c.id));
    if (missing.length && t.mode === 'offline' && !opts.markMissingAbsent) {
      conflict(
        `${missing.length} ${missing.length === 1 ? 'student has' : 'students have'} no marks. Enter them or publish with them marked absent.`,
      );
    }
    if (missing.length) {
      await this.db.insert(testResults).values(
        missing.map((m) => ({
          testId: id,
          studentId: m.id,
          absent: true,
          scores: {},
          subjectRanks: {},
          enteredBy: who.id,
        })),
      );
    }
    await this.recompute(id);
    await this.db
      .update(tests)
      .set({ status: 'published', publishedAt: t.publishedAt ?? this.s.now() })
      .where(eq(tests.id, id));
    const notified = await this.notifyResults(id);
    return { test: await this.getTest(id), notified };
  }

  async unpublish(id: number, who: Examiner) {
    const t = await this.row(id);
    await this.checkAccess(t, who);
    if (!who.canManage) forbidden('Only the owner can take results back.');
    if (t.status !== 'published') conflict('Results are not out.');
    await this.db.update(tests).set({ status: 'scheduled' }).where(eq(tests.id, id));
    return this.getTest(id);
  }

  /** Tells each family their child's result once. Absent students get no message. */
  private async notifyResults(testId: number): Promise<number> {
    const t = await this.row(testId);
    const [test] = await this.hydrate([t]);
    const rows = await this.db
      .select({
        id: testResults.id,
        studentId: testResults.studentId,
        total: testResults.total,
        rank: testResults.rank,
        name: students.name,
        userId: students.userId,
        whatsapp: students.consentWhatsapp,
      })
      .from(testResults)
      .innerJoin(students, eq(students.id, testResults.studentId))
      .where(
        and(
          eq(testResults.testId, testId),
          eq(testResults.absent, false),
          sql`${testResults.notifiedAt} is null`,
          sql`${testResults.total} is not null`,
        ),
      );
    if (!rows.length) return 0;
    const [ranked] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(testResults)
      .where(and(eq(testResults.testId, testId), sql`${testResults.rank} is not null`));
    let sent = 0;
    for (const r of rows) {
      const parents = await this.parentUserIds(r.studentId);
      const userIds = [...new Set([...(r.userId ? [r.userId] : []), ...parents])];
      if (userIds.length) {
        await this.s.notifier.notify({
          template: 'test.published',
          params: {
            student: r.name,
            test: t.name,
            score: `${r.total}/${test!.maxMarks}`,
            rank: r.rank ? `${r.rank} of ${Number(ranked?.n ?? 0)}` : '-',
          },
          userIds,
          channels: r.whatsapp ? ['push', 'whatsapp'] : ['push', 'sms'],
          source: `result:${testId}:${r.studentId}`,
        });
        sent++;
      }
      await this.db
        .update(testResults)
        .set({ notifiedAt: this.s.now() })
        .where(eq(testResults.id, r.id));
    }
    return sent;
  }

  private async parentUserIds(studentId: number) {
    const rows = await this.db
      .select({ userId: guardians.userId })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(eq(studentGuardians.studentId, studentId));
    return rows.map((r) => r.userId);
  }

  // ---------------- Results ----------------

  async results(id: number, who: Examiner): Promise<TestResults> {
    const t = await this.row(id);
    await this.checkAccess(t, who);
    const [test] = await this.hydrate([t]);
    const rows = await this.db
      .select({
        r: testResults,
        name: students.name,
        admissionNo: students.admissionNo,
      })
      .from(testResults)
      .innerJoin(students, eq(students.id, testResults.studentId))
      .where(eq(testResults.testId, id));
    const cands = await this.candidates(id, t.date);
    const batchOf = new Map(cands.map((c) => [c.id, c.batchName]));
    const out: ResultRow[] = rows.map(({ r, name, admissionNo }) => {
      const subs: ResultRow['subjects'] = {};
      for (const s of test!.subjects) {
        subs[s.subjectId] = {
          marks: r.absent ? null : (r.scores[s.subjectId] ?? null),
          rank: r.subjectRanks[s.subjectId] ?? null,
        };
      }
      return {
        studentId: r.studentId,
        name,
        admissionNo,
        batchName: batchOf.get(r.studentId) ?? '',
        absent: r.absent,
        total: r.total,
        percent: r.percent,
        rank: r.rank,
        subjects: subs,
      };
    });
    out.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name));
    const sat = out.filter((r) => r.total !== null);
    const totals = sat.map((r) => r.total!);
    const distribution = PERCENT_BANDS.map((b) => ({
      label: b.label,
      count: sat.filter((r) => percentBand(r.percent ?? 0) === b.label).length,
    }));
    const bySubject = test!.subjects.map((s) => {
      const marks = sat
        .map((r) => r.subjects[s.subjectId]?.marks)
        .filter((m): m is number => typeof m === 'number');
      return { ...s, average: avg(marks), highest: marks.length ? Math.max(...marks) : null };
    });
    return {
      test: test!,
      rows: out,
      stats: {
        appeared: sat.length,
        absent: out.filter((r) => r.absent).length,
        average: avg(totals),
        highest: totals.length ? Math.max(...totals) : null,
        lowest: totals.length ? Math.min(...totals) : null,
        median: median(totals),
        distribution,
        bySubject,
      },
      questions: t.mode === 'online' ? await this.questionStats(id) : [],
    };
  }

  private async questionStats(testId: number): Promise<TestResults['questions']> {
    const detail = await this.getTest(testId);
    const attempts = await this.db
      .select({ answers: testAttempts.answers })
      .from(testAttempts)
      .where(and(eq(testAttempts.testId, testId), sql`${testAttempts.submittedAt} is not null`));
    return detail.questions.map((q) => {
      let attempted = 0;
      let correct = 0;
      for (const a of attempts) {
        const res = scoreAnswer(q, a.answers[q.id], q.testMarks, q.testNegative);
        if (res.correct !== null) attempted++;
        if (res.correct) correct++;
      }
      return {
        questionId: q.id,
        order: q.order,
        subjectName: q.subjectName,
        difficulty: q.difficulty,
        text: q.text,
        attempted,
        correct,
        correctPercent: attempted ? Math.round((correct / attempted) * 100) : null,
      };
    });
  }

  // ---------------- Online attempts ----------------

  private window(t: TestRow) {
    const start = istDateTime(t.date, t.startTime ?? '00:00');
    return { start, end: new Date(start.getTime() + t.durationMinutes * 60_000) };
  }

  private async studentFor(userId: number) {
    const [st] = await this.db.select().from(students).where(eq(students.userId, userId));
    if (!st) forbidden('Only students can take online tests.');
    return st;
  }

  async startAttempt(testId: number, userId: number): Promise<Attempt> {
    const st = await this.studentFor(userId);
    const t = await this.row(testId);
    if (t.mode !== 'online' || t.status !== 'scheduled') conflict('This test is not open.');
    const cands = await this.candidates(testId, t.date);
    if (!cands.some((c) => c.id === st.id)) forbidden('This test is not for your batch.');
    const [existing] = await this.db
      .select()
      .from(testAttempts)
      .where(and(eq(testAttempts.testId, testId), eq(testAttempts.studentId, st.id)));
    if (existing) return this.getAttempt(existing.id, userId);
    const { start, end } = this.window(t);
    const now = this.s.now();
    if (now < start) conflict('The test has not started yet.');
    if (now >= end) conflict('The test is over.');
    const detail = await this.getTest(testId);
    const order = detail.questions.map((q) => q.id);
    const [res] = await this.db
      .insert(testAttempts)
      .values({
        testId,
        studentId: st.id,
        startedAt: now,
        endsAt: end,
        answers: {},
        review: [],
        questionOrder: t.shuffle ? seededShuffle(order, st.id * 7919 + testId) : order,
      })
      .$returningId();
    return this.getAttempt(res!.id, userId);
  }

  private async attemptRow(attemptId: number, userId: number) {
    const st = await this.studentFor(userId);
    const [a] = await this.db.select().from(testAttempts).where(eq(testAttempts.id, attemptId));
    if (!a || a.studentId !== st.id) notFound('Attempt not found.');
    return a;
  }

  async getAttempt(attemptId: number, userId: number): Promise<Attempt> {
    let a = await this.attemptRow(attemptId, userId);
    if (!a.submittedAt && this.s.now() >= a.endsAt) {
      await this.submitAttempt(a.id);
      a = await this.attemptRow(attemptId, userId);
    }
    const t = await this.row(a.testId);
    const detail = await this.getTest(a.testId);
    const byId = new Map(detail.questions.map((q) => [q.id, q]));
    return {
      id: a.id,
      testId: a.testId,
      testName: t.name,
      startedAt: a.startedAt.toISOString(),
      endsAt: a.endsAt.toISOString(),
      submittedAt: a.submittedAt?.toISOString() ?? null,
      instructions: t.instructions,
      questions: a.questionOrder
        .map((id, i) => {
          const q = byId.get(id);
          return q
            ? {
                questionId: q.id,
                order: i + 1,
                subjectId: q.subjectId,
                subjectName: q.subjectName,
                type: q.type,
                text: q.text,
                options: q.options,
                marks: q.testMarks,
                negative: q.testNegative,
              }
            : null;
        })
        .filter((q) => q !== null),
      answers: Object.fromEntries(Object.entries(a.answers).map(([k, v]) => [Number(k), v])),
      review: a.review,
    };
  }

  async saveAnswers(
    attemptId: number,
    userId: number,
    body: { answers: Array<{ questionId: number; answer: Answer; review?: boolean }> },
  ) {
    const a = await this.attemptRow(attemptId, userId);
    if (a.submittedAt) conflict('This test has been submitted.');
    // A few seconds' grace for answers sent just as time ran out.
    if (this.s.now().getTime() > a.endsAt.getTime() + 15_000) {
      await this.submitAttempt(a.id);
      conflict('Time is up. Your answers were submitted.');
    }
    const allowed = new Set(a.questionOrder);
    if (body.answers.some((x) => !allowed.has(x.questionId)))
      badRequest('That question is not in this test.');
    const answers = { ...a.answers };
    const review = new Set(a.review);
    for (const x of body.answers) {
      if (x.answer === null) delete answers[x.questionId];
      else answers[x.questionId] = x.answer;
      if (x.review === true) review.add(x.questionId);
      if (x.review === false) review.delete(x.questionId);
    }
    await this.db
      .update(testAttempts)
      .set({ answers, review: [...review] })
      .where(eq(testAttempts.id, a.id));
    return { saved: body.answers.length };
  }

  async submit(attemptId: number, userId: number) {
    const a = await this.attemptRow(attemptId, userId);
    if (!a.submittedAt) await this.submitAttempt(a.id);
    return this.getAttempt(attemptId, userId);
  }

  /** Scores an attempt into the results table. Safe to call twice. */
  private async submitAttempt(attemptId: number) {
    const [a] = await this.db.select().from(testAttempts).where(eq(testAttempts.id, attemptId));
    if (!a || a.submittedAt) return;
    const detail = await this.getTest(a.testId);
    const scores: Record<string, number> = {};
    for (const s of detail.subjects) scores[s.subjectId] = 0;
    for (const q of detail.questions) {
      const r = scoreAnswer(q, a.answers[q.id], q.testMarks, q.testNegative);
      scores[q.subjectId] = round2((scores[q.subjectId] ?? 0) + r.score);
    }
    const submittedAt = this.s.now() < a.endsAt ? this.s.now() : a.endsAt;
    await this.db.transaction(async (tx) => {
      await tx.update(testAttempts).set({ submittedAt }).where(eq(testAttempts.id, a.id));
      await tx
        .insert(testResults)
        .values({
          testId: a.testId,
          studentId: a.studentId,
          absent: false,
          scores,
          subjectRanks: {},
        })
        .onDuplicateKeyUpdate({ set: { absent: false, scores } });
    });
    await this.recompute(a.testId);
  }

  /** Submits attempts whose time ran out, for one test or all. */
  async closeExpiredAttempts(testId?: number) {
    const where: SQL[] = [
      sql`${testAttempts.submittedAt} is null`,
      lte(testAttempts.endsAt, this.s.now()),
    ];
    if (testId) where.push(eq(testAttempts.testId, testId));
    const open = await this.db
      .select({ id: testAttempts.id })
      .from(testAttempts)
      .where(and(...where))
      .limit(500);
    for (const o of open) await this.submitAttempt(o.id);
    return open.length;
  }

  // ---------------- Families and report cards ----------------

  async studentResults(
    studentId: number,
    from?: string,
    to?: string,
  ): Promise<StudentTestResult[]> {
    const where: SQL[] = [eq(testResults.studentId, studentId), eq(tests.status, 'published')];
    if (from) where.push(gte(tests.date, from));
    if (to) where.push(lte(tests.date, to));
    const rows = await this.db
      .select({ r: testResults, t: tests })
      .from(testResults)
      .innerJoin(tests, eq(tests.id, testResults.testId))
      .where(and(...where))
      .orderBy(desc(tests.date), desc(tests.id));
    if (!rows.length) return [];
    const hydrated = await this.hydrate(rows.map((x) => x.t));
    const ids = rows.map((x) => x.t.id);
    const stats = await this.db
      .select({
        testId: testResults.testId,
        ranked: sql<number>`sum(case when ${testResults.rank} is not null then 1 else 0 end)`,
        average: sql<number | null>`avg(${testResults.percent})`,
      })
      .from(testResults)
      .where(inArray(testResults.testId, ids))
      .groupBy(testResults.testId);
    return rows.map(({ r, t }) => {
      const h = hydrated.find((x) => x.id === t.id)!;
      const st = stats.find((x) => x.testId === t.id);
      return {
        testId: t.id,
        name: t.name,
        kind: t.kind,
        date: t.date,
        maxMarks: h.maxMarks,
        absent: r.absent,
        total: r.total,
        percent: r.percent,
        rank: r.rank,
        outOf: Number(st?.ranked ?? 0),
        classAverage:
          st?.average === null || st?.average === undefined ? null : round2(Number(st.average)),
        subjects: h.subjects.map((s) => ({
          subjectId: s.subjectId,
          subjectName: s.subjectName,
          marks: r.absent ? null : (r.scores[s.subjectId] ?? null),
          maxMarks: s.maxMarks,
        })),
      };
    });
  }

  async mine(userId: number, role: string): Promise<MyTests> {
    const ids = await this.admissions.myStudentIds(userId, role);
    if (!ids.length) return { students: [] };
    const list = await this.db
      .select({ id: students.id, name: students.name })
      .from(students)
      .where(inArray(students.id, ids))
      .orderBy(asc(students.name));
    const today = this.today();
    const now = this.s.now();
    const out: MyTests['students'] = [];
    for (const st of list) {
      const batchRows = await this.db
        .select({ batchId: enrollments.batchId })
        .from(enrollments)
        .where(and(eq(enrollments.studentId, st.id), eq(enrollments.status, 'active')));
      const batchIds = batchRows.map((b) => b.batchId);
      const upcomingRows = batchIds.length
        ? await this.db
            .select()
            .from(tests)
            .where(
              and(
                eq(tests.status, 'scheduled'),
                gte(tests.date, addDays(today, -1)),
                sql`${tests.id} in (select test_id from test_batches where batch_id in (${sql.join(batchIds, sql`, `)}))`,
              ),
            )
            .orderBy(asc(tests.date), asc(tests.startTime))
        : [];
      const attempts = upcomingRows.length
        ? await this.db
            .select()
            .from(testAttempts)
            .where(
              and(
                eq(testAttempts.studentId, st.id),
                inArray(
                  testAttempts.testId,
                  upcomingRows.map((u) => u.id),
                ),
              ),
            )
        : [];
      const hydrated = await this.hydrate(upcomingRows);
      out.push({
        id: st.id,
        name: st.name,
        upcoming: hydrated.map((h) => {
          const row = upcomingRows.find((u) => u.id === h.id)!;
          const a = attempts.find((x) => x.testId === h.id);
          const w = this.window(row);
          return {
            ...h,
            attemptId: a?.id ?? null,
            submitted: Boolean(a?.submittedAt),
            open: h.mode === 'online' && now >= w.start && now < w.end && !a?.submittedAt,
          };
        }),
        results: await this.studentResults(st.id),
      });
    }
    return { students: out };
  }

  async reportCard(studentId: number, from?: string, to?: string): Promise<ReportCard> {
    const end = to ?? this.today();
    const start = from ?? addDays(end, -89);
    const [st] = await this.db.select().from(students).where(eq(students.id, studentId));
    if (!st) notFound('Student not found.');
    const enrolled = await this.db
      .select({ name: batches.name, course: courses.name })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .innerJoin(courses, eq(courses.id, batches.courseId))
      .where(and(eq(enrollments.studentId, studentId), ne(enrollments.status, 'dropped')));
    const results = (await this.studentResults(studentId, start, end)).reverse();
    const taken = results.filter((r) => !r.absent && r.total !== null);
    const subjectMap = new Map<
      number,
      { name: string; marks: number; max: number; trend: number[] }
    >();
    for (const r of taken) {
      for (const s of r.subjects) {
        if (s.marks === null) continue;
        const cur = subjectMap.get(s.subjectId) ?? {
          name: s.subjectName,
          marks: 0,
          max: 0,
          trend: [],
        };
        cur.marks = round2(cur.marks + s.marks);
        cur.max = round2(cur.max + s.maxMarks);
        cur.trend.push(pct(s.marks, s.maxMarks) ?? 0);
        subjectMap.set(s.subjectId, cur);
      }
    }
    const colors = subjectMap.size
      ? await this.db
          .select({ id: subjects.id, color: subjects.color })
          .from(subjects)
          .where(inArray(subjects.id, [...subjectMap.keys()]))
      : [];
    const bySubject = [...subjectMap.entries()]
      .map(([subjectId, v]) => ({
        subjectId,
        subjectName: v.name,
        subjectColor: colors.find((c) => c.id === subjectId)?.color ?? null,
        marks: v.marks,
        maxMarks: v.max,
        percent: pct(v.marks, v.max),
        trend: v.trend,
      }))
      .sort((a, b) => a.subjectName.localeCompare(b.subjectName));
    const ranked = [...bySubject]
      .filter((b) => b.percent !== null)
      .sort((a, b) => b.percent! - a.percent!);
    const totalMarks = taken.reduce((s, r) => s + r.total!, 0);
    const totalMax = taken.reduce((s, r) => s + r.maxMarks, 0);
    const att = await this.attendance.forStudent(studentId, start, end);
    const ranks = taken.map((r) => r.rank).filter((r): r is number => r !== null);
    return {
      student: {
        id: st.id,
        name: st.name,
        admissionNo: st.admissionNo,
        batches: [...new Set(enrolled.map((e) => e.name))],
        course: enrolled[0]?.course ?? null,
        photoUrl: null,
      },
      from: start,
      to: end,
      tests: results.reverse(),
      bySubject,
      overall: {
        percent: pct(totalMarks, totalMax),
        testsTaken: taken.length,
        testsMissed: results.filter((r) => r.absent).length,
        bestRank: ranks.length ? Math.min(...ranks) : null,
        strongest: ranked.length > 1 ? ranked[0]!.subjectName : null,
        weakest: ranked.length > 1 ? ranked[ranked.length - 1]!.subjectName : null,
      },
      attendance: att.counts ?? attendanceCounts({ present: 0, absent: 0, late: 0, excused: 0 }),
      generatedAt: this.s.now().toISOString(),
    };
  }
}
