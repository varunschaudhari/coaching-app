import {
  addDays,
  addGst,
  amountInWords,
  formatDay,
  formatRupees,
  istDate,
  splitGstInclusive,
  spreadDiscount,
  type CollectionReport,
  type DueRow,
  type FeeInstalment,
  type FeePlan,
  type MyFees,
  type OnlineOrder,
  type Payment,
  type PaymentMode,
  type Receipt,
  type Refund,
  type StudentFee,
  type assignFeeBodySchema,
  type duesQuerySchema,
  type feePlanBodySchema,
} from '@coaching/types';
import { and, asc, desc, eq, gte, inArray, lte, ne, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import type { Services } from '../../core/services';
import { nextSequence } from '../../core/sequence';
import {
  courses,
  enrollments,
  batches,
  feeInstalments,
  feePlans,
  guardians,
  paymentAllocations,
  payments,
  receipts,
  refunds,
  studentFees,
  studentGuardians,
  students,
  users,
} from '../../db/schema';
import { badRequest, conflict, forbidden, notFound } from '../../http';
import type { AdmissionsService } from '../admissions/service';
import { studentInCentres } from '../centres/service';
import { PaymentGateway } from './gateway';

type Tx = Parameters<Parameters<Services['db']['transaction']>[0]>[0];
type AssignInput = z.infer<typeof assignFeeBodySchema>;
type PlanInput = z.infer<typeof feePlanBodySchema>;
type DuesQuery = z.infer<typeof duesQuerySchema>;

/** Financial year label for receipt numbers: April to March, e.g. "2026-27". */
export function financialYear(date: string): string {
  const y = Number(date.slice(0, 4));
  const start = Number(date.slice(5, 7)) >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

export class FeesService {
  readonly gateway: PaymentGateway;
  /** Set by the scholarship module: the award a fee discount may come from. */
  scholarshipAward?: (
    studentId: number,
    candidateId: number,
  ) => Promise<{ percentOff: number; valid: boolean; courseIds: number[] } | null>;
  /**
   * Other modules that take online payments (the scholarship test fee). The webhook offers
   * them orders that are not fee payments; each returns false for an order it does not know.
   */
  readonly otherOrders: Array<{
    complete: (orderId: string, paymentId: string) => Promise<boolean>;
  }> = [];

  constructor(
    private readonly s: Services,
    private readonly admissions: AdmissionsService,
    gateway?: PaymentGateway,
  ) {
    this.gateway = gateway ?? new PaymentGateway(s.config);
  }

  private get db() {
    return this.s.db;
  }

  today() {
    return istDate(this.s.now());
  }

  // ---------------- Plans ----------------

  async listPlans(): Promise<FeePlan[]> {
    const rows = await this.db
      .select({ p: feePlans, courseName: courses.name })
      .from(feePlans)
      .leftJoin(courses, eq(courses.id, feePlans.courseId))
      .orderBy(desc(feePlans.isActive), asc(feePlans.name));
    const counts = await this.db
      .select({ planId: studentFees.planId, n: sql<number>`count(*)` })
      .from(studentFees)
      .where(eq(studentFees.status, 'active'))
      .groupBy(studentFees.planId);
    const byPlan = new Map(counts.map((c) => [c.planId, Number(c.n)]));
    return rows.map(({ p, courseName }) => ({
      id: p.id,
      name: p.name,
      courseId: p.courseId,
      courseName,
      description: p.description,
      isActive: p.isActive,
      instalments: p.instalments,
      total: p.instalments.reduce((sum, i) => sum + i.amount, 0),
      studentCount: byPlan.get(p.id) ?? 0,
    }));
  }

  async getPlan(id: number): Promise<FeePlan> {
    const plan = (await this.listPlans()).find((p) => p.id === id);
    if (!plan) notFound('Fee plan');
    return plan;
  }

  async savePlan(input: PlanInput, id?: number): Promise<FeePlan> {
    if (id) {
      await this.getPlan(id);
      await this.db.update(feePlans).set(input).where(eq(feePlans.id, id));
      return this.getPlan(id);
    }
    const [row] = await this.db.insert(feePlans).values(input).$returningId();
    return this.getPlan(row!.id);
  }

  // ---------------- A student's fees ----------------

  async assign(
    studentId: number,
    input: AssignInput,
    actor: { id: number; canApproveDiscounts: boolean },
  ): Promise<StudentFee> {
    const [student] = await this.db.select().from(students).where(eq(students.id, studentId));
    if (!student) notFound('Student');
    if (student.status !== 'active') conflict('Fees can only be added for an active student.');
    let title = input.title;
    let items = input.instalments;
    let courseId: number | null = null;
    if (input.planId) {
      const plan = await this.getPlan(input.planId);
      if (!plan.isActive) badRequest('That fee plan is switched off.');
      courseId = plan.courseId;
      title = title ?? plan.name;
      items = items?.length ? items : plan.instalments;
    }
    if (!items?.length || !title) badRequest('Give the fee a name and at least one instalment.');
    const gross = items.reduce((sum, i) => sum + i.amount, 0);
    if (input.discount > gross) badRequest('The discount is more than the fee.');
    const cfg = await this.s.settings.get('fees');
    const pct = gross ? (input.discount / gross) * 100 : 0;
    // A scholarship the owner set up in advance counts as already approved.
    let allowed = cfg.discountApprovalPercent;
    if (input.scholarshipCandidateId) {
      const award = await this.scholarshipAward?.(studentId, input.scholarshipCandidateId);
      if (!award) badRequest('That scholarship is not for this student.');
      if (!award.valid) badRequest('That scholarship can no longer be claimed.');
      if (award.courseIds.length && (!courseId || !award.courseIds.includes(courseId)))
        badRequest('That scholarship is for other courses.');
      allowed += award.percentOff;
    }
    if (pct > allowed + 1e-9 && !actor.canApproveDiscounts) {
      forbidden(
        `Discounts above ${cfg.discountApprovalPercent}% need the owner. Ask them to add this fee.`,
      );
    }
    const net = spreadDiscount(
      items.map((i) => i.amount),
      input.discount,
    );
    const rate = cfg.gstRatePercent;
    const id = await this.db.transaction(async (tx) => {
      const [fee] = await tx
        .insert(studentFees)
        .values({
          studentId,
          planId: input.planId,
          title,
          gross,
          discount: input.discount,
          discountReason: input.discountReason,
          gstRate: rate,
          interState: input.interState,
          createdBy: actor.id,
        })
        .$returningId();
      await tx.insert(feeInstalments).values(
        items.map((item, i) => {
          const g = addGst(net[i]!, rate, input.interState);
          return {
            studentFeeId: fee!.id,
            seq: i + 1,
            label: item.label,
            dueOn: item.dueOn,
            taxable: g.taxable,
            gst: g.totalTax,
            total: g.total,
          };
        }),
      );
      return fee!.id;
    });
    return this.getStudentFee(id);
  }

  async cancelFee(id: number) {
    const fee = await this.getStudentFee(id);
    if (fee.paid > 0) conflict('Payments were made against this fee. Void or refund them first.');
    await this.db.update(studentFees).set({ status: 'cancelled' }).where(eq(studentFees.id, id));
    return this.getStudentFee(id);
  }

  async waiveInstalment(instalmentId: number) {
    const [inst] = await this.db
      .select()
      .from(feeInstalments)
      .where(eq(feeInstalments.id, instalmentId));
    if (!inst) notFound('Instalment');
    if (inst.paid > 0) conflict('Part of this instalment is paid; it cannot be waived.');
    await this.db
      .update(feeInstalments)
      .set({ waived: true })
      .where(eq(feeInstalments.id, instalmentId));
    return this.getStudentFee(inst.studentFeeId);
  }

  async feesFor(studentIds: number[], includeCancelled = false): Promise<StudentFee[]> {
    if (!studentIds.length) return [];
    const where = [inArray(studentFees.studentId, studentIds)];
    if (!includeCancelled) where.push(eq(studentFees.status, 'active'));
    const fees = await this.db
      .select()
      .from(studentFees)
      .where(and(...where))
      .orderBy(desc(studentFees.createdAt), desc(studentFees.id));
    if (!fees.length) return [];
    const inst = await this.db
      .select()
      .from(feeInstalments)
      .where(
        inArray(
          feeInstalments.studentFeeId,
          fees.map((f) => f.id),
        ),
      )
      .orderBy(asc(feeInstalments.seq));
    const today = this.today();
    return fees.map((f) => {
      const instalments: FeeInstalment[] = inst
        .filter((i) => i.studentFeeId === f.id)
        .map((i) => {
          const balance = i.waived ? 0 : Math.max(0, i.total - i.paid);
          return {
            id: i.id,
            seq: i.seq,
            label: i.label,
            dueOn: i.dueOn,
            taxable: i.taxable,
            gst: i.gst,
            total: i.total,
            paid: i.paid,
            balance,
            status: i.waived
              ? 'waived'
              : i.paid >= i.total
                ? 'paid'
                : i.paid > 0
                  ? 'partial'
                  : 'due',
            overdue: balance > 0 && i.dueOn < today,
          };
        });
      const total = instalments.reduce(
        (sum, i) => sum + (i.status === 'waived' ? i.paid : i.total),
        0,
      );
      const paid = instalments.reduce((sum, i) => sum + i.paid, 0);
      return {
        id: f.id,
        studentId: f.studentId,
        planId: f.planId,
        title: f.title,
        gross: f.gross,
        discount: f.discount,
        discountReason: f.discountReason,
        gstRatePercent: Number(f.gstRate),
        interState: f.interState,
        status: f.status,
        total,
        paid,
        balance: instalments.reduce((sum, i) => sum + i.balance, 0),
        createdAt: f.createdAt.toISOString(),
        instalments,
      };
    });
  }

  async getStudentFee(id: number): Promise<StudentFee> {
    const [row] = await this.db.select().from(studentFees).where(eq(studentFees.id, id));
    if (!row) notFound('Fee');
    return (await this.feesFor([row.studentId], true)).find((f) => f.id === id)!;
  }

  /** What is due now: everything overdue or due today, else the next instalment. */
  dueNow(fee: StudentFee): number {
    const today = this.today();
    const now = fee.instalments.filter((i) => i.balance > 0 && i.dueOn <= today);
    if (now.length) return now.reduce((sum, i) => sum + i.balance, 0);
    return fee.instalments.find((i) => i.balance > 0)?.balance ?? 0;
  }

  // ---------------- Payments ----------------

  /**
   * Records a successful payment, allocates it to instalments in due-date order and issues a
   * receipt, all in one transaction. The instalment rows are locked, so two desks collecting
   * at once cannot both take the same balance.
   */
  private async settle(
    tx: Tx,
    input: {
      studentFeeId: number;
      amount: number;
      mode: PaymentMode;
      reference: string | null;
      receivedOn: string;
      notes?: string | null;
      receivedBy: number | null;
      existingPaymentId?: number;
      gatewayPaymentId?: string;
    },
  ): Promise<{ paymentId: number; receiptId: number }> {
    const [fee] = await tx
      .select()
      .from(studentFees)
      .where(eq(studentFees.id, input.studentFeeId))
      .for('update');
    if (!fee) notFound('Fee');
    if (fee.status !== 'active') conflict('This fee was cancelled.');
    const inst = await tx
      .select()
      .from(feeInstalments)
      .where(eq(feeInstalments.studentFeeId, fee.id))
      .orderBy(asc(feeInstalments.dueOn), asc(feeInstalments.seq))
      .for('update');
    const open = inst.filter((i) => !i.waived && i.paid < i.total);
    const balance = open.reduce((sum, i) => sum + (i.total - i.paid), 0);
    if (input.amount > balance) {
      badRequest(`Only ${formatRupees(balance)} is left to pay on this fee.`);
    }

    let paymentId = input.existingPaymentId;
    if (paymentId) {
      await tx
        .update(payments)
        .set({
          status: 'success',
          receivedOn: input.receivedOn,
          reference: input.reference,
          gatewayPaymentId: input.gatewayPaymentId,
        })
        .where(eq(payments.id, paymentId));
    } else {
      const [p] = await tx
        .insert(payments)
        .values({
          studentId: fee.studentId,
          studentFeeId: fee.id,
          amount: input.amount,
          mode: input.mode,
          reference: input.reference,
          notes: input.notes ?? null,
          receivedOn: input.receivedOn,
          status: 'success',
          receivedBy: input.receivedBy,
        })
        .$returningId();
      paymentId = p!.id;
    }

    let left = input.amount;
    const lines: Array<{ label: string; amount: number }> = [];
    for (const i of open) {
      if (!left) break;
      const take = Math.min(left, i.total - i.paid);
      left -= take;
      await tx
        .update(feeInstalments)
        .set({ paid: i.paid + take })
        .where(eq(feeInstalments.id, i.id));
      await tx.insert(paymentAllocations).values({ paymentId, instalmentId: i.id, amount: take });
      lines.push({ label: `${fee.title}: ${i.label}`, amount: take });
    }

    const receiptId = await this.issueReceipt(tx, {
      paymentId,
      fee,
      amount: input.amount,
      mode: input.mode,
      reference: input.reference,
      issuedOn: input.receivedOn,
      lines,
    });
    return { paymentId, receiptId };
  }

  private async issueReceipt(
    tx: Tx,
    p: {
      paymentId: number;
      fee: typeof studentFees.$inferSelect;
      amount: number;
      mode: PaymentMode;
      reference: string | null;
      issuedOn: string;
      lines: Array<{ label: string; amount: number }>;
    },
  ): Promise<number> {
    const [institute, cfg] = await Promise.all([
      this.s.settings.get('institute'),
      this.s.settings.get('fees'),
    ]);
    const rate = Number(p.fee.gstRate);
    const split = splitGstInclusive(p.amount, rate, p.fee.interState);
    const fy = financialYear(p.issuedOn);
    const seq = await nextSequence(tx as never, `receipt:${fy}`);
    const receiptNo = `${cfg.receiptPrefix}/${fy}/${String(seq).padStart(5, '0')}`;
    const [student] = await tx.select().from(students).where(eq(students.id, p.fee.studentId));
    const [guardian] = await tx
      .select({ name: users.name })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .innerJoin(users, eq(users.id, guardians.userId))
      .where(
        and(eq(studentGuardians.studentId, p.fee.studentId), eq(studentGuardians.isPrimary, true)),
      );
    const snapshot: Omit<Receipt, 'id' | 'cancelled'> = {
      receiptNo,
      issuedOn: p.issuedOn,
      paymentId: p.paymentId,
      mode: p.mode,
      reference: p.reference,
      student: {
        id: student!.id,
        name: student!.name,
        admissionNo: student!.admissionNo,
        guardianName: guardian?.name ?? null,
      },
      feeTitle: p.fee.title,
      lines: p.lines,
      taxable: split.taxable,
      cgst: split.cgst,
      sgst: split.sgst,
      igst: split.igst,
      total: split.total,
      gstRatePercent: rate,
      amountInWords: amountInWords(split.total),
      institute: {
        name: institute.name,
        legalName: institute.legalName,
        address: [institute.address, institute.city, institute.pincode].filter(Boolean).join(', '),
        phone: institute.phone,
        email: institute.email,
        gstin: institute.gstin,
        pan: institute.pan,
        stateCode: institute.stateCode,
        state: institute.state,
      },
      sacCode: cfg.sacCode,
      footer: cfg.receiptFooter,
    };
    const [r] = await tx
      .insert(receipts)
      .values({
        receiptNo,
        paymentId: p.paymentId,
        issuedOn: p.issuedOn,
        taxable: split.taxable,
        cgst: split.cgst,
        sgst: split.sgst,
        igst: split.igst,
        total: split.total,
        snapshot,
      })
      .$returningId();
    return r!.id;
  }

  async collect(
    input: {
      studentFeeId: number;
      amount: number;
      mode: PaymentMode;
      reference: string | null;
      receivedOn: string;
      notes: string | null;
    },
    receivedBy: number,
  ) {
    if (input.receivedOn > this.today()) badRequest('The payment date cannot be in the future.');
    if ((input.mode === 'cheque' || input.mode === 'bank_transfer') && !input.reference) {
      badRequest('Enter the cheque or transaction number.');
    }
    return this.db.transaction((tx) => this.settle(tx, { ...input, receivedBy }));
  }

  async voidPayment(id: number, reason: string) {
    return this.db.transaction(async (tx) => {
      const [p] = await tx.select().from(payments).where(eq(payments.id, id)).for('update');
      if (!p) notFound('Payment');
      if (p.status !== 'success') conflict('Only a successful payment can be voided.');
      if (p.mode === 'online') conflict('Online payments are refunded, not voided.');
      const [r] = await tx
        .select({ n: sql<number>`count(*)` })
        .from(refunds)
        .where(and(eq(refunds.paymentId, id), ne(refunds.status, 'rejected')));
      if (Number(r?.n)) conflict('This payment has a refund. It cannot be voided.');
      const allocs = await tx
        .select()
        .from(paymentAllocations)
        .where(eq(paymentAllocations.paymentId, id));
      for (const a of allocs) {
        await tx
          .update(feeInstalments)
          .set({ paid: sql`${feeInstalments.paid} - ${a.amount}` })
          .where(eq(feeInstalments.id, a.instalmentId));
      }
      await tx.delete(paymentAllocations).where(eq(paymentAllocations.paymentId, id));
      await tx
        .update(payments)
        .set({ status: 'void', voidReason: reason })
        .where(eq(payments.id, id));
      await tx
        .update(receipts)
        .set({ cancelledAt: this.s.now() })
        .where(eq(receipts.paymentId, id));
      return p;
    });
  }

  private paymentSelect() {
    return this.db
      .select({
        p: payments,
        studentName: students.name,
        admissionNo: students.admissionNo,
        feeTitle: studentFees.title,
        receivedByName: users.name,
        receiptId: receipts.id,
        receiptNo: receipts.receiptNo,
        refunded: sql<number>`coalesce((select sum(amount) from refunds where refunds.payment_id = ${payments.id} and refunds.status = 'approved'), 0)`,
      })
      .from(payments)
      .innerJoin(students, eq(students.id, payments.studentId))
      .innerJoin(studentFees, eq(studentFees.id, payments.studentFeeId))
      .leftJoin(users, eq(users.id, payments.receivedBy))
      .leftJoin(receipts, eq(receipts.paymentId, payments.id))
      .$dynamic();
  }

  private toPayment(r: Awaited<ReturnType<FeesService['paymentSelect']>>[number]): Payment {
    return {
      id: r.p.id,
      studentId: r.p.studentId,
      studentName: r.studentName,
      admissionNo: r.admissionNo,
      studentFeeId: r.p.studentFeeId,
      feeTitle: r.feeTitle,
      amount: r.p.amount,
      mode: r.p.mode,
      reference: r.p.reference,
      receivedOn: r.p.receivedOn,
      status: r.p.status,
      receivedByName: r.receivedByName,
      receiptId: r.receiptId,
      receiptNo: r.receiptNo,
      refunded: Number(r.refunded),
      createdAt: r.p.createdAt.toISOString(),
    };
  }

  async listPayments(filter: {
    from?: string;
    to?: string;
    studentIds?: number[];
    mode?: PaymentMode;
    includePending?: boolean;
  }): Promise<Payment[]> {
    const where: SQL[] = [];
    if (filter.from) where.push(gte(payments.receivedOn, filter.from));
    if (filter.to) where.push(lte(payments.receivedOn, filter.to));
    if (filter.studentIds) {
      if (!filter.studentIds.length) return [];
      where.push(inArray(payments.studentId, filter.studentIds));
    }
    if (filter.mode) where.push(eq(payments.mode, filter.mode));
    if (!filter.includePending) where.push(inArray(payments.status, ['success', 'void']));
    const rows = await this.paymentSelect()
      .where(and(...where))
      .orderBy(desc(payments.receivedOn), desc(payments.id))
      .limit(500);
    return rows.map((r) => this.toPayment(r));
  }

  async getPayment(id: number): Promise<Payment> {
    const [row] = await this.paymentSelect().where(eq(payments.id, id));
    if (!row) notFound('Payment');
    return this.toPayment(row);
  }

  async getReceipt(id: number): Promise<Receipt> {
    const [r] = await this.db.select().from(receipts).where(eq(receipts.id, id));
    if (!r) notFound('Receipt');
    return { id: r.id, cancelled: !!r.cancelledAt, ...r.snapshot };
  }

  async receiptStudentId(id: number): Promise<number> {
    const r = await this.getReceipt(id);
    return r.student.id;
  }

  // ---------------- Refunds ----------------

  private refundSelect() {
    const requester = sql<
      string | null
    >`(select name from users u where u.id = ${refunds.requestedBy})`;
    const decider = sql<
      string | null
    >`(select name from users u where u.id = ${refunds.decidedBy})`;
    return this.db
      .select({
        r: refunds,
        receiptNo: receipts.receiptNo,
        studentId: payments.studentId,
        studentName: students.name,
        requestedByName: requester,
        decidedByName: decider,
      })
      .from(refunds)
      .innerJoin(payments, eq(payments.id, refunds.paymentId))
      .innerJoin(students, eq(students.id, payments.studentId))
      .leftJoin(receipts, eq(receipts.paymentId, payments.id))
      .$dynamic();
  }

  async listRefunds(status?: string): Promise<Refund[]> {
    const rows = await this.refundSelect()
      .where(status ? eq(refunds.status, status as 'requested') : undefined)
      .orderBy(desc(refunds.createdAt), desc(refunds.id));
    return rows.map(({ r, ...x }) => ({
      id: r.id,
      paymentId: r.paymentId,
      receiptNo: x.receiptNo,
      studentId: x.studentId,
      studentName: x.studentName,
      amount: r.amount,
      reason: r.reason,
      status: r.status,
      creditNoteNo: r.creditNoteNo,
      requestedByName: x.requestedByName,
      decidedByName: x.decidedByName,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      mode: r.mode,
      reference: r.reference,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async getRefund(id: number): Promise<Refund> {
    const r = (await this.listRefunds()).find((x) => x.id === id);
    if (!r) notFound('Refund');
    return r;
  }

  async requestRefund(paymentId: number, amount: number, reason: string, by: number) {
    const p = await this.getPayment(paymentId);
    if (p.status !== 'success') conflict('Only a successful payment can be refunded.');
    const [pending] = await this.db
      .select({ n: sql<number>`coalesce(sum(amount), 0)` })
      .from(refunds)
      .where(and(eq(refunds.paymentId, paymentId), ne(refunds.status, 'rejected')));
    const available = p.amount - Number(pending?.n ?? 0);
    if (amount > available)
      badRequest(`At most ${formatRupees(available)} can be refunded on this payment.`);
    const [row] = await this.db
      .insert(refunds)
      .values({ paymentId, amount, reason, requestedBy: by })
      .$returningId();
    return this.getRefund(row!.id);
  }

  async decideRefund(
    id: number,
    d: { approve: boolean; mode?: PaymentMode; reference: string | null; note: string | null },
    by: number,
  ) {
    const r = await this.getRefund(id);
    if (r.status !== 'requested') conflict('This refund was already decided.');
    if (d.approve && !d.mode) badRequest('Say how the money was returned.');
    let creditNoteNo: string | null = null;
    if (d.approve) {
      const fy = financialYear(this.today());
      const cfg = await this.s.settings.get('fees');
      const seq = await nextSequence(this.db, `credit-note:${fy}`);
      creditNoteNo = `${cfg.receiptPrefix}-CN/${fy}/${String(seq).padStart(4, '0')}`;
    }
    await this.db
      .update(refunds)
      .set({
        status: d.approve ? 'approved' : 'rejected',
        creditNoteNo,
        decidedBy: by,
        decidedAt: this.s.now(),
        mode: d.approve ? d.mode : null,
        reference: d.reference,
        note: d.note,
      })
      .where(eq(refunds.id, id));
    return this.getRefund(id);
  }

  // ---------------- Dues and reports ----------------

  async dues(q: DuesQuery, scope: number[] | null = null): Promise<DueRow[]> {
    const today = this.today();
    const where: SQL[] = [
      eq(studentFees.status, 'active'),
      eq(students.status, 'active'),
      eq(feeInstalments.waived, false),
      sql`${feeInstalments.paid} < ${feeInstalments.total}`,
    ];
    if (q.when === 'overdue') where.push(sql`${feeInstalments.dueOn} < ${today}`);
    if (q.when === 'upcoming')
      where.push(
        gte(feeInstalments.dueOn, today),
        lte(feeInstalments.dueOn, addDays(today, q.days)),
      );
    if (q.when === 'all') where.push(lte(feeInstalments.dueOn, addDays(today, q.days)));
    if (q.batchId)
      where.push(
        sql`${students.id} in (select student_id from enrollments where batch_id = ${q.batchId} and status = 'active')`,
      );
    if (scope) where.push(studentInCentres(students.id, scope));
    if (q.q) {
      const needle = `%${q.q.replace(/[%_]/g, '')}%`;
      where.push(sql`(${students.name} like ${needle} or ${students.admissionNo} like ${needle})`);
    }
    const rows = await this.db
      .select({
        i: feeInstalments,
        studentId: students.id,
        studentName: students.name,
        admissionNo: students.admissionNo,
      })
      .from(feeInstalments)
      .innerJoin(studentFees, eq(studentFees.id, feeInstalments.studentFeeId))
      .innerJoin(students, eq(students.id, studentFees.studentId))
      .where(and(...where))
      .orderBy(asc(feeInstalments.dueOn), asc(students.name))
      .limit(1000);
    const ids = [...new Set(rows.map((r) => r.studentId))];
    const contacts = await this.primaryContacts(ids);
    const batchNames = await this.batchNames(ids);
    return rows.map((r) => {
      const c = contacts.get(r.studentId);
      const overdueDays = Math.round(
        (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.i.dueOn}T00:00:00Z`)) / 86_400_000,
      );
      return {
        instalmentId: r.i.id,
        studentFeeId: r.i.studentFeeId,
        studentId: r.studentId,
        studentName: r.studentName,
        admissionNo: r.admissionNo,
        guardianName: c?.name ?? null,
        guardianPhone: c?.phone ?? null,
        batches: batchNames.get(r.studentId) ?? [],
        label: r.i.label,
        dueOn: r.i.dueOn,
        balance: r.i.total - r.i.paid,
        daysOverdue: Math.max(0, overdueDays),
      };
    });
  }

  private async primaryContacts(studentIds: number[]) {
    if (!studentIds.length) return new Map<number, { name: string; phone: string }>();
    const rows = await this.db
      .select({ studentId: studentGuardians.studentId, name: users.name, phone: users.phone })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .innerJoin(users, eq(users.id, guardians.userId))
      .where(
        and(inArray(studentGuardians.studentId, studentIds), eq(studentGuardians.isPrimary, true)),
      );
    return new Map(rows.map((r) => [r.studentId, { name: r.name, phone: r.phone }]));
  }

  private async batchNames(studentIds: number[]) {
    const map = new Map<number, string[]>();
    if (!studentIds.length) return map;
    const rows = await this.db
      .select({ studentId: enrollments.studentId, name: batches.name })
      .from(enrollments)
      .innerJoin(batches, eq(batches.id, enrollments.batchId))
      .where(and(inArray(enrollments.studentId, studentIds), eq(enrollments.status, 'active')));
    for (const r of rows) map.set(r.studentId, [...(map.get(r.studentId) ?? []), r.name]);
    return map;
  }

  async collectionReport(from: string, to: string): Promise<CollectionReport> {
    const ok = and(
      eq(payments.status, 'success'),
      gte(payments.receivedOn, from),
      lte(payments.receivedOn, to),
    );
    const byMode = await this.db
      .select({
        mode: payments.mode,
        amount: sql<number>`sum(${payments.amount})`,
        count: sql<number>`count(*)`,
      })
      .from(payments)
      .where(ok)
      .groupBy(payments.mode);
    const byDay = await this.db
      .select({ date: payments.receivedOn, amount: sql<number>`sum(${payments.amount})` })
      .from(payments)
      .where(ok)
      .groupBy(payments.receivedOn)
      .orderBy(asc(payments.receivedOn));
    const [tax] = await this.db
      .select({
        taxable: sql<number>`coalesce(sum(${receipts.taxable}), 0)`,
        gst: sql<number>`coalesce(sum(${receipts.cgst} + ${receipts.sgst} + ${receipts.igst}), 0)`,
      })
      .from(receipts)
      .where(
        and(
          gte(receipts.issuedOn, from),
          lte(receipts.issuedOn, to),
          sql`${receipts.cancelledAt} is null`,
        ),
      );
    const [refunded] = await this.db
      .select({ n: sql<number>`coalesce(sum(${refunds.amount}), 0)` })
      .from(refunds)
      .where(
        and(
          eq(refunds.status, 'approved'),
          sql`date(convert_tz(${refunds.decidedAt}, '+00:00', '+05:30')) between ${from} and ${to}`,
        ),
      );
    const [pendingRefunds] = await this.db
      .select({ n: sql<number>`count(*)` })
      .from(refunds)
      .where(eq(refunds.status, 'requested'));
    const today = this.today();
    const [due] = await this.db
      .select({
        outstanding: sql<number>`coalesce(sum(${feeInstalments.total} - ${feeInstalments.paid}), 0)`,
        overdue: sql<number>`coalesce(sum(case when ${feeInstalments.dueOn} < ${today} then ${feeInstalments.total} - ${feeInstalments.paid} else 0 end), 0)`,
      })
      .from(feeInstalments)
      .innerJoin(studentFees, eq(studentFees.id, feeInstalments.studentFeeId))
      .innerJoin(students, eq(students.id, studentFees.studentId))
      .where(
        and(
          eq(studentFees.status, 'active'),
          eq(students.status, 'active'),
          eq(feeInstalments.waived, false),
        ),
      );
    const collected = byMode.reduce((sum, m) => sum + Number(m.amount), 0);
    const ref = Number(refunded?.n ?? 0);
    return {
      from,
      to,
      collected,
      refunded: ref,
      net: collected - ref,
      taxable: Number(tax?.taxable ?? 0),
      gst: Number(tax?.gst ?? 0),
      byMode: byMode
        .map((m) => ({ mode: m.mode, amount: Number(m.amount), count: Number(m.count) }))
        .sort((a, b) => b.amount - a.amount),
      byDay: byDay.map((d) => ({ date: d.date, amount: Number(d.amount) })),
      outstanding: Number(due?.outstanding ?? 0),
      overdue: Number(due?.overdue ?? 0),
      pendingRefunds: Number(pendingRefunds?.n ?? 0),
    };
  }

  // ---------------- Reminders ----------------

  /** Sends fee reminders for the given instalments. Returns how many families were messaged. */
  async remind(instalmentIds: number[], kind: 'auto' | 'manual' = 'manual'): Promise<number> {
    if (!instalmentIds.length) return 0;
    const today = this.today();
    const rows = await this.db
      .select({
        i: feeInstalments,
        studentId: students.id,
        studentName: students.name,
        whatsapp: students.consentWhatsapp,
      })
      .from(feeInstalments)
      .innerJoin(studentFees, eq(studentFees.id, feeInstalments.studentFeeId))
      .innerJoin(students, eq(students.id, studentFees.studentId))
      .where(
        and(
          inArray(feeInstalments.id, instalmentIds),
          eq(studentFees.status, 'active'),
          eq(students.status, 'active'),
          eq(feeInstalments.waived, false),
          sql`${feeInstalments.paid} < ${feeInstalments.total}`,
        ),
      );
    const institute = await this.s.settings.get('institute');
    let sent = 0;
    for (const r of rows) {
      const userIds = await this.parentUserIds(r.studentId);
      if (!userIds.length) continue;
      const overdue = r.i.dueOn < today;
      await this.s.notifier.notify({
        template: overdue ? 'fee.overdue' : 'fee.reminder',
        params: {
          student: r.studentName,
          amount: formatRupees(r.i.total - r.i.paid),
          dueDate: formatDay(r.i.dueOn),
          institute: institute.name,
        },
        userIds,
        channels: r.whatsapp ? ['push', 'whatsapp'] : ['push', 'sms'],
        source: `fee:${r.i.id}:${kind}`,
      });
      sent++;
    }
    return sent;
  }

  /** "Fee received" message to the family, on WhatsApp if they agreed to it, else SMS. */
  async notifyPaid(paymentId: number) {
    const p = await this.getPayment(paymentId);
    const userIds = await this.parentUserIds(p.studentId);
    if (!userIds.length) return;
    const [student] = await this.db
      .select({ whatsapp: students.consentWhatsapp })
      .from(students)
      .where(eq(students.id, p.studentId));
    const institute = await this.s.settings.get('institute');
    await this.s.notifier.notify({
      template: 'fee.paid',
      params: {
        student: p.studentName,
        amount: formatRupees(p.amount),
        receiptNo: p.receiptNo ?? '',
        institute: institute.name,
      },
      userIds,
      channels: student?.whatsapp ? ['push', 'whatsapp'] : ['push', 'sms'],
      source: `payment:${p.id}`,
    });
  }

  async parentUserIds(studentId: number): Promise<number[]> {
    const rows = await this.db
      .select({ userId: guardians.userId })
      .from(studentGuardians)
      .innerJoin(guardians, eq(guardians.id, studentGuardians.guardianId))
      .where(eq(studentGuardians.studentId, studentId));
    return rows.map((r) => r.userId);
  }

  /** The daily run: reminders before the due date and after it, on the configured days. */
  async dailyReminders(today: string): Promise<number> {
    const cfg = await this.s.settings.get('fees');
    const dates = [
      ...cfg.reminderDaysBefore.map((d) => addDays(today, d)),
      ...cfg.overdueReminderDays.map((d) => addDays(today, -d)),
    ];
    if (!dates.length) return 0;
    const rows = await this.db
      .select({ id: feeInstalments.id })
      .from(feeInstalments)
      .where(
        and(
          inArray(feeInstalments.dueOn, dates),
          eq(feeInstalments.waived, false),
          sql`${feeInstalments.paid} < ${feeInstalments.total}`,
        ),
      );
    return this.remind(
      rows.map((r) => r.id),
      'auto',
    );
  }

  // ---------------- Online payments ----------------

  async createOnlineOrder(
    studentFeeId: number,
    amount: number | undefined,
    payer: { id: number; name: string; phone: string },
  ): Promise<OnlineOrder> {
    if (!this.gateway.enabled)
      conflict('Online payment is not set up yet. Please pay at the front desk.');
    const fee = await this.getStudentFee(studentFeeId);
    if (fee.status !== 'active') conflict('This fee was cancelled.');
    const due = amount ?? this.dueNow(fee);
    if (due <= 0) badRequest('Nothing is due on this fee.');
    if (due > fee.balance) badRequest(`Only ${formatRupees(fee.balance)} is left to pay.`);
    const [student] = await this.db.select().from(students).where(eq(students.id, fee.studentId));
    const [p] = await this.db
      .insert(payments)
      .values({
        studentId: fee.studentId,
        studentFeeId,
        amount: due,
        mode: 'online',
        receivedOn: this.today(),
        status: 'pending',
        receivedBy: payer.id,
      })
      .$returningId();
    const order = await this.gateway.createOrder(due, `pay-${p!.id}`, {
      paymentId: String(p!.id),
      admissionNo: student!.admissionNo,
    });
    await this.db
      .update(payments)
      .set({ gatewayOrderId: order.orderId })
      .where(eq(payments.id, p!.id));
    const institute = await this.s.settings.get('institute');
    return {
      paymentId: p!.id,
      orderId: order.orderId,
      keyId: this.gateway.keyId,
      amount: due,
      currency: 'INR',
      name: institute.name,
      description: `${fee.title} for ${student!.name}`,
      prefill: { name: payer.name, contact: payer.phone },
      testMode: this.gateway.testMode,
      checkoutUrl: null,
    };
  }

  /** What the hosted checkout page shows for an order. */
  async checkoutInfo(orderId: string) {
    const [p] = await this.db
      .select({
        id: payments.id,
        amount: payments.amount,
        status: payments.status,
        studentFeeId: payments.studentFeeId,
        receivedBy: payments.receivedBy,
        studentName: students.name,
      })
      .from(payments)
      .innerJoin(students, eq(students.id, payments.studentId))
      .where(eq(payments.gatewayOrderId, orderId));
    if (!p) notFound('Payment');
    const fee = await this.getStudentFee(p.studentFeeId);
    const institute = await this.s.settings.get('institute');
    const [payer] = p.receivedBy
      ? await this.db
          .select({ name: users.name, phone: users.phone })
          .from(users)
          .where(eq(users.id, p.receivedBy))
      : [];
    return {
      paymentId: p.id,
      orderId,
      amount: p.amount,
      status: p.status,
      payerId: p.receivedBy,
      title: `${fee.title} for ${p.studentName}`,
      institute: institute.name,
      keyId: this.gateway.keyId,
      testMode: this.gateway.testMode,
      prefill: { name: payer?.name ?? '', contact: payer?.phone ?? '' },
    };
  }

  /**
   * Marks an online payment paid. Called by the app after checkout (with a signature) and by
   * the Razorpay webhook; whichever comes first wins, the other is a no-op.
   */
  async completeOnline(
    orderId: string,
    gatewayPaymentId: string,
  ): Promise<{ paymentId: number; receiptId: number | null; already: boolean }> {
    return this.db.transaction(async (tx) => {
      const [p] = await tx
        .select()
        .from(payments)
        .where(eq(payments.gatewayOrderId, orderId))
        .for('update');
      if (!p) notFound('Payment');
      if (p.status === 'success') {
        const [r] = await tx
          .select({ id: receipts.id })
          .from(receipts)
          .where(eq(receipts.paymentId, p.id));
        return { paymentId: p.id, receiptId: r?.id ?? null, already: true };
      }
      if (p.status !== 'pending') conflict('This payment is closed.');
      const out = await this.settle(tx, {
        studentFeeId: p.studentFeeId,
        amount: p.amount,
        mode: 'online',
        reference: gatewayPaymentId,
        receivedOn: this.today(),
        receivedBy: p.receivedBy,
        existingPaymentId: p.id,
        gatewayPaymentId,
      });
      return { ...out, already: false };
    });
  }

  async failOnline(orderId: string) {
    await this.db
      .update(payments)
      .set({ status: 'failed' })
      .where(and(eq(payments.gatewayOrderId, orderId), eq(payments.status, 'pending')));
  }

  /** Online orders nobody finished are closed after a day. */
  async expireStaleOrders() {
    const cutoff = new Date(this.s.now().getTime() - 24 * 3_600_000);
    await this.db
      .update(payments)
      .set({ status: 'failed' })
      .where(and(eq(payments.status, 'pending'), sql`${payments.createdAt} < ${cutoff}`));
  }

  // ---------------- For families ----------------

  async myFees(userId: number, role: string): Promise<MyFees> {
    const ids = await this.admissions.myStudentIds(userId, role);
    const rows = ids.length
      ? await this.db
          .select({ id: students.id, name: students.name, admissionNo: students.admissionNo })
          .from(students)
          .where(inArray(students.id, ids))
          .orderBy(asc(students.name))
      : [];
    const fees = await this.feesFor(ids);
    const rcpts = ids.length
      ? await this.db
          .select({
            id: receipts.id,
            receiptNo: receipts.receiptNo,
            issuedOn: receipts.issuedOn,
            total: receipts.total,
            studentId: payments.studentId,
          })
          .from(receipts)
          .innerJoin(payments, eq(payments.id, receipts.paymentId))
          .where(and(inArray(payments.studentId, ids), sql`${receipts.cancelledAt} is null`))
          .orderBy(desc(receipts.issuedOn), desc(receipts.id))
      : [];
    return {
      students: rows.map((s) => {
        const mine = fees.filter((f) => f.studentId === s.id);
        return {
          ...s,
          fees: mine,
          receipts: rcpts.filter((r) => r.studentId === s.id).map(({ studentId: _s, ...r }) => r),
          dueNow: mine.reduce((sum, f) => sum + this.dueNow(f), 0),
        };
      }),
      onlineEnabled: this.gateway.enabled,
    };
  }

  async canSeeStudent(userId: number, role: string, studentId: number) {
    return (await this.admissions.myStudentIds(userId, role)).includes(studentId);
  }
}
