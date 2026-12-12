import {
  addGst,
  PAYMENT_MODE_LABELS,
  PAYMENT_MODES,
  rupeesToPaise,
  scholarshipDiscount,
  spreadDiscount,
  type AssignFeeBody,
  type CollectBody,
  type FeeInstalment,
  type FeePlan,
  type FeePlanBody,
  type InstalmentStatus,
  type Payment,
  type PaymentMode,
  type PaymentStatus,
  type Refund,
  type RefundStatus,
  type ScholarshipAward,
  type StudentFee,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  CircleDollarSign,
  Plus,
  Printer,
  ReceiptIndianRupee,
  RotateCcw,
  Trash2,
  Trophy,
  Wallet,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatRupees, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  cn,
  EmptyState,
  FormGrid,
  IconButton,
  Input,
  Modal,
  ProgressBar,
  Select,
  Skeleton,
  Textarea,
  Toggle,
  type Tone,
} from './ui';

/** Query keys shared by the fees screens, so a payment refreshes everything that shows it. */
export const feesKey = ['fees'] as const;

export const INSTALMENT_TONE: Record<InstalmentStatus, Tone> = {
  due: 'neutral',
  partial: 'warning',
  paid: 'success',
  waived: 'info',
};
export const INSTALMENT_LABEL: Record<InstalmentStatus, string> = {
  due: 'Due',
  partial: 'Part paid',
  paid: 'Paid',
  waived: 'Waived',
};
export const PAYMENT_TONE: Record<PaymentStatus, Tone> = {
  pending: 'warning',
  success: 'success',
  failed: 'danger',
  void: 'neutral',
};
export const REFUND_TONE: Record<RefundStatus, Tone> = {
  requested: 'warning',
  approved: 'success',
  rejected: 'neutral',
};

export const OFFLINE_MODES = PAYMENT_MODES.filter((m) => m !== 'online').map((m) => ({
  value: m,
  label: PAYMENT_MODE_LABELS[m],
}));

/** Rupees typed by a person ("12,500.50") to paise; null when empty or not a number. */
export function parseRupees(text: string): number | null {
  const n = Number(text.replace(/[,\s₹]/g, ''));
  return text.trim() && Number.isFinite(n) && n >= 0 ? rupeesToPaise(n) : null;
}

const rupeeText = (paise: number) => (paise / 100).toFixed(paise % 100 ? 2 : 0);

export function InstalmentBadge({ inst }: { inst: FeeInstalment }) {
  if (inst.overdue)
    return (
      <Badge tone="danger" dot>
        Overdue
      </Badge>
    );
  return (
    <Badge tone={INSTALMENT_TONE[inst.status]} dot>
      {INSTALMENT_LABEL[inst.status]}
    </Badge>
  );
}

// ---------------- Plan editor ----------------

interface PlanRow {
  label: string;
  dueOn: string;
  amount: string;
}

export function PlanModal({ plan, onClose }: { plan?: FeePlan; onClose: () => void }) {
  const lookups = useLookups();
  const [name, setName] = useState(plan?.name ?? '');
  const [courseId, setCourseId] = useState(plan?.courseId ? String(plan.courseId) : '');
  const [description, setDescription] = useState(plan?.description ?? '');
  const [isActive, setIsActive] = useState(plan?.isActive ?? true);
  const [rows, setRows] = useState<PlanRow[]>(
    plan?.instalments.map((i) => ({ ...i, amount: rupeeText(i.amount) })) ?? [
      { label: 'Admission', dueOn: todayIst(), amount: '' },
    ],
  );
  const save = useSave({
    fn: (body: FeePlanBody) =>
      plan
        ? api.put<FeePlan>(`/fee-plans/${plan.id}`, body)
        : api.post<FeePlan>('/fee-plans', body),
    success: plan ? 'Fee plan saved' : 'Fee plan created',
    invalidate: [feesKey],
    onDone: onClose,
  });
  const total = rows.reduce((sum, r) => sum + (parseRupees(r.amount) ?? 0), 0);
  const update = (i: number, patch: Partial<PlanRow>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={plan ? 'Edit fee plan' : 'New fee plan'}
      description="Amounts exclude GST. GST is added when the plan is given to a student."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="plan-form" loading={save.isPending}>
            Save plan
          </Button>
        </>
      }
    >
      <form
        id="plan-form"
        className="space-y-5"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate({
            name,
            courseId: courseId ? Number(courseId) : null,
            description: description || null,
            isActive,
            instalments: rows.map((r) => ({
              label: r.label,
              dueOn: r.dueOn,
              amount: parseRupees(r.amount) ?? 0,
            })),
          });
        }}
      >
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <FormGrid>
          <Input
            label="Plan name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Select
            label="Course"
            value={courseId}
            onChange={(e) => setCourseId(e.target.value)}
            placeholder="Any course"
            options={toOptions(lookups.data?.courses)}
          />
        </FormGrid>
        <Textarea
          label="Notes"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          hint="Shown to staff, for example what the fee covers."
        />
        <div>
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-medium text-slate-700">Instalments</p>
            <p className="tabular text-sm text-slate-500">
              Total <span className="font-semibold text-slate-900">{formatRupees(total)}</span> +
              GST
            </p>
          </div>
          <div className="space-y-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[1fr_9rem_8rem_auto] items-end gap-2">
                <Input
                  aria-label="Instalment name"
                  placeholder="Instalment name"
                  required
                  value={r.label}
                  onChange={(e) => update(i, { label: e.target.value })}
                />
                <Input
                  aria-label="Due on"
                  type="date"
                  required
                  value={r.dueOn}
                  onChange={(e) => update(i, { dueOn: e.target.value })}
                />
                <Input
                  aria-label="Amount"
                  prefix="₹"
                  inputMode="decimal"
                  required
                  value={r.amount}
                  onChange={(e) => update(i, { amount: e.target.value })}
                />
                <IconButton
                  icon={Trash2}
                  label="Remove instalment"
                  disabled={rows.length === 1}
                  onClick={() => setRows(rows.filter((_, j) => j !== i))}
                />
              </div>
            ))}
          </div>
          <Button
            className="mt-3"
            size="sm"
            variant="ghost"
            icon={Plus}
            type="button"
            onClick={() =>
              setRows([
                ...rows,
                {
                  label: `Instalment ${rows.length + 1}`,
                  dueOn: rows.at(-1)?.dueOn ?? todayIst(),
                  amount: '',
                },
              ])
            }
          >
            Add instalment
          </Button>
        </div>
        <Toggle checked={isActive} onChange={setIsActive} label="Available for new admissions" />
      </form>
    </Modal>
  );
}

// ---------------- Giving a student a fee ----------------

export function AssignFeeModal({ studentId, onClose }: { studentId: number; onClose: () => void }) {
  const canManage = useCan('fees.manage');
  const plans = useQuery({
    queryKey: [...feesKey, 'plans'],
    queryFn: () => api.get<FeePlan[]>('/fee-plans'),
  });
  const settings = useQuery({
    queryKey: [...feesKey, 'settings'],
    queryFn: () =>
      api.get<{ gstRatePercent: number; discountApprovalPercent: number }>('/fees/settings'),
  });
  const [planId, setPlanId] = useState('');
  const [discount, setDiscount] = useState('');
  const [discountReason, setDiscountReason] = useState('');
  const [interState, setInterState] = useState(false);
  const [awardId, setAwardId] = useState<number | null>(null);
  // Scholarship test awards this student won; the discount comes from the result.
  const awards = useQuery({
    queryKey: [...feesKey, 'scholarships', studentId],
    queryFn: () => api.get<{ items: ScholarshipAward[] }>(`/students/${studentId}/scholarships`),
  });
  const save = useSave({
    fn: (body: AssignFeeBody) => api.post<StudentFee>(`/students/${studentId}/fees`, body),
    success: 'Fee added',
    invalidate: [feesKey],
    onDone: onClose,
  });

  const active = (plans.data ?? []).filter((p) => p.isActive);
  const plan = active.find((p) => p.id === Number(planId));
  const rate = settings.data?.gstRatePercent ?? 18;
  const off = parseRupees(discount) ?? 0;
  const amounts = plan?.instalments.map((i) => i.amount) ?? [];
  const net = plan && off <= plan.total ? spreadDiscount(amounts, off) : amounts;
  const withGst = net.map((n) => addGst(n, rate, interState));
  const pct = plan?.total ? (off / plan.total) * 100 : 0;
  const award = awards.data?.items.find((a) => a.candidateId === awardId) ?? null;
  const limit = (settings.data?.discountApprovalPercent ?? 10) + (award?.percentOff ?? 0);
  const needsOwner = !canManage && pct > limit + 1e-9;
  const usable = (awards.data?.items ?? []).filter(
    (a) =>
      a.valid && (!plan?.courseId || !a.courseIds.length || a.courseIds.includes(plan.courseId)),
  );
  const applyAward = (a: ScholarshipAward) => {
    setAwardId(a.candidateId);
    setDiscountReason(a.reason);
    if (plan) setDiscount(rupeeText(scholarshipDiscount(plan.total, a.percentOff)));
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Add a fee"
      description="Pick the fee plan. GST is added to each instalment."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="assign-form"
            loading={save.isPending}
            disabled={!plan || needsOwner}
          >
            Add fee
          </Button>
        </>
      }
    >
      <form
        id="assign-form"
        className="space-y-5"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate({
            planId: Number(planId),
            discount: off,
            discountReason: discountReason || null,
            interState,
            scholarshipCandidateId: award ? award.candidateId : null,
          });
        }}
      >
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        {plans.data && active.length === 0 ? (
          <Alert tone="warning" title="No fee plans yet">
            Set up a fee plan under Fees first.
          </Alert>
        ) : null}
        <Select
          label="Fee plan"
          required
          value={planId}
          onChange={(e) => {
            setPlanId(e.target.value);
            const next = active.find((p) => p.id === Number(e.target.value));
            if (award && next)
              setDiscount(rupeeText(scholarshipDiscount(next.total, award.percentOff)));
          }}
          placeholder="Choose a plan"
          options={active.map((p) => ({
            value: p.id,
            label: `${p.name} · ${formatRupees(p.total)}`,
          }))}
        />
        {usable.length ? (
          <div className="space-y-2">
            {usable.map((a) => (
              <div
                key={a.candidateId}
                className="flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-3 ring-1 ring-amber-200"
              >
                <Trophy className="size-5 shrink-0 text-amber-600" />
                <div className="min-w-0 flex-1 text-sm">
                  <p className="font-medium text-slate-900">
                    {a.percentOff}% scholarship from {a.scholarshipName}
                  </p>
                  <p className="text-xs text-slate-600">
                    Rank {a.rank}, {a.slabLabel}
                    {a.validUntil ? `. Valid until ${formatDate(a.validUntil)}` : ''}
                  </p>
                </div>
                {awardId === a.candidateId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setAwardId(null);
                      setDiscount('');
                      setDiscountReason('');
                    }}
                  >
                    Remove
                  </Button>
                ) : (
                  <Button type="button" size="sm" variant="subtle" onClick={() => applyAward(a)}>
                    Apply
                  </Button>
                )}
              </div>
            ))}
          </div>
        ) : null}
        <FormGrid>
          <Input
            label="Discount"
            prefix="₹"
            inputMode="decimal"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
            hint={off ? `${pct.toFixed(1)}% of the fee` : 'Before GST'}
            error={needsOwner ? `Above ${limit}% needs the owner.` : null}
          />
          <Input
            label="Reason for discount"
            required={off > 0}
            value={discountReason}
            onChange={(e) => setDiscountReason(e.target.value)}
            placeholder="Sibling, merit, staff child…"
          />
        </FormGrid>
        <Toggle
          checked={interState}
          onChange={setInterState}
          label="Billed to another state (IGST)"
        />
        {plan ? (
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Instalment</th>
                  <th className="px-3 py-2 text-left font-medium">Due</th>
                  <th className="px-3 py-2 text-right font-medium">Fee</th>
                  <th className="px-3 py-2 text-right font-medium">GST {rate}%</th>
                  <th className="px-3 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="tabular divide-y divide-slate-100">
                {plan.instalments.map((i, n) => (
                  <tr key={n}>
                    <td className="px-3 py-2">{i.label}</td>
                    <td className="px-3 py-2 text-slate-500">{formatDate(i.dueOn)}</td>
                    <td className="px-3 py-2 text-right">{formatRupees(withGst[n]!.taxable)}</td>
                    <td className="px-3 py-2 text-right text-slate-500">
                      {formatRupees(withGst[n]!.totalTax)}
                    </td>
                    <td className="px-3 py-2 text-right font-medium">
                      {formatRupees(withGst[n]!.total)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="tabular bg-slate-50 font-semibold">
                <tr>
                  <td className="px-3 py-2" colSpan={4}>
                    Total payable
                  </td>
                  <td className="px-3 py-2 text-right">
                    {formatRupees(withGst.reduce((s, g) => s + g.total, 0))}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

// ---------------- Collecting a payment ----------------

/** How an amount will be applied to instalments, oldest first (as the server does it). */
function allocate(due: FeeInstalment[], amount: number) {
  return due.reduce<{ left: number; rows: Array<{ inst: FeeInstalment; take: number }> }>(
    (acc, inst) => {
      const take = Math.min(acc.left, inst.balance);
      return { left: acc.left - take, rows: [...acc.rows, { inst, take }] };
    },
    { left: amount, rows: [] },
  ).rows;
}

export function CollectModal({
  fee,
  studentName,
  onClose,
  onCollected,
}: {
  fee: StudentFee;
  studentName: string;
  onClose: () => void;
  onCollected?: (receiptId: number) => void;
}) {
  const due = fee.instalments.filter((i) => i.balance > 0);
  const overdue = due.filter((i) => i.overdue).reduce((s, i) => s + i.balance, 0);
  const suggested = overdue || due[0]?.balance || 0;
  const [amount, setAmount] = useState(rupeeText(suggested));
  const [mode, setMode] = useState<Exclude<PaymentMode, 'online'>>('cash');
  const [reference, setReference] = useState('');
  const [receivedOn, setReceivedOn] = useState(todayIst());
  const [notes, setNotes] = useState('');
  const [notify, setNotify] = useState(true);
  const save = useSave({
    fn: (body: CollectBody) => api.post<{ payment: Payment; receiptId: number }>('/payments', body),
    success: (r) => `Received ${formatRupees(r.payment.amount)}. Receipt ${r.payment.receiptNo}`,
    invalidate: [feesKey],
    onDone: (r) => {
      onClose();
      onCollected?.(r.receiptId);
    },
  });
  const paise = parseRupees(amount) ?? 0;
  const needsRef =
    mode === 'cheque' || mode === 'bank_transfer' || mode === 'upi' || mode === 'card';

  const plan = allocate(due, paise);

  return (
    <Modal
      open
      onClose={onClose}
      title="Collect payment"
      description={`${studentName} · ${fee.title}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="collect-form"
            icon={ReceiptIndianRupee}
            loading={save.isPending}
            disabled={!paise || paise > fee.balance}
          >
            Collect {paise ? formatRupees(paise) : ''}
          </Button>
        </>
      }
    >
      <form
        id="collect-form"
        className="space-y-5"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate({
            studentFeeId: fee.id,
            amount: paise,
            mode,
            reference: reference || null,
            receivedOn,
            notes: notes || null,
            notify,
          });
        }}
      >
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          {[
            overdue ? { label: 'Overdue', value: overdue } : null,
            due[0] ? { label: 'Next instalment', value: due[0].balance } : null,
            { label: 'Full balance', value: fee.balance },
          ]
            .filter((x): x is { label: string; value: number } => !!x)
            .map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => setAmount(rupeeText(chip.value))}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition',
                  paise === chip.value
                    ? 'border-brand-300 bg-brand-50 text-brand-700'
                    : 'border-slate-200 text-slate-600 hover:border-slate-300',
                )}
              >
                {chip.label} · {formatRupees(chip.value)}
              </button>
            ))}
        </div>
        <FormGrid>
          <Input
            label="Amount"
            prefix="₹"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            error={paise > fee.balance ? `Only ${formatRupees(fee.balance)} is left to pay.` : null}
            hint="Including GST"
          />
          <Input
            label="Received on"
            type="date"
            required
            max={todayIst()}
            value={receivedOn}
            onChange={(e) => setReceivedOn(e.target.value)}
          />
        </FormGrid>
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Paid by</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {OFFLINE_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => setMode(m.value as typeof mode)}
                className={cn(
                  'rounded-lg border px-2 py-2 text-sm font-medium transition',
                  mode === m.value
                    ? 'border-brand-500 bg-brand-50 text-brand-700 ring-4 ring-brand-500/10'
                    : 'border-slate-200 text-slate-600 hover:border-slate-300',
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>
        {needsRef ? (
          <Input
            label={mode === 'cheque' ? 'Cheque number' : 'Transaction ID'}
            required={mode === 'cheque' || mode === 'bank_transfer'}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        ) : null}
        <Input label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} />
        {paise > 0 ? (
          <ul className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm">
            {plan
              .filter((p) => p.take > 0)
              .map((p) => (
                <li key={p.inst.id} className="flex justify-between">
                  <span className="text-slate-600">
                    {p.inst.label}
                    {p.take < p.inst.balance ? ' (part)' : ''}
                  </span>
                  <span className="tabular font-medium">{formatRupees(p.take)}</span>
                </li>
              ))}
          </ul>
        ) : null}
        <Toggle checked={notify} onChange={setNotify} label="Send the receipt to parents" />
      </form>
    </Modal>
  );
}

// ---------------- Void and refund ----------------

export function VoidModal({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const save = useSave({
    fn: () => api.post(`/payments/${payment.id}/void`, { reason }),
    success: 'Payment voided and receipt cancelled',
    invalidate: [feesKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Void ${formatRupees(payment.amount)}?`}
      description={`Receipt ${payment.receiptNo} will be cancelled and the balance put back.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Keep
          </Button>
          <Button
            variant="danger"
            loading={save.isPending}
            disabled={!reason.trim()}
            onClick={() => save.mutate()}
          >
            Void payment
          </Button>
        </>
      }
    >
      {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
      <Textarea
        label="Reason"
        required
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </Modal>
  );
}

export function RefundRequestModal({
  payment,
  onClose,
}: {
  payment: Payment;
  onClose: () => void;
}) {
  const left = payment.amount - payment.refunded;
  const [amount, setAmount] = useState(rupeeText(left));
  const [reason, setReason] = useState('');
  const paise = parseRupees(amount) ?? 0;
  const save = useSave({
    fn: () => api.post<Refund>(`/payments/${payment.id}/refunds`, { amount: paise, reason }),
    success: 'Refund sent for approval',
    invalidate: [feesKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Request a refund"
      description={`From receipt ${payment.receiptNo}. The owner approves refunds.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            loading={save.isPending}
            disabled={!paise || paise > left || !reason.trim()}
            onClick={() => save.mutate()}
          >
            Send for approval
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <Input
          label="Amount"
          prefix="₹"
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          error={paise > left ? `At most ${formatRupees(left)}.` : null}
        />
        <Textarea
          label="Reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
    </Modal>
  );
}

export function RefundDecisionModal({ refund, onClose }: { refund: Refund; onClose: () => void }) {
  const [mode, setMode] = useState<Exclude<PaymentMode, 'online'>>('bank_transfer');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const save = useSave({
    fn: (approve: boolean) =>
      api.post<Refund>(`/refunds/${refund.id}/decision`, {
        approve,
        mode: approve ? mode : undefined,
        reference: reference || null,
        note: note || null,
      }),
    success: (r) =>
      r.status === 'approved' ? `Approved. Credit note ${r.creditNoteNo}` : 'Refund rejected',
    invalidate: [feesKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Refund ${formatRupees(refund.amount)} to ${refund.studentName}?`}
      description={refund.reason}
      footer={
        <>
          <Button
            variant="secondary"
            onClick={() => save.mutate(false)}
            loading={save.isPending && save.variables === false}
          >
            Reject
          </Button>
          <Button
            onClick={() => save.mutate(true)}
            loading={save.isPending && save.variables === true}
          >
            Approve refund
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <Select
          label="Paid back by"
          value={mode}
          onChange={(e) => setMode(e.target.value as typeof mode)}
          options={OFFLINE_MODES}
        />
        <Input label="Reference" value={reference} onChange={(e) => setReference(e.target.value)} />
        <Textarea label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

// ---------------- A student's fees, on the profile ----------------

export function StudentFeesCard({
  studentId,
  studentName,
  active,
}: {
  studentId: number;
  studentName: string;
  active: boolean;
}) {
  const canManage = useCan('fees.manage');
  const data = useQuery({
    queryKey: [...feesKey, 'student', studentId],
    queryFn: () =>
      api.get<{ fees: StudentFee[]; payments: Payment[] }>(`/students/${studentId}/fees`),
  });
  const [assigning, setAssigning] = useState(false);
  const [collecting, setCollecting] = useState<StudentFee | null>(null);
  const [voiding, setVoiding] = useState<Payment | null>(null);
  const [refunding, setRefunding] = useState<Payment | null>(null);
  const fees = (data.data?.fees ?? []).filter((f) => f.status === 'active');
  const total = fees.reduce((s, f) => s + f.total, 0);
  const paid = fees.reduce((s, f) => s + f.paid, 0);
  const overdue = fees
    .flatMap((f) => f.instalments)
    .filter((i) => i.overdue)
    .reduce((s, i) => s + i.balance, 0);

  return (
    <Card
      title="Fees"
      description={total ? `${formatRupees(paid)} of ${formatRupees(total)} paid` : undefined}
      actions={
        active ? (
          <Button size="sm" variant="secondary" icon={Plus} onClick={() => setAssigning(true)}>
            Add fee
          </Button>
        ) : undefined
      }
    >
      {data.isLoading ? (
        <Skeleton className="h-32" />
      ) : fees.length === 0 ? (
        <EmptyState
          icon={Wallet}
          title="No fees yet"
          description="Add the fee plan this student joined on."
        />
      ) : (
        <div className="space-y-6">
          {overdue ? (
            <Alert tone="danger" title={`${formatRupees(overdue)} is overdue`}>
              Collect it now or send a reminder from the dues list.
            </Alert>
          ) : null}
          {fees.map((f) => (
            <div key={f.id}>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-medium text-slate-900">{f.title}</p>
                  <p className="text-xs text-slate-500">
                    GST {f.gstRatePercent}%{f.interState ? ' (IGST)' : ''}
                    {f.discount
                      ? ` · Discount ${formatRupees(f.discount)} (${f.discountReason})`
                      : ''}
                  </p>
                </div>
                {f.balance > 0 ? (
                  <Button size="sm" icon={CircleDollarSign} onClick={() => setCollecting(f)}>
                    Collect
                  </Button>
                ) : (
                  <Badge tone="success" dot>
                    Fully paid
                  </Badge>
                )}
              </div>
              <ProgressBar
                value={(f.paid / f.total) * 100}
                tone={f.balance ? 'brand' : 'success'}
                className="mb-3"
              />
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                {f.instalments.map((i) => (
                  <li key={i.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-slate-800">{i.label}</p>
                      <p className="text-xs text-slate-500">Due {formatDate(i.dueOn)}</p>
                    </div>
                    <InstalmentBadge inst={i} />
                    <div className="tabular w-28 text-right">
                      <p className="font-medium">{formatRupees(i.total)}</p>
                      {i.balance && i.paid ? (
                        <p className="text-xs text-slate-500">{formatRupees(i.balance)} left</p>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}

      {data.data?.payments.length ? (
        <div className="mt-6">
          <p className="mb-2 text-sm font-medium text-slate-700">Payments</p>
          <ul className="divide-y divide-slate-100">
            {data.data.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-2.5 text-sm">
                <div className="min-w-0 flex-1">
                  <p
                    className={cn(
                      'font-medium',
                      p.status === 'void' && 'text-slate-400 line-through',
                    )}
                  >
                    {formatRupees(p.amount)} · {PAYMENT_MODE_LABELS[p.mode]}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatDate(p.receivedOn)} · {p.receiptNo}
                    {p.refunded ? ` · ${formatRupees(p.refunded)} refunded` : ''}
                  </p>
                </div>
                {p.status !== 'success' ? (
                  <Badge tone={PAYMENT_TONE[p.status]}>{p.status}</Badge>
                ) : null}
                {p.receiptId ? (
                  <ButtonLink
                    to={`/receipts/${p.receiptId}`}
                    size="sm"
                    variant="ghost"
                    icon={Printer}
                    target="_blank"
                  >
                    Receipt
                  </ButtonLink>
                ) : null}
                {p.status === 'success' && p.refunded < p.amount ? (
                  <IconButton
                    icon={RotateCcw}
                    label="Request a refund"
                    onClick={() => setRefunding(p)}
                  />
                ) : null}
                {canManage && p.status === 'success' && p.mode !== 'online' && !p.refunded ? (
                  <IconButton icon={Ban} label="Void payment" onClick={() => setVoiding(p)} />
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {assigning ? (
        <AssignFeeModal studentId={studentId} onClose={() => setAssigning(false)} />
      ) : null}
      {collecting ? (
        <CollectModal
          fee={collecting}
          studentName={studentName}
          onClose={() => setCollecting(null)}
          onCollected={(id) => window.open(`/receipts/${id}`, '_blank')}
        />
      ) : null}
      {voiding ? <VoidModal payment={voiding} onClose={() => setVoiding(null)} /> : null}
      {refunding ? (
        <RefundRequestModal payment={refunding} onClose={() => setRefunding(null)} />
      ) : null}
    </Card>
  );
}
