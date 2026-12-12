import {
  PAY_TYPE_LABELS,
  PAY_TYPES,
  PAYROLL_STATUS_LABELS,
  monthLabel,
  payUnit,
  type Adjustment,
  type Advance,
  type PayRule,
  type PayrollRun,
  type PayrollRunDetail,
  type PayrollStatus,
  type Payslip,
  type PayslipDetail,
  type PayType,
  type TeacherPay,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  BadgeCheck,
  Banknote,
  CalendarRange,
  CheckCircle2,
  FileText,
  HandCoins,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Trash2,
  Undo2,
  UserCog,
  Wallet,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { parseRupees } from '../components/fees';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  ConfirmDialog,
  DataTable,
  DescriptionList,
  Drawer,
  EmptyState,
  FormGrid,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
  type Column,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime, formatRupees, formatTime, todayIst } from '../lib/format';
import { useSave } from '../lib/hooks';

const key = ['payroll'] as const;
const STATUS_TONE: Record<PayrollStatus, Tone> = {
  draft: 'warning',
  approved: 'info',
  paid: 'success',
};
const PAID_MODES = [
  { value: 'bank_transfer', label: 'Bank transfer' },
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'cheque', label: 'Cheque' },
];

const rupeeText = (paise: number | null | undefined) =>
  paise ? (paise / 100).toFixed(paise % 100 ? 2 : 0) : '';

function StatusBadge({ status }: { status: PayrollStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {PAYROLL_STATUS_LABELS[status]}
    </Badge>
  );
}

/** "₹500 a lecture" style summary of a rule. */
function ruleSummary(
  rule: Pick<PayRule, 'type' | 'monthlyPaise' | 'offlineRatePaise' | 'onlineRatePaise'>,
) {
  const unit = payUnit(rule.type);
  const parts: string[] = [];
  if (rule.type === 'fixed' || rule.type === 'fixed_plus_lecture')
    parts.push(`${formatRupees(rule.monthlyPaise)} a month`);
  if (unit) {
    if (rule.offlineRatePaise)
      parts.push(`${formatRupees(rule.offlineRatePaise)} a ${unit} at the centre`);
    if (rule.onlineRatePaise) parts.push(`${formatRupees(rule.onlineRatePaise)} a ${unit} online`);
  }
  return parts.join(' + ');
}

/** The month before today, as YYYY-MM: the usual one to run. */
function lastMonth() {
  const [y, m] = todayIst().split('-').map(Number);
  const d = new Date(Date.UTC(y!, m! - 2, 1));
  return d.toISOString().slice(0, 7);
}

// ---------------- The payroll home ----------------

type TabKey = 'months' | 'teachers' | 'advances';

export function PayrollPage() {
  const [tab, setTab] = useState<TabKey>('months');
  const [starting, setStarting] = useState(false);
  const runs = useQuery({
    queryKey: [...key, 'runs'],
    queryFn: () => api.get<{ items: PayrollRun[] }>('/payroll/runs'),
  });
  const teachers = useQuery({
    queryKey: [...key, 'teachers'],
    queryFn: () => api.get<{ items: TeacherPay[] }>('/payroll/teachers'),
  });
  const latest = runs.data?.items[0];
  const people = teachers.data?.items ?? [];
  const withRule = people.filter((p) => p.rule).length;
  const owed = people.reduce((sum, p) => sum + p.advanceOutstanding, 0);

  return (
    <div>
      <PageHeader
        eyebrow="Finance"
        title="Teacher payroll"
        description="Pay worked out from the classes each teacher actually held, with TDS and advances. Only you and each teacher see their pay."
        actions={
          <Button icon={Plus} onClick={() => setStarting(true)}>
            Run payroll
          </Button>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label={latest ? `Net pay, ${monthLabel(latest.month)}` : 'Net pay, last month'}
          value={latest ? formatRupees(latest.net) : '—'}
          icon={Wallet}
          tone="brand"
          hint={latest ? PAYROLL_STATUS_LABELS[latest.status] : 'No month run yet'}
        />
        <StatCard
          label="TDS to deposit"
          value={latest ? formatRupees(latest.tds) : '—'}
          icon={Banknote}
          tone="violet"
          hint="By the 7th of the next month"
        />
        <StatCard
          label="Teachers with a pay rule"
          value={`${withRule} of ${people.length}`}
          icon={UserCog}
          tone={withRule < people.filter((p) => p.active).length ? 'warning' : 'success'}
        />
        <StatCard
          label="Advances to recover"
          value={formatRupees(owed)}
          icon={HandCoins}
          tone="info"
        />
      </div>

      <Tabs<TabKey>
        className="mb-4"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'months', label: 'Months', count: runs.data?.items.length },
          { value: 'teachers', label: 'Pay rules', count: people.length },
          { value: 'advances', label: 'Advances' },
        ]}
      />
      {tab === 'months' ? (
        <RunsTab
          runs={runs.data?.items}
          loading={runs.isPending}
          error={runs.error}
          onStart={() => setStarting(true)}
        />
      ) : tab === 'teachers' ? (
        <TeachersTab teachers={teachers.data?.items} loading={teachers.isPending} />
      ) : (
        <AdvancesTab teachers={people} />
      )}
      <StartRunModal
        open={starting}
        onClose={() => setStarting(false)}
        runs={runs.data?.items ?? []}
      />
    </div>
  );
}

function RunsTab({
  runs,
  loading,
  error,
  onStart,
}: {
  runs: PayrollRun[] | undefined;
  loading: boolean;
  error: unknown;
  onStart: () => void;
}) {
  const navigate = useNavigate();
  if (error) return <Alert tone="danger">{errorMessage(error)}</Alert>;
  const columns: Column<PayrollRun>[] = [
    {
      key: 'month',
      header: 'Month',
      cell: (r) => <span className="font-medium text-slate-900">{monthLabel(r.month)}</span>,
      sort: (r) => r.month,
    },
    { key: 'status', header: 'Status', cell: (r) => <StatusBadge status={r.status} /> },
    { key: 'teachers', header: 'Teachers', cell: (r) => r.teacherCount, align: 'right' },
    { key: 'gross', header: 'Gross', cell: (r) => formatRupees(r.gross), align: 'right' },
    { key: 'tds', header: 'TDS', cell: (r) => formatRupees(r.tds), align: 'right' },
    { key: 'adv', header: 'Advances', cell: (r) => formatRupees(r.advances), align: 'right' },
    {
      key: 'net',
      header: 'Net pay',
      cell: (r) => (
        <span className="tabular font-semibold text-slate-900">{formatRupees(r.net)}</span>
      ),
      align: 'right',
    },
    {
      key: 'when',
      header: 'Approved / paid',
      cell: (r) =>
        r.paidOn ? (
          <span className="text-slate-600">Paid {formatDate(r.paidOn)}</span>
        ) : r.approvedAt ? (
          <span className="text-slate-600">
            {formatDateTime(r.approvedAt)}
            {r.approvedByName ? ` · ${r.approvedByName}` : ''}
          </span>
        ) : (
          <span className="text-slate-400">Not yet</span>
        ),
    },
  ];
  return (
    <Card padded={false}>
      <DataTable
        columns={columns}
        rows={runs}
        loading={loading}
        rowKey={(r) => r.id}
        onRowClick={(r) => void navigate(`/payroll/${r.id}`)}
        empty={
          <EmptyState
            icon={CalendarRange}
            title="No payroll run yet"
            description="Set each teacher's pay rule, then run a month. Pay comes from the classes held and marked in the timetable."
            action={
              <Button icon={Plus} onClick={onStart}>
                Run payroll
              </Button>
            }
          />
        }
      />
    </Card>
  );
}

function StartRunModal({
  open,
  onClose,
  runs,
}: {
  open: boolean;
  onClose: () => void;
  runs: PayrollRun[];
}) {
  const navigate = useNavigate();
  const [month, setMonth] = useState(lastMonth);
  const taken = runs.find((r) => r.month === month);
  const save = useSave({
    fn: (m: string) => api.post<PayrollRunDetail>('/payroll/runs', { month: m }),
    success: (r) => `Payroll for ${monthLabel(r.month)} is ready to check`,
    invalidate: [key],
    onDone: (r) => {
      onClose();
      void navigate(`/payroll/${r.id}`);
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Run payroll"
      description="Counts each teacher's classes for the month and makes draft payslips. Nothing is final until you approve."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          {taken ? (
            <ButtonLink to={`/payroll/${taken.id}`} icon={FileText}>
              Open {monthLabel(month)}
            </ButtonLink>
          ) : (
            <Button loading={save.isPending} disabled={!month} onClick={() => save.mutate(month)}>
              Make payslips
            </Button>
          )}
        </>
      }
    >
      <Input
        type="month"
        label="Month"
        value={month}
        max={todayIst().slice(0, 7)}
        onChange={(e) => setMonth(e.target.value)}
        hint={
          taken ? `${monthLabel(month)} has already been run.` : 'Usually the month just ended.'
        }
      />
      {save.error ? (
        <div className="mt-4">
          <Alert>{errorMessage(save.error)}</Alert>
        </div>
      ) : null}
    </Modal>
  );
}

// ---------------- Pay rules ----------------

function TeachersTab({
  teachers,
  loading,
}: {
  teachers: TeacherPay[] | undefined;
  loading: boolean;
}) {
  const [editing, setEditing] = useState<TeacherPay | null>(null);
  const columns: Column<TeacherPay>[] = [
    {
      key: 'name',
      header: 'Teacher',
      cell: (t) => (
        <div>
          <p className="font-medium text-slate-900">{t.name}</p>
          <p className="tabular text-xs text-slate-500">{t.phone}</p>
        </div>
      ),
      sort: (t) => t.name,
    },
    {
      key: 'type',
      header: 'Paid',
      cell: (t) =>
        t.rule ? (
          <Badge tone="brand">{PAY_TYPE_LABELS[t.rule.type]}</Badge>
        ) : (
          <Badge tone={t.active ? 'warning' : 'neutral'}>No rule</Badge>
        ),
    },
    {
      key: 'rate',
      header: 'Rate',
      cell: (t) => (t.rule ? <span className="text-slate-700">{ruleSummary(t.rule)}</span> : '—'),
    },
    {
      key: 'tds',
      header: 'TDS',
      cell: (t) => (t.rule ? `${t.rule.tdsPercent}%` : '—'),
      align: 'right',
    },
    {
      key: 'adv',
      header: 'Advance owed',
      cell: (t) => (t.advanceOutstanding ? formatRupees(t.advanceOutstanding) : '—'),
      align: 'right',
    },
    {
      key: 'edit',
      header: '',
      cell: (t) => (
        <Button size="sm" variant="ghost" icon={Pencil} onClick={() => setEditing(t)}>
          {t.rule ? 'Edit' : 'Set pay'}
        </Button>
      ),
      align: 'right',
    },
  ];
  return (
    <>
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={teachers}
          loading={loading}
          rowKey={(t) => t.teacherId}
          onRowClick={setEditing}
          empty={
            <EmptyState
              icon={UserCog}
              title="No teachers yet"
              description="Add teachers under Users first."
            />
          }
        />
      </Card>
      {editing ? <RuleDrawer teacher={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function RuleDrawer({ teacher, onClose }: { teacher: TeacherPay; onClose: () => void }) {
  const r = teacher.rule;
  const [type, setType] = useState<PayType>(r?.type ?? 'per_lecture');
  const [monthly, setMonthly] = useState(rupeeText(r?.monthlyPaise));
  const [offline, setOffline] = useState(rupeeText(r?.offlineRatePaise));
  const [online, setOnline] = useState(rupeeText(r?.onlineRatePaise));
  const [tds, setTds] = useState(String(r?.tdsPercent ?? 10));
  const [notes, setNotes] = useState(r?.notes ?? '');
  const [removing, setRemoving] = useState(false);
  const unit = payUnit(type);
  const hasMonthly = type === 'fixed' || type === 'fixed_plus_lecture';

  const save = useSave({
    fn: () =>
      api.put<PayRule>(`/payroll/teachers/${teacher.teacherId}/rule`, {
        type,
        monthlyPaise: hasMonthly ? (parseRupees(monthly) ?? 0) : 0,
        offlineRatePaise: unit ? (parseRupees(offline) ?? 0) : 0,
        onlineRatePaise: unit ? (parseRupees(online) ?? 0) : 0,
        tdsPercent: Number(tds) || 0,
        notes: notes.trim() || null,
      }),
    success: `Saved ${teacher.name}'s pay`,
    invalidate: [key],
    onDone: onClose,
  });
  const remove = useSave({
    fn: () => api.del(`/payroll/teachers/${teacher.teacherId}/rule`),
    success: 'Pay rule removed',
    invalidate: [key],
    onDone: onClose,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(undefined);
  };

  return (
    <Drawer
      open
      onClose={onClose}
      title={`${teacher.name}'s pay`}
      description="Used for every month you run from now on. Months already run keep the rule they were made with."
      width="lg"
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          {r ? (
            <Button variant="ghost" icon={Trash2} onClick={() => setRemoving(true)}>
              Remove rule
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-3">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="pay-rule" loading={save.isPending}>
              Save pay
            </Button>
          </div>
        </div>
      }
    >
      <form id="pay-rule" onSubmit={submit} className="space-y-6">
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">How is {teacher.name} paid?</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {PAY_TYPES.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setType(p)}
                className={`rounded-xl border px-4 py-3 text-left text-sm transition ${
                  type === p
                    ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-500/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <span className="font-medium text-slate-900">{PAY_TYPE_LABELS[p]}</span>
                <span className="mt-0.5 block text-xs text-slate-500">
                  {p === 'fixed'
                    ? 'The same amount every month'
                    : p === 'per_lecture'
                      ? 'For each class held'
                      : p === 'per_hour'
                        ? 'For the hours taught'
                        : 'A monthly amount plus each class'}
                </span>
              </button>
            ))}
          </div>
        </div>
        <FormGrid>
          {hasMonthly ? (
            <Input
              label="Monthly pay"
              prefix="₹"
              inputMode="decimal"
              value={monthly}
              onChange={(e) => setMonthly(e.target.value)}
              required
            />
          ) : null}
          {unit ? (
            <>
              <Input
                label={`Rate a ${unit}, at the centre`}
                prefix="₹"
                inputMode="decimal"
                value={offline}
                onChange={(e) => setOffline(e.target.value)}
              />
              <Input
                label={`Rate a ${unit}, online`}
                prefix="₹"
                inputMode="decimal"
                value={online}
                onChange={(e) => setOnline(e.target.value)}
                hint="A class counts as online when it has a meeting link"
              />
            </>
          ) : null}
          <Input
            label="TDS"
            inputMode="decimal"
            value={tds}
            onChange={(e) => setTds(e.target.value)}
            hint="10% for professional fees (194J). 0 if you deduct salary TDS another way."
          />
        </FormGrid>
        <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        {save.error ? <Alert>{errorMessage(save.error)}</Alert> : null}
      </form>
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        danger
        title="Remove this pay rule?"
        description={`${teacher.name} will be left out of payroll until you set a new rule.`}
        confirmLabel="Remove"
      />
    </Drawer>
  );
}

// ---------------- Advances ----------------

function AdvancesTab({ teachers }: { teachers: TeacherPay[] }) {
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Advance | null>(null);
  const list = useQuery({
    queryKey: [...key, 'advances'],
    queryFn: () => api.get<{ items: Advance[] }>('/payroll/advances'),
  });
  const remove = useSave({
    fn: (id: number) => api.del(`/payroll/advances/${id}`),
    success: 'Advance removed',
    invalidate: [key],
    onDone: () => setRemoving(null),
  });
  const columns: Column<Advance>[] = [
    {
      key: 'who',
      header: 'Teacher',
      cell: (a) => <span className="font-medium text-slate-900">{a.teacherName}</span>,
      sort: (a) => a.teacherName,
    },
    { key: 'on', header: 'Given', cell: (a) => formatDate(a.givenOn), sort: (a) => a.givenOn },
    { key: 'amt', header: 'Amount', cell: (a) => formatRupees(a.amountPaise), align: 'right' },
    {
      key: 'per',
      header: 'Taken back',
      cell: (a) =>
        a.recoverPerMonthPaise ? `${formatRupees(a.recoverPerMonthPaise)} a month` : 'All at once',
    },
    {
      key: 'left',
      header: 'Still owed',
      cell: (a) =>
        a.outstandingPaise ? (
          <span className="tabular font-semibold text-slate-900">
            {formatRupees(a.outstandingPaise)}
          </span>
        ) : (
          <Badge tone="success">Recovered</Badge>
        ),
      align: 'right',
    },
    { key: 'note', header: 'Note', cell: (a) => a.note ?? '' },
    {
      key: 'x',
      header: '',
      cell: (a) =>
        a.recoveredPaise ? null : (
          <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setRemoving(a)}>
            Remove
          </Button>
        ),
      align: 'right',
    },
  ];
  return (
    <>
      <div className="mb-3 flex justify-end">
        <Button variant="secondary" icon={HandCoins} onClick={() => setAdding(true)}>
          Give an advance
        </Button>
      </div>
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={list.data?.items}
          loading={list.isPending}
          rowKey={(a) => a.id}
          empty={
            <EmptyState
              icon={HandCoins}
              title="No advances"
              description="Money paid ahead of pay is noted here and taken back from payslips, oldest first."
            />
          }
        />
      </Card>
      <AdvanceModal open={adding} onClose={() => setAdding(false)} teachers={teachers} />
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.id)}
        loading={remove.isPending}
        danger
        title="Remove this advance?"
        description={
          remove.error
            ? errorMessage(remove.error)
            : 'Use this only for an advance noted by mistake.'
        }
        confirmLabel="Remove"
      />
    </>
  );
}

function AdvanceModal({
  open,
  onClose,
  teachers,
}: {
  open: boolean;
  onClose: () => void;
  teachers: TeacherPay[];
}) {
  const [teacherId, setTeacherId] = useState('');
  const [amount, setAmount] = useState('');
  const [perMonth, setPerMonth] = useState('');
  const [givenOn, setGivenOn] = useState(todayIst);
  const [note, setNote] = useState('');
  const save = useSave({
    fn: () =>
      api.post<Advance>('/payroll/advances', {
        teacherId: Number(teacherId),
        amountPaise: parseRupees(amount) ?? 0,
        recoverPerMonthPaise: parseRupees(perMonth),
        givenOn,
        note: note.trim() || null,
      }),
    success: (a) => `Noted ${formatRupees(a.amountPaise)} for ${a.teacherName}`,
    invalidate: [key],
    onDone: () => {
      setAmount('');
      setPerMonth('');
      setNote('');
      onClose();
    },
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Give an advance"
      description="Record money you paid ahead. It is taken back from the next payslips."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="advance" loading={save.isPending}>
            Save advance
          </Button>
        </>
      }
    >
      <form
        id="advance"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
        className="space-y-4"
      >
        <Select
          label="Teacher"
          required
          placeholder="Choose a teacher"
          value={teacherId}
          onChange={(e) => setTeacherId(e.target.value)}
          options={teachers
            .filter((t) => t.active)
            .map((t) => ({ value: t.teacherId, label: t.name }))}
        />
        <FormGrid>
          <Input
            label="Amount"
            prefix="₹"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
          <Input
            type="date"
            label="Given on"
            required
            max={todayIst()}
            value={givenOn}
            onChange={(e) => setGivenOn(e.target.value)}
          />
        </FormGrid>
        <Input
          label="Take back each month"
          prefix="₹"
          inputMode="decimal"
          value={perMonth}
          onChange={(e) => setPerMonth(e.target.value)}
          hint="Leave empty to take it all from the next payslip."
        />
        <Input label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        {save.error ? <Alert>{errorMessage(save.error)}</Alert> : null}
      </form>
    </Modal>
  );
}

// ---------------- One month ----------------

export function PayrollRunPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const [open, setOpen] = useState<Payslip | null>(null);
  const [confirm, setConfirm] = useState<'approve' | 'reopen' | 'delete' | null>(null);
  const [paying, setPaying] = useState(false);
  const run = useQuery({
    queryKey: [...key, 'run', id],
    queryFn: () => api.get<PayrollRunDetail>(`/payroll/runs/${id}`),
  });
  const act = useSave({
    fn: (what: 'recalculate' | 'approve' | 'reopen') =>
      api.post<PayrollRunDetail>(`/payroll/runs/${id}/${what}`, {}),
    success: (r) =>
      r.status === 'approved'
        ? 'Approved. Each teacher can now see their payslip.'
        : 'Payslips brought up to date',
    invalidate: [key],
    onDone: () => setConfirm(null),
  });
  const remove = useSave({
    fn: () => api.del(`/payroll/runs/${id}`),
    success: 'Draft deleted',
    invalidate: [key],
    onDone: () => void navigate('/payroll'),
  });

  if (run.error) return <Alert tone="danger">{errorMessage(run.error)}</Alert>;
  const r = run.data;
  if (!r) return <Skeleton className="h-96" />;
  const draft = r.status === 'draft';
  const unmarked = r.payslips.reduce((n, p) => n + p.lectures.unmarked, 0);
  const columns: Column<Payslip>[] = [
    {
      key: 'name',
      header: 'Teacher',
      cell: (p) => (
        <div>
          <p className="font-medium text-slate-900">{p.teacherName}</p>
          <p className="text-xs text-slate-500">{PAY_TYPE_LABELS[p.payType]}</p>
        </div>
      ),
      sort: (p) => p.teacherName,
    },
    {
      key: 'classes',
      header: 'Classes',
      cell: (p) => (
        <div className="text-right">
          <span className="tabular">{p.lectures.offline + p.lectures.online}</span>
          <p className="text-xs text-slate-500">
            {p.lectures.online ? `${p.lectures.online} online` : 'All at the centre'}
            {p.lectures.substitute ? ` · ${p.lectures.substitute} cover` : ''}
          </p>
        </div>
      ),
      align: 'right',
    },
    {
      key: 'gross',
      header: 'Gross',
      cell: (p) => formatRupees(p.gross),
      align: 'right',
      sort: (p) => p.gross,
    },
    { key: 'tds', header: 'TDS', cell: (p) => formatRupees(p.tds), align: 'right' },
    {
      key: 'adv',
      header: 'Advance',
      cell: (p) => (p.advances ? formatRupees(p.advances) : '—'),
      align: 'right',
    },
    {
      key: 'net',
      header: 'Net pay',
      cell: (p) => (
        <span className="tabular font-semibold text-slate-900">{formatRupees(p.net)}</span>
      ),
      align: 'right',
      sort: (p) => p.net,
    },
    {
      key: 'flags',
      header: '',
      cell: (p) =>
        p.lectures.unmarked ? <Badge tone="warning">{p.lectures.unmarked} not marked</Badge> : null,
      align: 'right',
    },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link to="/payroll" className="hover:text-brand-600">
            Teacher payroll
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            {monthLabel(r.month)} <StatusBadge status={r.status} />
          </span>
        }
        description={
          r.paidOn
            ? `Paid on ${formatDate(r.paidOn)}.`
            : r.approvedAt
              ? `Approved ${formatDateTime(r.approvedAt)}${r.approvedByName ? ` by ${r.approvedByName}` : ''}.`
              : 'A draft. Check each payslip, then approve to share them with teachers.'
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {draft ? (
              <>
                <Button variant="ghost" icon={Trash2} onClick={() => setConfirm('delete')}>
                  Delete
                </Button>
                <Button
                  variant="secondary"
                  icon={RefreshCw}
                  loading={act.isPending && act.variables === 'recalculate'}
                  onClick={() => act.mutate('recalculate')}
                >
                  Recount classes
                </Button>
                <Button
                  icon={BadgeCheck}
                  disabled={!r.payslips.length}
                  onClick={() => setConfirm('approve')}
                >
                  Approve month
                </Button>
              </>
            ) : r.status === 'approved' ? (
              <>
                <Button variant="secondary" icon={Undo2} onClick={() => setConfirm('reopen')}>
                  Reopen
                </Button>
                <Button icon={CheckCircle2} onClick={() => setPaying(true)}>
                  Mark as paid
                </Button>
              </>
            ) : null}
          </div>
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Gross pay"
          value={formatRupees(r.gross)}
          icon={Wallet}
          tone="brand"
          hint={`${r.teacherCount} teachers`}
        />
        <StatCard
          label="TDS"
          value={formatRupees(r.tds)}
          icon={Banknote}
          tone="violet"
          hint="Deposit and file in 26Q"
        />
        <StatCard
          label="Advances taken back"
          value={formatRupees(r.advances)}
          icon={HandCoins}
          tone="info"
        />
        <StatCard
          label="Net to pay"
          value={formatRupees(r.net)}
          icon={CheckCircle2}
          tone="success"
        />
      </div>

      <div className="mb-4 space-y-3">
        {r.missingRules.length ? (
          <Alert tone="warning" title="Some teachers have no pay rule">
            {r.missingRules.map((m) => `${m.name} (${m.lectures} classes)`).join(', ')} taught this
            month but are left out. Set their pay under Pay rules, then recount.
          </Alert>
        ) : null}
        {draft && unmarked ? (
          <Alert tone="info" title={`${unmarked} classes are not marked yet`}>
            Classes count once they are completed or attendance is taken. Ask teachers to mark them,
            then recount.
          </Alert>
        ) : null}
        {act.error ? <Alert>{errorMessage(act.error)}</Alert> : null}
      </div>

      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={r.payslips}
          rowKey={(p) => p.id}
          onRowClick={setOpen}
          empty={
            <EmptyState
              icon={FileText}
              title="No payslips this month"
              description="No teacher with a pay rule held a class. Set pay rules, then recount."
            />
          }
        />
      </Card>

      {open ? <PayslipDrawer id={open.id} editable={draft} onClose={() => setOpen(null)} /> : null}
      <ConfirmDialog
        open={confirm === 'approve'}
        onClose={() => setConfirm(null)}
        onConfirm={() => act.mutate('approve')}
        loading={act.isPending}
        title={`Approve ${monthLabel(r.month)}?`}
        description={`${r.teacherCount} payslips, ${formatRupees(r.net)} to pay. Advances are taken back and each teacher gets their payslip on WhatsApp and in the app.`}
        confirmLabel="Approve"
      />
      <ConfirmDialog
        open={confirm === 'reopen'}
        onClose={() => setConfirm(null)}
        onConfirm={() => act.mutate('reopen')}
        loading={act.isPending}
        title="Reopen this month?"
        description="The payslips go back to draft and teachers stop seeing them. Advances taken back are returned until you approve again."
        confirmLabel="Reopen"
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        danger
        title="Delete this draft?"
        description="Its payslips and any changes you made to them are removed. You can run the month again."
        confirmLabel="Delete"
      />
      <PaidModal open={paying} onClose={() => setPaying(false)} run={r} />
    </div>
  );
}

function PaidModal({
  open,
  onClose,
  run,
}: {
  open: boolean;
  onClose: () => void;
  run: PayrollRunDetail;
}) {
  const [paidOn, setPaidOn] = useState(todayIst);
  const [mode, setMode] = useState('bank_transfer');
  const [reference, setReference] = useState('');
  const save = useSave({
    fn: () =>
      api.post(`/payroll/runs/${run.id}/paid`, {
        paidOn,
        mode,
        reference: reference.trim() || null,
      }),
    success: `${monthLabel(run.month)} marked as paid`,
    invalidate: [key],
    onDone: onClose,
  });
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Mark as paid"
      description={`Record that ${formatRupees(run.net)} went out to ${run.teacherCount} teachers.`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
            Mark as paid
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          type="date"
          label="Paid on"
          max={todayIst()}
          value={paidOn}
          onChange={(e) => setPaidOn(e.target.value)}
        />
        <Select
          label="How"
          options={PAID_MODES}
          value={mode}
          onChange={(e) => setMode(e.target.value)}
        />
        <Input
          label="Reference"
          placeholder="Bank batch or UTR"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
        />
        {save.error ? <Alert>{errorMessage(save.error)}</Alert> : null}
      </div>
    </Modal>
  );
}

// ---------------- One payslip ----------------

function PayslipDrawer({
  id,
  editable,
  onClose,
}: {
  id: number;
  editable: boolean;
  onClose: () => void;
}) {
  const slip = useQuery({
    queryKey: [...key, 'payslip', id],
    queryFn: () => api.get<PayslipDetail>(`/payslips/${id}`),
  });
  const p = slip.data;
  return (
    <Drawer
      open
      onClose={onClose}
      width="xl"
      title={p ? `${p.teacherName}, ${monthLabel(p.month)}` : 'Payslip'}
      description={p ? PAY_TYPE_LABELS[p.payType] : undefined}
      footer={
        <div className="flex w-full justify-between gap-3">
          <ButtonLink variant="secondary" icon={Printer} to={`/payslips/${id}`} target="_blank">
            Print payslip
          </ButtonLink>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      {slip.error ? (
        <Alert>{errorMessage(slip.error)}</Alert>
      ) : !p ? (
        <Skeleton className="h-96" />
      ) : (
        <div className="space-y-6">
          <PayBreakdown p={p} />
          {editable ? <PayslipEditor p={p} /> : null}
          <ClassList p={p} />
        </div>
      )}
    </Drawer>
  );
}

function PayBreakdown({ p }: { p: PayslipDetail }) {
  return (
    <Card title="Pay">
      <table className="w-full text-sm">
        <tbody className="divide-y divide-slate-100">
          {p.lines.map((l, i) => (
            <tr key={i}>
              <td className="py-2 text-slate-700">
                {l.label}
                {l.quantity !== null && l.rate !== null ? (
                  <span className="ml-2 text-xs text-slate-500">
                    {l.quantity} × {formatRupees(l.rate)}
                  </span>
                ) : null}
              </td>
              <td
                className={`tabular py-2 text-right ${l.kind === 'deduction' ? 'text-red-600' : 'text-slate-900'}`}
              >
                {l.kind === 'deduction' ? '−' : ''}
                {formatRupees(l.amount)}
              </td>
            </tr>
          ))}
          <tr className="font-medium">
            <td className="py-2">Gross</td>
            <td className="tabular py-2 text-right">{formatRupees(p.gross)}</td>
          </tr>
          <tr>
            <td className="py-2 text-slate-600">TDS at {p.rule.tdsPercent}%</td>
            <td className="tabular py-2 text-right text-red-600">−{formatRupees(p.tds)}</td>
          </tr>
          {p.advances ? (
            <tr>
              <td className="py-2 text-slate-600">Advance taken back</td>
              <td className="tabular py-2 text-right text-red-600">−{formatRupees(p.advances)}</td>
            </tr>
          ) : null}
          <tr className="text-base font-semibold text-slate-900">
            <td className="pt-3">Net pay</td>
            <td className="tabular pt-3 text-right">{formatRupees(p.net)}</td>
          </tr>
        </tbody>
      </table>
      {p.advanceOutstanding ? (
        <p className="mt-3 text-xs text-slate-500">
          {formatRupees(p.advanceOutstanding)} of advances still owed
          {p.status === 'draft' ? ' before this payslip' : ''}.
        </p>
      ) : null}
      {p.note ? (
        <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">{p.note}</p>
      ) : null}
    </Card>
  );
}

function PayslipEditor({ p }: { p: PayslipDetail }) {
  const [rows, setRows] = useState<
    Array<{ kind: Adjustment['kind']; label: string; amount: string }>
  >(p.adjustments.map((a) => ({ kind: a.kind, label: a.label, amount: rupeeText(a.amountPaise) })));
  const [override, setOverride] = useState(
    p.advanceOverride === null ? '' : rupeeText(p.advanceOverride) || '0',
  );
  const [note, setNote] = useState(p.note ?? '');
  const save = useSave({
    fn: () =>
      api.put<PayslipDetail>(`/payslips/${p.id}`, {
        adjustments: rows
          .filter((r) => r.label.trim() && parseRupees(r.amount))
          .map((r) => ({
            kind: r.kind,
            label: r.label.trim(),
            amountPaise: parseRupees(r.amount),
          })),
        advanceRecoveryPaise: override.trim() === '' ? null : parseRupees(override),
        note: note.trim() || null,
      }),
    success: 'Payslip updated',
    invalidate: [key],
  });
  const set = (i: number, patch: Partial<(typeof rows)[number]>) =>
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <Card
      title="Bonus, deductions and advance"
      description="Changes stay when you recount classes."
      actions={
        <Button
          size="sm"
          variant="ghost"
          icon={Plus}
          onClick={() => setRows([...rows, { kind: 'bonus', label: '', amount: '' }])}
        >
          Add a line
        </Button>
      }
    >
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-[8rem_1fr_8rem_auto] items-end gap-2">
            <Select
              label={i ? undefined : 'Kind'}
              value={r.kind}
              onChange={(e) => set(i, { kind: e.target.value as Adjustment['kind'] })}
              options={[
                { value: 'bonus', label: 'Bonus' },
                { value: 'deduction', label: 'Deduction' },
              ]}
            />
            <Input
              label={i ? undefined : 'What for'}
              value={r.label}
              placeholder="Results bonus"
              onChange={(e) => set(i, { label: e.target.value })}
            />
            <Input
              label={i ? undefined : 'Amount'}
              prefix="₹"
              inputMode="decimal"
              value={r.amount}
              onChange={(e) => set(i, { amount: e.target.value })}
            />
            <Button
              variant="ghost"
              icon={X}
              aria-label="Remove line"
              onClick={() => setRows(rows.filter((_, j) => j !== i))}
            />
          </div>
        ))}
        <FormGrid>
          <Input
            label="Advance to take back"
            prefix="₹"
            inputMode="decimal"
            value={override}
            onChange={(e) => setOverride(e.target.value)}
            hint="Empty uses each advance's monthly amount. 0 skips this month."
          />
          <Textarea
            label="Note on the payslip"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </FormGrid>
        {save.error ? <Alert>{errorMessage(save.error)}</Alert> : null}
        <div className="flex justify-end">
          <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
            Save changes
          </Button>
        </div>
      </div>
    </Card>
  );
}

const CLASS_TONE: Record<PayslipDetail['classes'][number]['status'], Tone> = {
  paid: 'success',
  cancelled: 'neutral',
  unmarked: 'warning',
};

function ClassList({ p }: { p: PayslipDetail }) {
  const l = p.lectures;
  return (
    <Card title="Classes this month" padded={false}>
      <div className="border-b border-slate-100 px-5 py-4">
        <DescriptionList
          cols={3}
          items={[
            {
              label: 'At the centre',
              value: `${l.offline} · ${(l.offlineMinutes / 60).toFixed(1)} h`,
            },
            { label: 'Online', value: `${l.online} · ${(l.onlineMinutes / 60).toFixed(1)} h` },
            { label: 'Covering for others', value: l.substitute },
            { label: 'Cancelled', value: l.cancelled },
            { label: 'Not marked', value: l.unmarked },
          ]}
        />
      </div>
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
        {p.classes.map((c) => (
          <li
            key={c.sessionId}
            className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm"
          >
            <div>
              <p className="font-medium text-slate-900">
                {formatDate(c.date, true)} · {formatTime(c.startTime)}–{formatTime(c.endTime)}
              </p>
              <p className="text-xs text-slate-500">
                {c.batchName} · {c.subjectName}
                {c.substituteFor ? ` · covering for ${c.substituteFor}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {c.online ? <Badge tone="info">Online</Badge> : null}
              <Badge tone={CLASS_TONE[c.status]}>
                {c.status === 'paid'
                  ? 'Counted'
                  : c.status === 'cancelled'
                    ? 'Cancelled'
                    : 'Not marked'}
              </Badge>
            </div>
          </li>
        ))}
        {!p.classes.length ? (
          <li className="px-5 py-6 text-center text-sm text-slate-500">No classes</li>
        ) : null}
      </ul>
    </Card>
  );
}
