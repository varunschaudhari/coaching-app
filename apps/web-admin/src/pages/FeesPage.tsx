import {
  addDays,
  PAYMENT_MODE_LABELS,
  type CollectionReport,
  type DueRow,
  type FeePlan,
  type Payment,
  type Refund,
  type RefundStatus,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  AlarmClock,
  BellRing,
  CalendarClock,
  CircleAlert,
  IndianRupee,
  Layers3,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import {
  feesKey,
  PAYMENT_TONE,
  PlanModal,
  RefundDecisionModal,
  REFUND_TONE,
} from '../components/fees';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  DataTable,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  SearchInput,
  Select,
  StatCard,
  Tabs,
  Toolbar,
  type Column,
} from '../components/ui';
import { api } from '../lib/api';
import { formatDate, formatRupees, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';
import { useCentre } from '../lib/centre';

type Tab = 'dues' | 'collections' | 'plans';

export function FeesPage() {
  const [tab, setTab] = useState<Tab>('dues');
  const canManage = useCan('fees.manage');
  return (
    <>
      <PageHeader
        eyebrow="Finance"
        title="Fees"
        description="Who owes what, what came in, and the fee plans students join on."
      />
      <Tabs<Tab>
        className="mb-6"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'dues', label: 'Dues' },
          { value: 'collections', label: 'Collections' },
          { value: 'plans', label: 'Fee plans' },
        ]}
      />
      {tab === 'dues' ? (
        <Dues />
      ) : tab === 'collections' ? (
        <Collections />
      ) : (
        <Plans canManage={canManage} />
      )}
    </>
  );
}

// ---------------- Dues ----------------

function Dues() {
  const lookups = useLookups();
  const [filter, setFilterState] = useState({
    when: 'overdue' as 'overdue' | 'upcoming' | 'all',
    batchId: '',
    q: '',
  });
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const setFilter = (patch: Partial<typeof filter>) => {
    setFilterState({ ...filter, ...patch });
    setSelected(new Set());
  };
  const { centreId } = useCentre();
  const params = new URLSearchParams({ when: filter.when, days: '30' });
  if (centreId) params.set('centreId', String(centreId));
  if (filter.batchId) params.set('batchId', filter.batchId);
  if (filter.q) params.set('q', filter.q);
  const dues = useQuery({
    queryKey: [...feesKey, 'dues', filter, centreId],
    queryFn: () => api.get<DueRow[]>(`/fees/dues?${params}`),
  });
  const remind = useSave({
    fn: (ids: number[]) => api.post<{ sent: number }>('/fees/remind', { instalmentIds: ids }),
    success: (r) => `Reminder sent to ${r.sent} famil${r.sent === 1 ? 'y' : 'ies'}`,
    onDone: () => setSelected(new Set()),
  });
  const rows = dues.data ?? [];
  const total = rows.reduce((s, r) => s + r.balance, 0);
  const families = new Set(rows.map((r) => r.studentId)).size;
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.instalmentId));
  const toggle = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const columns: Column<DueRow>[] = [
    {
      key: 'pick',
      header: (
        <input
          type="checkbox"
          aria-label="Select all"
          className="size-4 accent-brand-600"
          checked={allSelected}
          onChange={() =>
            setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.instalmentId)))
          }
        />
      ),
      cell: (r) => (
        <input
          type="checkbox"
          aria-label={`Select ${r.studentName}`}
          className="size-4 accent-brand-600"
          checked={selected.has(r.instalmentId)}
          onChange={() => toggle(r.instalmentId)}
          onClick={(e) => e.stopPropagation()}
        />
      ),
    },
    {
      key: 'student',
      header: 'Student',
      sort: (r) => r.studentName,
      cell: (r) => (
        <Link to={`/students/${r.studentId}`} className="group">
          <p className="font-medium text-slate-900 group-hover:text-brand-700">{r.studentName}</p>
          <p className="tabular text-xs text-slate-500">
            {r.admissionNo}
            {r.batches.length ? ` · ${r.batches.join(', ')}` : ''}
          </p>
        </Link>
      ),
    },
    {
      key: 'parent',
      header: 'Parent',
      cell: (r) =>
        r.guardianName ? (
          <div>
            <p className="text-slate-800">{r.guardianName}</p>
            <a
              href={`tel:${r.guardianPhone}`}
              className="tabular text-xs text-slate-500 hover:text-brand-700"
            >
              {r.guardianPhone}
            </a>
          </div>
        ) : (
          '—'
        ),
    },
    { key: 'label', header: 'Instalment', cell: (r) => r.label },
    {
      key: 'due',
      header: 'Due',
      sort: (r) => r.dueOn,
      cell: (r) => (
        <div>
          <p>{formatDate(r.dueOn)}</p>
          {r.daysOverdue ? (
            <Badge tone={r.daysOverdue > 30 ? 'danger' : 'warning'}>
              {r.daysOverdue} days late
            </Badge>
          ) : null}
        </div>
      ),
    },
    {
      key: 'balance',
      header: 'Balance',
      align: 'right',
      sort: (r) => r.balance,
      cell: (r) => <span className="tabular font-semibold">{formatRupees(r.balance)}</span>,
    },
  ];

  return (
    <>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label={
            filter.when === 'overdue'
              ? 'Overdue'
              : filter.when === 'upcoming'
                ? 'Due in 30 days'
                : 'Due and overdue'
          }
          value={formatRupees(total)}
          icon={filter.when === 'overdue' ? CircleAlert : CalendarClock}
          tone={filter.when === 'overdue' ? 'danger' : 'warning'}
        />
        <StatCard label="Students" value={families} icon={Wallet} tone="brand" />
        <StatCard label="Instalments" value={rows.length} icon={Layers3} tone="info" />
      </div>
      <Card padded={false}>
        <div className="border-b border-slate-100 p-4">
          <Toolbar>
            <Tabs
              value={filter.when}
              onChange={(when) => setFilter({ when })}
              tabs={[
                { value: 'overdue', label: 'Overdue' },
                { value: 'upcoming', label: 'Next 30 days' },
                { value: 'all', label: 'All' },
              ]}
            />
            <SearchInput
              value={filter.q}
              onChange={(q) => setFilter({ q })}
              placeholder="Student or admission no."
            />
            <Select
              aria-label="Batch"
              value={filter.batchId}
              onChange={(e) => setFilter({ batchId: e.target.value })}
              placeholder="All batches"
              options={toOptions(lookups.data?.batches)}
            />
            <div className="ml-auto">
              <Button
                icon={BellRing}
                disabled={!selected.size}
                loading={remind.isPending}
                onClick={() => remind.mutate([...selected])}
              >
                Send reminder{selected.size ? ` (${selected.size})` : ''}
              </Button>
            </div>
          </Toolbar>
        </div>
        <DataTable
          columns={columns}
          rows={dues.data}
          loading={dues.isLoading}
          rowKey={(r) => r.instalmentId}
          initialSort={{ key: 'due', dir: 'asc' }}
          empty={
            <EmptyState
              icon={AlarmClock}
              title={filter.when === 'overdue' ? 'Nothing overdue' : 'Nothing due'}
              description="Fees show here once they are added to students."
            />
          }
        />
      </Card>
    </>
  );
}

// ---------------- Collections ----------------

function Collections() {
  const today = todayIst();
  const [range, setRange] = useState({ from: addDays(today, -29), to: today });
  const report = useQuery({
    queryKey: [...feesKey, 'collections', range],
    queryFn: () => api.get<CollectionReport>(`/fees/collections?from=${range.from}&to=${range.to}`),
  });
  const payments = useQuery({
    queryKey: [...feesKey, 'payments', range],
    queryFn: () => api.get<Payment[]>(`/payments?from=${range.from}&to=${range.to}`),
  });
  const r = report.data;
  const max = Math.max(1, ...(r?.byDay.map((d) => d.amount) ?? []));
  const presets = [
    { label: 'Today', from: today },
    { label: '7 days', from: addDays(today, -6) },
    { label: '30 days', from: addDays(today, -29) },
    { label: 'This month', from: `${today.slice(0, 8)}01` },
  ];

  const columns: Column<Payment>[] = [
    {
      key: 'date',
      header: 'Date',
      sort: (p) => p.receivedOn,
      cell: (p) => formatDate(p.receivedOn),
    },
    {
      key: 'student',
      header: 'Student',
      sort: (p) => p.studentName,
      cell: (p) => (
        <Link
          to={`/students/${p.studentId}`}
          className="font-medium text-slate-900 hover:text-brand-700"
        >
          {p.studentName}
        </Link>
      ),
    },
    {
      key: 'receipt',
      header: 'Receipt',
      cell: (p) => <span className="tabular">{p.receiptNo ?? '—'}</span>,
    },
    {
      key: 'mode',
      header: 'Mode',
      cell: (p) => (
        <div className="flex items-center gap-2">
          {PAYMENT_MODE_LABELS[p.mode]}
          {p.status !== 'success' ? <Badge tone={PAYMENT_TONE[p.status]}>{p.status}</Badge> : null}
        </div>
      ),
    },
    { key: 'by', header: 'Taken by', cell: (p) => p.receivedByName ?? '—' },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      sort: (p) => p.amount,
      cell: (p) => <span className="tabular font-semibold">{formatRupees(p.amount)}</span>,
    },
    {
      key: 'print',
      header: '',
      cell: (p) =>
        p.receiptId ? (
          <ButtonLink
            to={`/receipts/${p.receiptId}`}
            target="_blank"
            size="sm"
            variant="ghost"
            icon={Printer}
          >
            Print
          </ButtonLink>
        ) : null,
    },
  ];

  return (
    <>
      <Toolbar>
        <div className="inline-flex gap-1 rounded-xl bg-slate-100 p-1">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => setRange({ from: p.from, to: today })}
              className={
                range.from === p.from && range.to === today
                  ? 'rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-slate-900 shadow-sm'
                  : 'rounded-lg px-3 py-1.5 text-sm font-medium text-slate-500 hover:text-slate-800'
              }
            >
              {p.label}
            </button>
          ))}
        </div>
        <Input
          aria-label="From"
          type="date"
          value={range.from}
          max={range.to}
          onChange={(e) => setRange({ ...range, from: e.target.value })}
        />
        <Input
          aria-label="To"
          type="date"
          value={range.to}
          min={range.from}
          max={today}
          onChange={(e) => setRange({ ...range, to: e.target.value })}
        />
      </Toolbar>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Collected"
          value={formatRupees(r?.collected ?? 0)}
          icon={IndianRupee}
          tone="success"
          hint={r?.refunded ? `${formatRupees(r.refunded)} refunded` : undefined}
        />
        <StatCard
          label="GST in receipts"
          value={formatRupees(r?.gst ?? 0)}
          icon={Receipt}
          tone="info"
          hint={`On ${formatRupees(r?.taxable ?? 0)} of fees`}
        />
        <StatCard
          label="Still to collect"
          value={formatRupees(r?.outstanding ?? 0)}
          icon={TrendingUp}
          tone="brand"
        />
        <StatCard
          label="Overdue today"
          value={formatRupees(r?.overdue ?? 0)}
          icon={CircleAlert}
          tone="danger"
          hint={
            r?.pendingRefunds
              ? `${r.pendingRefunds} refund${r.pendingRefunds === 1 ? '' : 's'} waiting`
              : undefined
          }
        />
      </div>
      <div className="mb-6 grid gap-6 lg:grid-cols-3">
        <Card title="By day" className="lg:col-span-2">
          {r?.byDay.length ? (
            <div className="flex h-48 items-end gap-1">
              {r.byDay.map((d) => (
                <div key={d.date} className="group relative flex-1">
                  <div
                    className="rounded-t-md bg-gradient-to-t from-brand-600 to-brand-400 transition group-hover:from-brand-700"
                    style={{ height: `${Math.max(4, (d.amount / max) * 180)}px` }}
                  />
                  <div className="pointer-events-none absolute -top-10 left-1/2 z-10 hidden -translate-x-1/2 rounded-md bg-slate-900 px-2 py-1 text-xs whitespace-nowrap text-white group-hover:block">
                    {formatDate(d.date, true)} · {formatRupees(d.amount)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState icon={IndianRupee} title="No payments in these dates" />
          )}
        </Card>
        <Card title="By mode">
          {r?.byMode.length ? (
            <ul className="space-y-3">
              {r.byMode.map((m) => (
                <li key={m.mode}>
                  <div className="mb-1 flex justify-between text-sm">
                    <span className="text-slate-700">
                      {PAYMENT_MODE_LABELS[m.mode]}{' '}
                      <span className="text-slate-400">· {m.count}</span>
                    </span>
                    <span className="tabular font-medium">{formatRupees(m.amount)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-brand-500"
                      style={{ width: `${(m.amount / (r.collected || 1)) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">Nothing yet.</p>
          )}
        </Card>
      </div>
      <Card title="Payments" padded={false}>
        <DataTable
          columns={columns}
          rows={payments.data}
          loading={payments.isLoading}
          rowKey={(p) => p.id}
          empty={<EmptyState icon={Wallet} title="No payments in these dates" />}
        />
      </Card>
    </>
  );
}

// ---------------- Plans ----------------

function Plans({ canManage }: { canManage: boolean }) {
  const plans = useQuery({
    queryKey: [...feesKey, 'plans'],
    queryFn: () => api.get<FeePlan[]>('/fee-plans'),
  });
  const [editing, setEditing] = useState<FeePlan | 'new' | null>(null);
  return (
    <>
      {canManage ? (
        <div className="mb-4 flex justify-end">
          <Button icon={Plus} onClick={() => setEditing('new')}>
            New fee plan
          </Button>
        </div>
      ) : null}
      {plans.data?.length === 0 ? (
        <Card>
          <EmptyState
            icon={Layers3}
            title="No fee plans yet"
            description="A fee plan is the course fee split into instalments, for example a two-year JEE course in four parts."
            action={
              canManage ? (
                <Button icon={Plus} onClick={() => setEditing('new')}>
                  Create the first plan
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {plans.data?.map((p) => (
            <Card
              key={p.id}
              title={
                <span className="flex items-center gap-2">
                  {p.name}
                  {!p.isActive ? <Badge>Off</Badge> : null}
                </span>
              }
              description={p.courseName ?? 'Any course'}
              actions={
                canManage ? (
                  <IconButton icon={Pencil} label="Edit plan" onClick={() => setEditing(p)} />
                ) : undefined
              }
            >
              <p className="tabular text-2xl font-semibold tracking-tight text-slate-900">
                {formatRupees(p.total)}{' '}
                <span className="text-sm font-normal text-slate-500">+ GST</span>
              </p>
              <ul className="mt-4 space-y-1.5 text-sm">
                {p.instalments.map((i, n) => (
                  <li key={n} className="flex justify-between gap-3">
                    <span className="text-slate-600">
                      {i.label}{' '}
                      <span className="text-slate-400">· {formatDate(i.dueOn, true)}</span>
                    </span>
                    <span className="tabular">{formatRupees(i.amount)}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                {p.studentCount} student{p.studentCount === 1 ? '' : 's'} on this plan
              </p>
            </Card>
          ))}
        </div>
      )}
      {editing ? (
        <PlanModal
          plan={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </>
  );
}

// ---------------- Refunds ----------------

export function RefundsPage() {
  const canApprove = useCan('refunds.approve');
  const [status, setStatus] = useState<RefundStatus | ''>('requested');
  const refunds = useQuery({
    queryKey: [...feesKey, 'refunds', status],
    queryFn: () => api.get<Refund[]>(`/refunds${status ? `?status=${status}` : ''}`),
  });
  const [deciding, setDeciding] = useState<Refund | null>(null);
  const columns = useMemo<Column<Refund>[]>(
    () => [
      {
        key: 'date',
        header: 'Asked on',
        sort: (r) => r.createdAt,
        cell: (r) => formatDate(r.createdAt),
      },
      {
        key: 'student',
        header: 'Student',
        cell: (r) => (
          <Link
            to={`/students/${r.studentId}`}
            className="font-medium text-slate-900 hover:text-brand-700"
          >
            {r.studentName}
          </Link>
        ),
      },
      {
        key: 'reason',
        header: 'Reason',
        cell: (r) => (
          <div className="max-w-xs">
            <p className="truncate">{r.reason}</p>
            <p className="text-xs text-slate-500">
              Receipt {r.receiptNo} · asked by {r.requestedByName ?? '—'}
            </p>
          </div>
        ),
      },
      {
        key: 'status',
        header: 'Status',
        cell: (r) => (
          <div>
            <Badge tone={REFUND_TONE[r.status]} dot>
              {r.status === 'requested'
                ? 'Waiting'
                : r.status === 'approved'
                  ? 'Approved'
                  : 'Rejected'}
            </Badge>
            {r.creditNoteNo ? (
              <p className="tabular mt-1 text-xs text-slate-500">{r.creditNoteNo}</p>
            ) : null}
          </div>
        ),
      },
      {
        key: 'amount',
        header: 'Amount',
        align: 'right',
        sort: (r) => r.amount,
        cell: (r) => <span className="tabular font-semibold">{formatRupees(r.amount)}</span>,
      },
      {
        key: 'act',
        header: '',
        cell: (r) =>
          canApprove && r.status === 'requested' ? (
            <Button size="sm" variant="subtle" onClick={() => setDeciding(r)}>
              Decide
            </Button>
          ) : null,
      },
    ],
    [canApprove],
  );
  return (
    <>
      <PageHeader
        eyebrow="Finance"
        title="Refunds"
        description="The desk asks for a refund from a payment; the owner approves it and a credit note is issued."
      />
      <Card padded={false}>
        <div className="border-b border-slate-100 p-4">
          <Tabs<RefundStatus | ''>
            value={status}
            onChange={setStatus}
            tabs={[
              { value: 'requested', label: 'Waiting' },
              { value: 'approved', label: 'Approved' },
              { value: 'rejected', label: 'Rejected' },
              { value: '', label: 'All' },
            ]}
          />
        </div>
        <DataTable
          columns={columns}
          rows={refunds.data}
          loading={refunds.isLoading}
          rowKey={(r) => r.id}
          empty={
            <EmptyState
              icon={RotateCcw}
              title="No refunds here"
              description="Ask for a refund from a payment on the student's profile."
            />
          }
        />
      </Card>
      {deciding ? (
        <RefundDecisionModal refund={deciding} onClose={() => setDeciding(null)} />
      ) : null}
    </>
  );
}
