import {
  addGst,
  formatDay,
  formatRupees,
  istDate,
  istDateTime,
  maskPhone,
  minutesOf,
  rankCandidates,
  round2,
  scoreAnswer,
  slabLabel,
  slugify,
  type Answer,
  type Candidate,
  type CandidateAttempt,
  type CandidateSession,
  type CandidateStage,
  type PublicCandidate,
  type PublicScholarship,
  type Question,
  type Scholarship,
  type ScholarshipAward,
  type ScholarshipDetail,
  type ScholarshipPaymentOrder,
  type ScholarshipStatus,
  type SlabInput,
} from '@coaching/types';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { and, asc, desc, eq, gt, gte, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type {
  candidateMarksBodySchema,
  candidateQuerySchema,
  offlineFeeBodySchema,
  scholarshipBodySchema,
  scholarshipRegisterBodySchema,
} from '@coaching/types';
import { generateOtp, hashOtp, verifyOtpHash } from '../../auth/crypto';
import { nextSequence } from '../../core/sequence';
import type { Services } from '../../core/services';
import {
  centres,
  courses,
  enquiries,
  scholarshipCandidates,
  scholarshipOtps,
  scholarshipQuestions,
  scholarshipSlabs,
  scholarshipTests,
} from '../../db/schema';
import { AppError } from '../../errors';
import { badRequest, conflict, forbidden, isDuplicateKey, notFound } from '../../http';
import type { ExamsService } from '../exams/service';
import type { FeesService } from '../fees/service';

type Body = z.output<typeof scholarshipBodySchema>;
type RegisterBody = z.output<typeof scholarshipRegisterBodySchema>;
type CandidateQuery = z.output<typeof candidateQuerySchema>;
type MarksBody = z.output<typeof candidateMarksBodySchema>;
type OfflineFee = z.output<typeof offlineFeeBodySchema>;
type TestRow = typeof scholarshipTests.$inferSelect;
type CandidateRow = typeof scholarshipCandidates.$inferSelect;

const SESSION_TTL_MS = 6 * 3_600_000;
const MAX_PER_PHONE = 5;
const OPEN_ENQUIRY = ['new', 'contacted', 'demo_booked', 'demo_done', 'negotiating'] as const;

export interface CandidateToken {
  scholarshipId: number;
  phone: string;
}

function timeOf(minutes: number) {
  const m = Math.min(minutes, 23 * 60 + 59);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

const nameKey = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * The scholarship entrance test: set-up and results for staff, and the public page where
 * parents register children, pay the test fee and the children take the test.
 */
export class ScholarshipService {
  constructor(
    private readonly s: Services,
    private readonly exams: ExamsService,
    private readonly fees: FeesService,
  ) {}

  private get db() {
    return this.s.db;
  }

  today() {
    return istDate(this.s.now());
  }

  // ---------------- Set-up ----------------

  private async row(id: number): Promise<TestRow> {
    const [t] = await this.db.select().from(scholarshipTests).where(eq(scholarshipTests.id, id));
    if (!t) notFound('Scholarship test');
    return t;
  }

  private async rowBySlug(slug: string): Promise<TestRow> {
    const [t] = await this.db
      .select()
      .from(scholarshipTests)
      .where(eq(scholarshipTests.slug, slug));
    if (!t || t.status === 'draft') notFound('Scholarship test');
    return t;
  }

  private async slabsOf(ids: number[]) {
    if (!ids.length) return [];
    return this.db
      .select()
      .from(scholarshipSlabs)
      .where(inArray(scholarshipSlabs.scholarshipId, ids))
      .orderBy(asc(scholarshipSlabs.sortOrder), asc(scholarshipSlabs.id));
  }

  private async hydrate(rows: TestRow[]): Promise<Scholarship[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const slabs = await this.slabsOf(ids);
    const qCounts = await this.db
      .select({ id: scholarshipQuestions.scholarshipId, n: sql<number>`count(*)` })
      .from(scholarshipQuestions)
      .where(inArray(scholarshipQuestions.scholarshipId, ids))
      .groupBy(scholarshipQuestions.scholarshipId);
    const counts = await this.db
      .select({
        id: scholarshipCandidates.scholarshipId,
        registered: sql<number>`count(*)`,
        paid: sql<number>`sum(${scholarshipCandidates.feeStatus} = 'paid')`,
        appeared: sql<number>`sum(${scholarshipCandidates.score} is not null and ${scholarshipCandidates.absent} = 0)`,
        awarded: sql<number>`sum(${scholarshipCandidates.percentOff} is not null)`,
        admitted: sql<number>`sum(${enquiries.status} = 'converted')`,
      })
      .from(scholarshipCandidates)
      .leftJoin(enquiries, eq(enquiries.id, scholarshipCandidates.enquiryId))
      .where(inArray(scholarshipCandidates.scholarshipId, ids))
      .groupBy(scholarshipCandidates.scholarshipId);
    const courseIds = [...new Set(rows.flatMap((r) => r.courseIds))];
    const centreIds = [...new Set(rows.flatMap((r) => r.centreIds))];
    const courseNames = new Map(
      courseIds.length
        ? (
            await this.db
              .select({ id: courses.id, name: courses.name })
              .from(courses)
              .where(inArray(courses.id, courseIds))
          ).map((c) => [c.id, c.name])
        : [],
    );
    const centreNames = new Map(
      centreIds.length
        ? (
            await this.db
              .select({ id: centres.id, name: centres.name })
              .from(centres)
              .where(inArray(centres.id, centreIds))
          ).map((c) => [c.id, c.name])
        : [],
    );
    const { gstRatePercent } = await this.s.settings.get('fees');
    return rows.map((r) => {
      const c = counts.find((x) => x.id === r.id);
      return {
        id: r.id,
        name: r.name,
        slug: r.slug,
        description: r.description,
        mode: r.mode,
        status: r.status,
        classLevels: r.classLevels,
        courseIds: r.courseIds,
        courseNames: r.courseIds.map((id) => courseNames.get(id)).filter((n) => !!n) as string[],
        centres: r.centreIds
          .filter((id) => centreNames.has(id))
          .map((id) => ({ id, name: centreNames.get(id)! })),
        testDate: r.testDate,
        startTime: r.startTime,
        endTime: r.endTime,
        durationMinutes: r.durationMinutes,
        registrationCloses: r.registrationCloses,
        feePaise: r.feePaise,
        feeTotal: addGst(r.feePaise, gstRatePercent).total,
        gstRatePercent,
        instructions: r.instructions,
        maxMarks: Number(r.maxMarks),
        questionCount: Number(qCounts.find((q) => q.id === r.id)?.n ?? 0),
        slabs: slabs
          .filter((sl) => sl.scholarshipId === r.id)
          .map((sl) => {
            const input = {
              basis: sl.basis,
              threshold: Number(sl.threshold),
              percentOff: sl.percentOff,
            };
            return { id: sl.id, ...input, label: slabLabel(input) };
          }),
        discountValidUntil: r.discountValidUntil,
        resultsAt: r.resultsAt?.toISOString() ?? null,
        counts: {
          registered: Number(c?.registered ?? 0),
          paid: Number(c?.paid ?? 0),
          appeared: Number(c?.appeared ?? 0),
          awarded: Number(c?.awarded ?? 0),
          admitted: Number(c?.admitted ?? 0),
        },
      };
    });
  }

  async list(): Promise<Scholarship[]> {
    const rows = await this.db
      .select()
      .from(scholarshipTests)
      .orderBy(desc(scholarshipTests.testDate), desc(scholarshipTests.id));
    return this.hydrate(rows);
  }

  private async paper(id: number) {
    const links = await this.db
      .select()
      .from(scholarshipQuestions)
      .where(eq(scholarshipQuestions.scholarshipId, id))
      .orderBy(asc(scholarshipQuestions.sortOrder));
    const qs = await this.exams.questionsByIds(links.map((l) => l.questionId));
    const byId = new Map(qs.map((q) => [q.id, q]));
    return links
      .map((l) => {
        const q = byId.get(l.questionId);
        return q ? { q, marks: Number(l.marks), negative: Number(l.negative) } : null;
      })
      .filter((x): x is { q: Question; marks: number; negative: number } => x !== null);
  }

  async get(id: number): Promise<ScholarshipDetail> {
    const [t] = await this.hydrate([await this.row(id)]);
    const paper = await this.paper(id);
    return {
      ...t!,
      questions: paper.map(({ q, marks, negative }) => ({
        questionId: q.id,
        subjectName: q.subjectName,
        chapterName: q.chapterName,
        type: q.type,
        difficulty: q.difficulty,
        text: q.text,
        marks,
        negative,
      })),
    };
  }

  private async startedCount(id: number) {
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(scholarshipCandidates)
      .where(
        and(
          eq(scholarshipCandidates.scholarshipId, id),
          or(isNotNull(scholarshipCandidates.startedAt), isNotNull(scholarshipCandidates.score)),
        ),
      );
    return Number(r?.n ?? 0);
  }

  async save(input: Body, by: number, id?: number): Promise<ScholarshipDetail> {
    const existing = id ? await this.row(id) : null;
    if (existing?.status === 'results')
      conflict('Results are out. Take them back first to change the test.');

    const qs = await this.exams.questionsByIds(input.questions.map((q) => q.questionId));
    if (qs.length !== input.questions.length) badRequest('A question was not found in the bank.');
    if (qs.some((q) => !q.active)) badRequest('A question is switched off in the bank.');
    if (input.mode === 'online' && qs.some((q) => q.type === 'subjective'))
      badRequest('Online tests can only have questions that are marked automatically.');
    const byId = new Map(qs.map((q) => [q.id, q]));
    const paper = input.questions.map((x, i) => {
      const q = byId.get(x.questionId)!;
      return {
        questionId: q.id,
        sortOrder: i + 1,
        marks: x.marks ?? q.marks,
        negative: x.negative ?? q.negative,
      };
    });
    const maxMarks = paper.length
      ? round2(paper.reduce((sum, q) => sum + q.marks, 0))
      : (input.maxMarks ?? 0);

    if (existing) {
      const started = await this.startedCount(existing.id);
      if (started) {
        const before = await this.db
          .select()
          .from(scholarshipQuestions)
          .where(eq(scholarshipQuestions.scholarshipId, existing.id))
          .orderBy(asc(scholarshipQuestions.sortOrder));
        const same =
          before.length === paper.length &&
          before.every(
            (b, i) =>
              b.questionId === paper[i]!.questionId &&
              Number(b.marks) === paper[i]!.marks &&
              Number(b.negative) === paper[i]!.negative,
          );
        if (!same || existing.mode !== input.mode || Number(existing.maxMarks) !== maxMarks)
          conflict('Candidates have already taken this test, so the paper cannot change.');
      }
    }

    const endTime =
      input.mode === 'online'
        ? (input.endTime ?? timeOf(minutesOf(input.startTime) + input.durationMinutes))
        : timeOf(minutesOf(input.startTime) + input.durationMinutes);
    const values = {
      name: input.name,
      slug: input.slug ?? existing?.slug ?? slugify(input.name),
      description: input.description,
      mode: input.mode,
      classLevels: input.classLevels,
      courseIds: input.courseIds,
      centreIds: input.mode === 'centre' ? input.centreIds : [],
      testDate: input.testDate,
      startTime: input.startTime,
      endTime,
      durationMinutes: input.durationMinutes,
      registrationCloses: input.registrationCloses,
      feePaise: input.feePaise,
      instructions: input.instructions,
      maxMarks,
      discountValidUntil: input.discountValidUntil ?? null,
    };
    let savedId = id ?? 0;
    try {
      await this.db.transaction(async (tx) => {
        if (existing) {
          await tx.update(scholarshipTests).set(values).where(eq(scholarshipTests.id, existing.id));
        } else {
          const [r] = await tx
            .insert(scholarshipTests)
            .values({ ...values, createdBy: by, createdAt: this.s.now() })
            .$returningId();
          savedId = r!.id;
        }
        await tx
          .delete(scholarshipQuestions)
          .where(eq(scholarshipQuestions.scholarshipId, savedId));
        if (paper.length)
          await tx
            .insert(scholarshipQuestions)
            .values(paper.map((p) => ({ ...p, scholarshipId: savedId })));
        await tx.delete(scholarshipSlabs).where(eq(scholarshipSlabs.scholarshipId, savedId));
        if (input.slabs.length)
          await tx.insert(scholarshipSlabs).values(
            input.slabs.map((sl, i) => ({
              scholarshipId: savedId,
              basis: sl.basis,
              threshold: sl.threshold,
              percentOff: sl.percentOff,
              sortOrder: i,
            })),
          );
      });
    } catch (error) {
      if (isDuplicateKey(error))
        conflict('Another scholarship test already uses that web address. Pick another.');
      throw error;
    }
    return this.get(savedId);
  }

  async setStatus(id: number, status: 'open' | 'draft') {
    const t = await this.row(id);
    if (t.status === 'results') conflict('Results are out. Take them back first.');
    if (status === 'draft') {
      const [r] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(scholarshipCandidates)
        .where(eq(scholarshipCandidates.scholarshipId, id));
      if (Number(r?.n)) conflict('Children have registered, so the page has to stay open.');
    } else {
      if (t.mode === 'online' && !(await this.paper(id)).length)
        badRequest('Add questions before opening registration.');
      if (t.registrationCloses < this.today())
        badRequest('Registration would already be closed. Move the closing date first.');
    }
    await this.db.update(scholarshipTests).set({ status }).where(eq(scholarshipTests.id, id));
    return this.get(id);
  }

  async remove(id: number) {
    const t = await this.row(id);
    const [r] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(scholarshipCandidates)
      .where(eq(scholarshipCandidates.scholarshipId, id));
    if (Number(r?.n)) conflict('Children have registered for this test, so it cannot be deleted.');
    await this.db.delete(scholarshipTests).where(eq(scholarshipTests.id, t.id));
  }

  // ---------------- Candidates (staff) ----------------

  private window(t: TestRow) {
    const opens = istDateTime(t.testDate, t.startTime);
    const closes = istDateTime(t.testDate, t.endTime);
    return { opens, closes };
  }

  private stage(c: CandidateRow, t: TestRow): CandidateStage {
    if (t.status === 'results' && c.score !== null && !c.absent) return 'result';
    if (c.absent) return 'absent';
    if (c.submittedAt || c.score !== null) return 'submitted';
    if (c.startedAt) return 'in_progress';
    if (c.feeStatus === 'pending') return 'payment_due';
    if (t.mode === 'online' && this.s.now() >= this.window(t).closes) return 'absent';
    return 'ready';
  }

  private async toCandidates(rows: CandidateRow[], t: TestRow): Promise<Candidate[]> {
    const centreIds = [...new Set(rows.map((r) => r.centreId).filter((x): x is number => !!x))];
    const names = new Map(
      centreIds.length
        ? (
            await this.db
              .select({ id: centres.id, name: centres.name })
              .from(centres)
              .where(inArray(centres.id, centreIds))
          ).map((c) => [c.id, c.name])
        : [],
    );
    const enquiryIds = rows.map((r) => r.enquiryId).filter((x): x is number => !!x);
    const students = new Map(
      enquiryIds.length
        ? (
            await this.db
              .select({ id: enquiries.id, studentId: enquiries.studentId })
              .from(enquiries)
              .where(inArray(enquiries.id, enquiryIds))
          ).map((e) => [e.id, e.studentId])
        : [],
    );
    const slabs = await this.slabsOf([t.id]);
    const max = Number(t.maxMarks);
    return rows.map((r) => {
      const slab = slabs.find((s) => s.id === r.slabId);
      const score = r.score === null ? null : Number(r.score);
      return {
        id: r.id,
        scholarshipId: r.scholarshipId,
        rollNo: r.rollNo,
        studentName: r.studentName,
        parentName: r.parentName,
        phone: r.phone,
        email: r.email,
        classLevel: r.classLevel,
        school: r.school,
        centreId: r.centreId,
        centreName: r.centreId ? (names.get(r.centreId) ?? null) : null,
        enquiryId: r.enquiryId,
        studentId: r.studentId ?? (r.enquiryId ? (students.get(r.enquiryId) ?? null) : null),
        feeStatus: r.feeStatus,
        feePaid: r.feePaid,
        feeReceiptNo: r.feeReceiptNo,
        stage: this.stage(r, t),
        startedAt: r.startedAt?.toISOString() ?? null,
        submittedAt: r.submittedAt?.toISOString() ?? null,
        absent: r.absent,
        score,
        scorePercent: score !== null && max > 0 ? round2((score / max) * 100) : null,
        rank: r.rank,
        percentile: r.percentile === null ? null : Number(r.percentile),
        percentOff: r.percentOff,
        slabLabel: slab
          ? slabLabel({
              basis: slab.basis,
              threshold: Number(slab.threshold),
              percentOff: slab.percentOff,
            })
          : null,
        createdAt: r.createdAt.toISOString(),
      };
    });
  }

  async candidates(id: number, q: CandidateQuery): Promise<Candidate[]> {
    const t = await this.row(id);
    if (t.mode === 'online') await this.closeExpired(id);
    const where = [eq(scholarshipCandidates.scholarshipId, id)];
    if (q.centreId) where.push(eq(scholarshipCandidates.centreId, q.centreId));
    if (q.awarded === 'true') where.push(isNotNull(scholarshipCandidates.percentOff));
    if (q.q) {
      const needle = `%${q.q}%`;
      const digits = q.q.replace(/\D/g, '');
      const conds = [
        sql`${scholarshipCandidates.studentName} like ${needle}`,
        sql`${scholarshipCandidates.rollNo} like ${needle}`,
        sql`${scholarshipCandidates.parentName} like ${needle}`,
      ];
      if (digits.length >= 4) conds.push(sql`${scholarshipCandidates.phone} like ${`%${digits}%`}`);
      where.push(or(...conds)!);
    }
    const rows = await this.db
      .select()
      .from(scholarshipCandidates)
      .where(and(...where))
      .orderBy(
        sql`${scholarshipCandidates.rank} is null`,
        asc(scholarshipCandidates.rank),
        asc(scholarshipCandidates.rollNo),
      );
    const list = await this.toCandidates(rows, t);
    return q.stage ? list.filter((c) => c.stage === q.stage) : list;
  }

  private async candidateRow(id: number): Promise<CandidateRow> {
    const [c] = await this.db
      .select()
      .from(scholarshipCandidates)
      .where(eq(scholarshipCandidates.id, id));
    if (!c) notFound('Candidate');
    return c;
  }

  /** Centre tests: marks or absent for each candidate. Online tests: absent only. */
  async saveMarks(id: number, body: MarksBody) {
    const t = await this.row(id);
    if (t.status === 'results') conflict('Results are out. Take them back first to change marks.');
    const max = Number(t.maxMarks);
    const rows = await this.db
      .select()
      .from(scholarshipCandidates)
      .where(
        and(
          eq(scholarshipCandidates.scholarshipId, id),
          inArray(
            scholarshipCandidates.id,
            body.marks.map((m) => m.candidateId),
          ),
        ),
      );
    if (rows.length !== new Set(body.marks.map((m) => m.candidateId)).size)
      badRequest('A candidate is not registered for this test.');
    for (const m of body.marks) {
      const c = rows.find((r) => r.id === m.candidateId)!;
      if (t.mode === 'online' && !m.absent)
        badRequest('Online tests are marked automatically. You can only mark a child absent.');
      if (t.mode === 'online' && c.startedAt)
        badRequest(`${c.studentName} has taken the test, so cannot be marked absent.`);
      if (!m.absent && (m.score === null || m.score === undefined))
        badRequest(`Enter marks for ${c.studentName}, or mark them absent.`);
      if (!m.absent && m.score! > max + 1e-9)
        badRequest(`${c.studentName}'s marks are more than the maximum of ${max}.`);
      if (!m.absent && c.feeStatus === 'pending')
        badRequest(`${c.studentName} has not paid the test fee yet.`);
    }
    await this.db.transaction(async (tx) => {
      for (const m of body.marks) {
        await tx
          .update(scholarshipCandidates)
          .set({
            absent: m.absent,
            score: m.absent ? null : round2(m.score!),
            submittedAt: m.absent ? null : this.s.now(),
          })
          .where(eq(scholarshipCandidates.id, m.candidateId));
      }
    });
    return { saved: body.marks.length };
  }

  /** The test fee taken at the centre in cash or by UPI. */
  async markFeePaid(candidateId: number, body: OfflineFee) {
    const c = await this.candidateRow(candidateId);
    if (c.feeStatus !== 'pending') conflict('There is no test fee due for this child.');
    const t = await this.row(c.scholarshipId);
    const total = await this.feeTotal(t);
    await this.db
      .update(scholarshipCandidates)
      .set({
        feeStatus: 'paid',
        feePaid: total,
        feeMode: body.mode,
        feeReference: body.reference,
        feeReceiptNo: await this.receiptNo(),
        paidAt: this.s.now(),
      })
      .where(eq(scholarshipCandidates.id, c.id));
    const [out] = await this.toCandidates([await this.candidateRow(c.id)], t);
    return out!;
  }

  private async feeTotal(t: TestRow) {
    const { gstRatePercent } = await this.s.settings.get('fees');
    return addGst(t.feePaise, gstRatePercent).total;
  }

  private async receiptNo() {
    const n = await nextSequence(this.db, 'scholarship-fee');
    return `STF-${String(n).padStart(5, '0')}`;
  }

  // ---------------- Results ----------------

  /** Ranks everyone who appeared, without saving. */
  async preview(id: number) {
    const t = await this.row(id);
    if (t.mode === 'online') await this.closeExpired(id);
    const rows = await this.db
      .select()
      .from(scholarshipCandidates)
      .where(
        and(
          eq(scholarshipCandidates.scholarshipId, id),
          isNotNull(scholarshipCandidates.score),
          eq(scholarshipCandidates.absent, false),
        ),
      );
    const slabs = await this.slabsOf([id]);
    const inputs: SlabInput[] = slabs.map((s) => ({
      basis: s.basis,
      threshold: Number(s.threshold),
      percentOff: s.percentOff,
    }));
    const ranked = rankCandidates(
      rows.map((r) => ({ id: r.id, score: Number(r.score) })),
      inputs,
      Number(t.maxMarks),
    );
    return { t, rows, slabs, ranked };
  }

  async results(id: number) {
    const { t, rows, slabs, ranked } = await this.preview(id);
    const max = Number(t.maxMarks);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const [all] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(scholarshipCandidates)
      .where(eq(scholarshipCandidates.scholarshipId, id));
    const pending = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(scholarshipCandidates)
      .where(
        and(
          eq(scholarshipCandidates.scholarshipId, id),
          isNull(scholarshipCandidates.score),
          eq(scholarshipCandidates.absent, false),
          ...(t.mode === 'online'
            ? [
                isNotNull(scholarshipCandidates.startedAt),
                isNull(scholarshipCandidates.submittedAt),
              ]
            : [sql`${scholarshipCandidates.feeStatus} <> 'pending'`]),
        ),
      );
    const slabTotals = slabs.map((s, i) => ({
      label: slabLabel({
        basis: s.basis,
        threshold: Number(s.threshold),
        percentOff: s.percentOff,
      }),
      percentOff: s.percentOff,
      count: ranked.filter((r) => r.slabIndex === i).length,
    }));
    const scores = ranked.map((r) => r.score);
    return {
      status: t.status as ScholarshipStatus,
      registered: Number(all?.n ?? 0),
      appeared: ranked.length,
      /** Centre tests: children with no marks yet. Online: attempts still running. */
      waiting: Number(pending[0]?.n ?? 0),
      maxMarks: max,
      average: scores.length ? round2(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      highest: scores.length ? Math.max(...scores) : null,
      slabs: slabTotals,
      rows: ranked.map((r) => {
        const c = byId.get(r.id)!;
        return {
          candidateId: r.id,
          rollNo: c.rollNo,
          studentName: c.studentName,
          classLevel: c.classLevel,
          score: r.score,
          scorePercent: max > 0 ? round2((r.score / max) * 100) : 0,
          rank: r.rank,
          percentile: r.percentile,
          percentOff: r.percentOff,
          slabLabel: r.slabIndex === null ? null : slabTotals[r.slabIndex]!.label,
        };
      }),
    };
  }

  /** Saves ranks and awards, turns every candidate into an enquiry follow-up, and tells parents. */
  async publish(id: number) {
    const { t, rows, slabs, ranked } = await this.preview(id);
    if (t.status === 'results') conflict('Results are already out.');
    if (t.status === 'draft') conflict('Open the test first.');
    if (!ranked.length) badRequest('Nobody has marks yet.');
    if (t.mode === 'online' && this.s.now() < this.window(t).closes)
      conflict('The test window is still open. Publish once it closes.');
    const firstTime = !t.resultsAt;
    const max = Number(t.maxMarks);
    const today = this.today();
    const n = ranked.length;
    await this.db.transaction(async (tx) => {
      await tx
        .update(scholarshipCandidates)
        .set({ rank: null, percentile: null, slabId: null, percentOff: null })
        .where(eq(scholarshipCandidates.scholarshipId, id));
      // Registered children who never sat the test are absent.
      await tx
        .update(scholarshipCandidates)
        .set({ absent: true })
        .where(
          and(eq(scholarshipCandidates.scholarshipId, id), isNull(scholarshipCandidates.score)),
        );
      for (const r of ranked) {
        await tx
          .update(scholarshipCandidates)
          .set({
            rank: r.rank,
            percentile: r.percentile,
            slabId: r.slabIndex === null ? null : slabs[r.slabIndex]!.id,
            percentOff: r.percentOff,
          })
          .where(eq(scholarshipCandidates.id, r.id));
      }
      await tx
        .update(scholarshipTests)
        .set({ status: 'results', resultsAt: t.resultsAt ?? this.s.now() })
        .where(eq(scholarshipTests.id, id));
    });

    if (firstTime) {
      const institute = await this.s.settings.get('institute');
      for (const r of ranked) {
        const c = rows.find((x) => x.id === r.id)!;
        const pct = max > 0 ? round2((r.score / max) * 100) : 0;
        const award = r.percentOff
          ? `${r.percentOff}% scholarship (${slabLabel({ ...slabs[r.slabIndex!]!, threshold: Number(slabs[r.slabIndex!]!.threshold) })})`
          : 'no scholarship';
        if (c.enquiryId) {
          const line = `Scholarship test "${t.name}" (${formatDay(t.testDate)}): ${r.score}/${max} (${pct}%), rank ${r.rank} of ${n}, ${award}.`;
          await this.db
            .update(enquiries)
            .set({
              notes: sql`trim(concat(coalesce(${enquiries.notes}, ''), '\n', ${line}))`,
              nextFollowUpOn: sql`case when ${enquiries.status} in ('new','contacted','demo_booked','demo_done','negotiating') then ${today} else ${enquiries.nextFollowUpOn} end`,
            })
            .where(eq(enquiries.id, c.enquiryId));
        }
        await this.s.notifier.notify({
          template: 'scholarship.result',
          params: {
            student: c.studentName,
            test: t.name,
            score: `${r.score}/${max}`,
            rank: `${r.rank} of ${n}`,
            award: r.percentOff
              ? `${r.percentOff}% off the course fee`
              : 'no scholarship this time',
            institute: institute.name,
          },
          userIds: [],
          phones: [c.phone],
          source: `scholarship:${id}`,
        });
      }
    }
    return this.results(id);
  }

  /** Takes results back to fix marks or slabs. Parents are not messaged again. */
  async unpublish(id: number) {
    const t = await this.row(id);
    if (t.status !== 'results') conflict('Results are not out.');
    await this.db.transaction(async (tx) => {
      await tx.update(scholarshipTests).set({ status: 'open' }).where(eq(scholarshipTests.id, id));
      // Absent was only set for those who never sat it; keep marks entered by staff.
      await tx
        .update(scholarshipCandidates)
        .set({ absent: false })
        .where(
          and(
            eq(scholarshipCandidates.scholarshipId, id),
            isNull(scholarshipCandidates.score),
            isNull(scholarshipCandidates.startedAt),
          ),
        );
    });
    return this.get(id);
  }

  // ---------------- Awards at admission ----------------

  /** The best scholarship a student earned, through the enquiry they were admitted from. */
  async awardsFor(studentId: number): Promise<ScholarshipAward[]> {
    const rows = await this.db
      .select({ c: scholarshipCandidates, t: scholarshipTests })
      .from(scholarshipCandidates)
      .innerJoin(scholarshipTests, eq(scholarshipTests.id, scholarshipCandidates.scholarshipId))
      .leftJoin(enquiries, eq(enquiries.id, scholarshipCandidates.enquiryId))
      .where(
        and(
          or(eq(scholarshipCandidates.studentId, studentId), eq(enquiries.studentId, studentId)),
          eq(scholarshipTests.status, 'results'),
          isNotNull(scholarshipCandidates.percentOff),
        ),
      )
      .orderBy(desc(scholarshipCandidates.percentOff));
    const today = this.today();
    const slabs = await this.slabsOf([...new Set(rows.map((r) => r.t.id))]);
    return rows.map(({ c, t }) => {
      const slab = slabs.find((s) => s.id === c.slabId);
      const label = slab
        ? slabLabel({
            basis: slab.basis,
            threshold: Number(slab.threshold),
            percentOff: slab.percentOff,
          })
        : `${c.percentOff}% off`;
      return {
        candidateId: c.id,
        scholarshipId: t.id,
        scholarshipName: t.name,
        rollNo: c.rollNo,
        rank: c.rank ?? 0,
        percentOff: c.percentOff!,
        slabLabel: label,
        courseIds: t.courseIds,
        validUntil: t.discountValidUntil,
        valid: !t.discountValidUntil || t.discountValidUntil >= today,
        reason: `Scholarship test: ${t.name}, rank ${c.rank} (${c.percentOff}% off)`,
      };
    });
  }

  async awardFor(studentId: number, candidateId: number) {
    return (await this.awardsFor(studentId)).find((a) => a.candidateId === candidateId) ?? null;
  }

  // ---------------- Public page: codes and sessions ----------------

  async publicInfo(slug: string): Promise<PublicScholarship> {
    const row = await this.rowBySlug(slug);
    const [t] = await this.hydrate([row]);
    const institute = await this.s.settings.get('institute');
    const branding = await this.s.settings.get('branding');
    const centreRows = row.centreIds.length
      ? await this.db
          .select({ id: centres.id, name: centres.name, address: centres.address })
          .from(centres)
          .where(inArray(centres.id, row.centreIds))
      : [];
    return {
      slug: t!.slug,
      name: t!.name,
      description: t!.description,
      mode: t!.mode,
      status: t!.status,
      institute: {
        name: institute.name,
        phone: institute.phone || null,
        logoUrl: branding.logoUrl || null,
      },
      classLevels: t!.classLevels,
      courseNames: t!.courseNames,
      centres: centreRows,
      testDate: t!.testDate,
      startTime: t!.startTime,
      endTime: t!.endTime,
      durationMinutes: t!.durationMinutes,
      registrationCloses: t!.registrationCloses,
      registrationOpen: this.registrationOpen(row),
      feePaise: t!.feePaise,
      feeTotal: t!.feeTotal,
      gstRatePercent: t!.gstRatePercent,
      instructions: t!.instructions,
      questionCount: t!.questionCount,
      maxMarks: t!.maxMarks,
      slabs: t!.slabs.map((s) => ({ label: s.label, percentOff: s.percentOff })),
      discountValidUntil: t!.discountValidUntil,
    };
  }

  private registrationOpen(t: TestRow) {
    return t.status === 'open' && this.today() <= t.registrationCloses;
  }

  /** Same limits as sign-in codes, but a separate table, so the two never clash. */
  async requestOtp(slug: string, phone: string, ip: string | null) {
    await this.rowBySlug(slug);
    const policy = this.s.config.otp;
    const now = this.s.now();
    const recent = await this.db
      .select({ createdAt: scholarshipOtps.createdAt })
      .from(scholarshipOtps)
      .where(
        and(
          eq(scholarshipOtps.phone, phone),
          gte(scholarshipOtps.createdAt, new Date(now.getTime() - policy.sendWindowMs)),
        ),
      )
      .orderBy(asc(scholarshipOtps.createdAt));
    const last = recent.at(-1)?.createdAt;
    if (last && now.getTime() - last.getTime() < policy.resendCooldownMs) {
      const wait = Math.ceil((policy.resendCooldownMs - (now.getTime() - last.getTime())) / 1000);
      throw new AppError(
        429,
        'rate_limited',
        `Please wait ${wait} seconds before asking for a new code.`,
        undefined,
        wait,
      );
    }
    if (recent.length >= policy.maxSendsPerWindow)
      throw new AppError(429, 'rate_limited', 'Too many codes for this number. Try again later.');
    if (ip) {
      const [byIp] = await this.db
        .select({ n: sql<number>`count(*)` })
        .from(scholarshipOtps)
        .where(
          and(
            eq(scholarshipOtps.requestIp, ip),
            gte(scholarshipOtps.createdAt, new Date(now.getTime() - 3_600_000)),
          ),
        );
      if (Number(byIp?.n ?? 0) >= 20)
        throw new AppError(429, 'rate_limited', 'Too many codes from here. Try again later.');
    }
    const code = generateOtp();
    await this.db
      .update(scholarshipOtps)
      .set({ consumedAt: now })
      .where(and(eq(scholarshipOtps.phone, phone), isNull(scholarshipOtps.consumedAt)));
    await this.db.insert(scholarshipOtps).values({
      phone,
      codeHash: hashOtp(this.s.config.authSecret, `scholarship:${phone}`, code),
      expiresAt: new Date(now.getTime() + policy.ttlMs),
      requestIp: ip?.slice(0, 45) ?? null,
      createdAt: now,
    });
    try {
      await this.s.providers.sms.sendOtp(phone, code);
    } catch (error) {
      this.s.log.error({ err: error, phone: maskPhone(phone) }, 'Sending scholarship OTP failed');
      throw new AppError(503, 'sms_unavailable', 'We could not send the code. Please try again.');
    }
    return {
      message: 'We have sent a code to this number.',
      retryAfterSeconds: Math.ceil(policy.resendCooldownMs / 1000),
    };
  }

  private async useOtp(phone: string, code: string) {
    const now = this.s.now();
    const invalid = () =>
      new AppError(401, 'invalid_credentials', 'The code is wrong or has expired.');
    const [otp] = await this.db
      .select()
      .from(scholarshipOtps)
      .where(
        and(
          eq(scholarshipOtps.phone, phone),
          isNull(scholarshipOtps.consumedAt),
          gt(scholarshipOtps.expiresAt, now),
        ),
      )
      .orderBy(desc(scholarshipOtps.createdAt))
      .limit(1);
    if (!otp) throw invalid();
    const [res] = (await this.db
      .update(scholarshipOtps)
      .set({ attempts: sql`${scholarshipOtps.attempts} + 1` })
      .where(
        and(
          eq(scholarshipOtps.id, otp.id),
          sql`${scholarshipOtps.attempts} < ${this.s.config.otp.maxAttempts}`,
        ),
      )) as unknown as [{ affectedRows: number }];
    if (!res.affectedRows)
      throw new AppError(429, 'too_many_attempts', 'Too many wrong tries. Ask for a new code.');
    if (!verifyOtpHash(this.s.config.authSecret, `scholarship:${phone}`, code, otp.codeHash))
      throw invalid();
    await this.db
      .update(scholarshipOtps)
      .set({ consumedAt: now })
      .where(eq(scholarshipOtps.id, otp.id));
  }

  private sign(payload: string) {
    return createHmac('sha256', this.s.config.authSecret)
      .update(`scholarship-session|${payload}`)
      .digest('base64url');
  }

  private issueToken(scholarshipId: number, phone: string) {
    const expiresAt = new Date(this.s.now().getTime() + SESSION_TTL_MS);
    const payload = Buffer.from(
      JSON.stringify({ s: scholarshipId, p: phone, e: expiresAt.getTime() }),
    ).toString('base64url');
    return { token: `${payload}.${this.sign(payload)}`, expiresAt };
  }

  /** Reads the token the public page sends; throws 401 when it is missing or old. */
  readToken(token: string | undefined): CandidateToken {
    const fail = () => new AppError(401, 'unauthorized', 'Please confirm your phone number again.');
    if (!token) throw fail();
    const [payload, sig] = token.split('.');
    if (!payload || !sig) throw fail();
    const want = Buffer.from(this.sign(payload));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) throw fail();
    let data: { s?: number; p?: string; e?: number };
    try {
      data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    } catch {
      throw fail();
    }
    if (!data.s || !data.p || !data.e || data.e < this.s.now().getTime()) throw fail();
    return { scholarshipId: data.s, phone: data.p };
  }

  async sessionFor(slug: string, token: string | undefined): Promise<CandidateToken> {
    const who = this.readToken(token);
    const t = await this.rowBySlug(slug);
    if (t.id !== who.scholarshipId)
      throw new AppError(401, 'unauthorized', 'Please confirm your phone number again.');
    return who;
  }

  async login(slug: string, phone: string, code: string): Promise<CandidateSession> {
    const t = await this.rowBySlug(slug);
    await this.useOtp(phone, code);
    const { token, expiresAt } = this.issueToken(t.id, phone);
    return {
      token,
      expiresAt: expiresAt.toISOString(),
      candidates: await this.mine({ scholarshipId: t.id, phone }),
    };
  }

  async mine(who: CandidateToken): Promise<PublicCandidate[]> {
    const t = await this.row(who.scholarshipId);
    if (t.mode === 'online') await this.closeExpired(t.id);
    const rows = await this.db
      .select()
      .from(scholarshipCandidates)
      .where(
        and(
          eq(scholarshipCandidates.scholarshipId, t.id),
          eq(scholarshipCandidates.phone, who.phone),
        ),
      )
      .orderBy(asc(scholarshipCandidates.id));
    const list = await this.toCandidates(rows, t);
    const { opens, closes } = this.window(t);
    const now = this.s.now();
    const [count] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(scholarshipCandidates)
      .where(
        and(eq(scholarshipCandidates.scholarshipId, t.id), isNotNull(scholarshipCandidates.rank)),
      );
    const max = Number(t.maxMarks);
    return list.map((c) => ({
      id: c.id,
      rollNo: c.rollNo,
      studentName: c.studentName,
      classLevel: c.classLevel,
      centreName: c.centreName,
      stage: c.stage,
      feeStatus: c.feeStatus,
      feePaid: c.feePaid,
      feeReceiptNo: c.feeReceiptNo,
      canStart:
        t.mode === 'online' &&
        t.status === 'open' &&
        c.feeStatus !== 'pending' &&
        !c.submittedAt &&
        now >= opens &&
        now < closes,
      startsAt: opens.toISOString(),
      closesAt: closes.toISOString(),
      result:
        t.status === 'results' && c.rank !== null && c.score !== null
          ? {
              score: c.score,
              maxMarks: max,
              scorePercent: c.scorePercent ?? 0,
              rank: c.rank,
              outOf: Number(count?.n ?? 0),
              percentile: c.percentile ?? 0,
              percentOff: c.percentOff,
              slabLabel: c.slabLabel,
            }
          : null,
    }));
  }

  async register(who: CandidateToken, body: RegisterBody) {
    const t = await this.row(who.scholarshipId);
    if (!this.registrationOpen(t)) conflict('Registration for this test has closed.');
    if (t.classLevels.length && !t.classLevels.includes(body.classLevel))
      badRequest(`This test is for ${t.classLevels.join(', ')}.`);
    let centreId: number | null = null;
    if (t.mode === 'centre') {
      if (!body.centreId || !t.centreIds.includes(body.centreId))
        badRequest('Pick the centre where your child will take the test.');
      centreId = body.centreId;
    }
    const key = nameKey(body.studentName);
    const [dupe] = await this.db
      .select({ id: scholarshipCandidates.id })
      .from(scholarshipCandidates)
      .where(
        and(
          eq(scholarshipCandidates.scholarshipId, t.id),
          eq(scholarshipCandidates.phone, who.phone),
          eq(scholarshipCandidates.nameKey, key),
        ),
      );
    if (dupe) return { candidateId: dupe.id, already: true };
    const [mine] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(scholarshipCandidates)
      .where(
        and(
          eq(scholarshipCandidates.scholarshipId, t.id),
          eq(scholarshipCandidates.phone, who.phone),
        ),
      );
    if (Number(mine?.n ?? 0) >= MAX_PER_PHONE)
      badRequest(`One number can register up to ${MAX_PER_PHONE} children. Please call us.`);

    const enquiryId = await this.enquiryFor(t, who.phone, body);
    const seq = await nextSequence(this.db, `scholarship:${t.id}`);
    const rollNo = `S${t.id}-${String(seq).padStart(4, '0')}`;
    let candidateId: number;
    try {
      const [r] = await this.db
        .insert(scholarshipCandidates)
        .values({
          scholarshipId: t.id,
          rollNo,
          enquiryId,
          studentName: body.studentName,
          nameKey: key,
          parentName: body.parentName,
          phone: who.phone,
          email: body.email ?? null,
          classLevel: body.classLevel,
          school: body.school,
          centreId,
          feeStatus: t.feePaise > 0 ? 'pending' : 'not_needed',
          answers: {},
          createdAt: this.s.now(),
        })
        .$returningId();
      candidateId = r!.id;
    } catch (error) {
      if (isDuplicateKey(error)) return { candidateId: 0, already: true };
      throw error;
    }
    const institute = await this.s.settings.get('institute');
    const when = `${formatDay(t.testDate)} at ${t.startTime}`;
    await this.s.notifier.notify({
      template: 'scholarship.registered',
      params: {
        student: body.studentName,
        test: t.name,
        rollNo,
        when,
        institute: institute.name,
      },
      userIds: [],
      phones: [who.phone],
      source: `scholarship:${t.id}`,
    });
    return { candidateId, already: false };
  }

  /** An open enquiry for the same child and number, or a new one from this test. */
  private async enquiryFor(t: TestRow, phone: string, body: RegisterBody) {
    const open = await this.db
      .select({ id: enquiries.id, studentName: enquiries.studentName })
      .from(enquiries)
      .where(and(eq(enquiries.phone, phone), inArray(enquiries.status, [...OPEN_ENQUIRY])));
    const line = `Registered for the scholarship test "${t.name}" on ${formatDay(this.today())}.`;
    const match = open.find((e) => nameKey(e.studentName) === nameKey(body.studentName));
    if (match) {
      await this.db
        .update(enquiries)
        .set({ notes: sql`trim(concat(coalesce(${enquiries.notes}, ''), '\n', ${line}))` })
        .where(eq(enquiries.id, match.id));
      return match.id;
    }
    const [r] = await this.db
      .insert(enquiries)
      .values({
        studentName: body.studentName,
        parentName: body.parentName,
        phone,
        email: body.email ?? null,
        classLevel: body.classLevel,
        school: body.school,
        courseId: t.courseIds.length === 1 ? t.courseIds[0]! : null,
        centreId: t.mode === 'centre' ? (body.centreId ?? null) : null,
        source: 'scholarship_test',
        notes: line,
        // The counsellor calls once results are out; the publish step sets the date.
        nextFollowUpOn: t.testDate,
      })
      .$returningId();
    return r!.id;
  }

  private async ownCandidate(who: CandidateToken, candidateId: number) {
    const c = await this.candidateRow(candidateId);
    if (c.scholarshipId !== who.scholarshipId || c.phone !== who.phone) forbidden();
    return c;
  }

  // ---------------- Public page: the test fee ----------------

  async payOrder(who: CandidateToken, candidateId: number): Promise<ScholarshipPaymentOrder> {
    const c = await this.ownCandidate(who, candidateId);
    if (c.feeStatus !== 'pending') conflict('The test fee is already paid.');
    const gateway = this.fees.gateway;
    if (!gateway.enabled) conflict('Online payment is not set up yet. Please pay at the centre.');
    const t = await this.row(c.scholarshipId);
    const amount = await this.feeTotal(t);
    const order = await gateway.createOrder(amount, c.rollNo, {
      kind: 'scholarship',
      candidate: String(c.id),
    });
    await this.db
      .update(scholarshipCandidates)
      .set({ gatewayOrderId: order.orderId })
      .where(eq(scholarshipCandidates.id, c.id));
    const institute = await this.s.settings.get('institute');
    return {
      orderId: order.orderId,
      keyId: gateway.keyId,
      amount,
      currency: 'INR',
      name: institute.name,
      description: `${t.name}: test fee for ${c.studentName}`,
      prefill: { name: c.parentName ?? '', contact: c.phone },
      testMode: gateway.testMode,
    };
  }

  async payVerify(
    who: CandidateToken,
    candidateId: number,
    body: { orderId: string; paymentId: string; signature: string },
  ) {
    const c = await this.ownCandidate(who, candidateId);
    if (c.gatewayOrderId !== body.orderId) badRequest('That payment is for another order.');
    if (!this.fees.gateway.verifyPayment(body.orderId, body.paymentId, body.signature))
      badRequest('The payment could not be checked. If money was taken, it will show shortly.');
    await this.completeOnline(body.orderId, body.paymentId);
    return this.mine(who);
  }

  /** Test mode only: pretends the gateway took the money. */
  async payTest(who: CandidateToken, candidateId: number) {
    const gateway = this.fees.gateway;
    if (!gateway.testMode || this.s.config.isProduction) forbidden();
    const c = await this.ownCandidate(who, candidateId);
    if (!c.gatewayOrderId) badRequest('Start the payment first.');
    const paymentId = `pay_test_${randomBytes(7).toString('hex')}`;
    return this.payVerify(who, candidateId, {
      orderId: c.gatewayOrderId,
      paymentId,
      signature: gateway.signForTest(c.gatewayOrderId, paymentId),
    });
  }

  /** Marks the fee paid for an order; false if the order is not a scholarship fee. */
  async completeOnline(orderId: string, paymentId: string): Promise<boolean> {
    const [c] = await this.db
      .select()
      .from(scholarshipCandidates)
      .where(eq(scholarshipCandidates.gatewayOrderId, orderId));
    if (!c) return false;
    if (c.feeStatus !== 'pending') return true;
    const t = await this.row(c.scholarshipId);
    const total = await this.feeTotal(t);
    await this.db
      .update(scholarshipCandidates)
      .set({
        feeStatus: 'paid',
        feePaid: total,
        feeMode: 'online',
        feeReference: paymentId,
        gatewayPaymentId: paymentId,
        feeReceiptNo: await this.receiptNo(),
        paidAt: this.s.now(),
      })
      .where(
        and(eq(scholarshipCandidates.id, c.id), eq(scholarshipCandidates.feeStatus, 'pending')),
      );
    await this.s.audit.log({
      actorId: null,
      ip: null,
      action: 'scholarship.fee',
      entity: 'scholarship',
      entityId: t.id,
      summary: `${formatRupees(total)} test fee paid online for ${c.studentName} (${c.rollNo})`,
      data: { candidateId: c.id, paymentId },
    });
    return true;
  }

  // ---------------- Public page: the online test ----------------

  async start(who: CandidateToken, candidateId: number): Promise<CandidateAttempt> {
    const c = await this.ownCandidate(who, candidateId);
    const t = await this.row(c.scholarshipId);
    if (t.mode !== 'online') conflict('This test is taken at the centre.');
    if (c.startedAt) return this.attempt(who, candidateId);
    if (t.status !== 'open') conflict('This test is not open.');
    if (c.feeStatus === 'pending') conflict('Please pay the test fee first.');
    const { opens, closes } = this.window(t);
    const now = this.s.now();
    if (now < opens) conflict(`The test opens on ${formatDay(t.testDate)} at ${t.startTime}.`);
    if (now >= closes) conflict('The test window has closed.');
    await this.db
      .update(scholarshipCandidates)
      .set({
        startedAt: now,
        endsAt: new Date(now.getTime() + t.durationMinutes * 60_000),
        answers: {},
      })
      .where(and(eq(scholarshipCandidates.id, c.id), isNull(scholarshipCandidates.startedAt)));
    return this.attempt(who, candidateId);
  }

  async attempt(who: CandidateToken, candidateId: number): Promise<CandidateAttempt> {
    let c = await this.ownCandidate(who, candidateId);
    if (!c.startedAt || !c.endsAt) conflict('The test has not been started.');
    if (!c.submittedAt && this.s.now() >= c.endsAt) {
      await this.submitRow(c.id);
      c = await this.candidateRow(c.id);
    }
    const t = await this.row(c.scholarshipId);
    const paper = await this.paper(t.id);
    return {
      candidateId: c.id,
      name: t.name,
      startedAt: c.startedAt!.toISOString(),
      endsAt: c.endsAt!.toISOString(),
      submittedAt: c.submittedAt?.toISOString() ?? null,
      instructions: t.instructions,
      questions: paper.map(({ q, marks, negative }, i) => ({
        questionId: q.id,
        order: i + 1,
        subjectName: q.subjectName,
        type: q.type,
        text: q.text,
        options: q.options,
        marks,
        negative,
      })),
      answers: Object.fromEntries(Object.entries(c.answers ?? {}).map(([k, v]) => [Number(k), v])),
    };
  }

  async saveAnswers(
    who: CandidateToken,
    candidateId: number,
    body: { answers: Array<{ questionId: number; answer: Answer }> },
  ) {
    const c = await this.ownCandidate(who, candidateId);
    if (!c.startedAt || !c.endsAt) conflict('The test has not been started.');
    if (c.submittedAt) conflict('This test has been submitted.');
    if (this.s.now().getTime() > c.endsAt.getTime() + 15_000) {
      await this.submitRow(c.id);
      conflict('Time is up. Your answers were submitted.');
    }
    const allowed = new Set((await this.paper(c.scholarshipId)).map((p) => p.q.id));
    if (body.answers.some((a) => !allowed.has(a.questionId)))
      badRequest('That question is not in this test.');
    const answers = { ...(c.answers ?? {}) };
    for (const a of body.answers) {
      if (a.answer === null) delete answers[a.questionId];
      else answers[a.questionId] = a.answer;
    }
    await this.db
      .update(scholarshipCandidates)
      .set({ answers })
      .where(eq(scholarshipCandidates.id, c.id));
    return { saved: body.answers.length };
  }

  async submit(who: CandidateToken, candidateId: number) {
    const c = await this.ownCandidate(who, candidateId);
    if (!c.startedAt) conflict('The test has not been started.');
    if (!c.submittedAt) await this.submitRow(c.id);
    return this.attempt(who, candidateId);
  }

  private async submitRow(candidateId: number) {
    const c = await this.candidateRow(candidateId);
    if (c.submittedAt || !c.endsAt) return;
    const paper = await this.paper(c.scholarshipId);
    let score = 0;
    for (const { q, marks, negative } of paper) {
      score += scoreAnswer(q, c.answers?.[q.id], marks, negative).score;
    }
    const now = this.s.now();
    await this.db
      .update(scholarshipCandidates)
      .set({ submittedAt: now < c.endsAt ? now : c.endsAt, score: round2(score) })
      .where(and(eq(scholarshipCandidates.id, c.id), isNull(scholarshipCandidates.submittedAt)));
  }

  /** Submits attempts whose time ran out, for one test or all. */
  async closeExpired(scholarshipId?: number) {
    const where = [
      isNull(scholarshipCandidates.submittedAt),
      isNotNull(scholarshipCandidates.startedAt),
      lte(scholarshipCandidates.endsAt, this.s.now()),
    ];
    if (scholarshipId) where.push(eq(scholarshipCandidates.scholarshipId, scholarshipId));
    const open = await this.db
      .select({ id: scholarshipCandidates.id })
      .from(scholarshipCandidates)
      .where(and(...where))
      .limit(500);
    for (const o of open) await this.submitRow(o.id);
    return open.length;
  }
}
