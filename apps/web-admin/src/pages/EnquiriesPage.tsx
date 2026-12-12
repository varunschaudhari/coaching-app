import {
  ENQUIRY_STATUS_LABELS,
  FOLLOW_UP_CHANNELS,
  LEAD_SOURCE_LABELS,
  LEAD_SOURCES,
  OPEN_ENQUIRY_STATUSES,
  type ClassSession,
  type Enquiry,
  type EnquiryBody,
  type EnquiryDetail,
  type EnquiryStatus,
  type FollowUpChannel,
  type FunnelReport,
  type LeadSource,
  type Page,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarCheck,
  CalendarClock,
  Mail,
  MessageCircle,
  Phone,
  PhoneCall,
  Plus,
  Sparkles,
  Target,
  TrendingUp,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  FormGrid,
  Input,
  Modal,
  PageHeader,
  Pagination,
  ProgressBar,
  SearchInput,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
  Toggle,
  Toolbar,
  cn,
  type Column,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime, formatTime, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';
import { useCentre } from '../lib/centre';

export const STATUS_TONE: Record<EnquiryStatus, Tone> = {
  new: 'info',
  contacted: 'brand',
  demo_booked: 'warning',
  demo_done: 'warning',
  negotiating: 'brand',
  converted: 'success',
  lost: 'neutral',
};

const CHANNEL_ICON: Record<FollowUpChannel, LucideIcon> = {
  call: PhoneCall,
  whatsapp: MessageCircle,
  visit: Users,
  sms: MessageCircle,
  email: Mail,
};
const CHANNEL_LABEL: Record<FollowUpChannel, string> = {
  call: 'Call',
  whatsapp: 'WhatsApp',
  visit: 'Visit',
  sms: 'SMS',
  email: 'Email',
};

type View = 'open' | 'due' | 'demo' | 'converted' | 'lost' | 'all' | 'report';
type EnquiryList = Page<Enquiry> & { counts: Record<string, number> };

const enquiriesKey = ['enquiries'] as const;

function queryFor(view: View): string {
  switch (view) {
    case 'open':
      return 'status=open';
    case 'due':
      return 'due=today';
    case 'demo':
      return 'status=demo_booked';
    case 'converted':
      return 'status=converted';
    case 'lost':
      return 'status=lost';
    default:
      return '';
  }
}

export function EnquiriesPage() {
  const navigate = useNavigate();
  const canAdmit = useCan('admissions.manage');
  const [filters, setFilters] = useState({ view: 'open' as View, q: '', source: '', mine: false });
  const [page, setPage] = useState(1);
  const { view, q, source, mine } = filters;
  // Any filter change goes back to the first page.
  const setFilter =
    <K extends keyof typeof filters>(k: K) =>
    (v: (typeof filters)[K]) => {
      setFilters((f) => ({ ...f, [k]: v }));
      setPage(1);
    };
  const setView = setFilter('view');
  const setQ = setFilter('q');
  const setSource = setFilter('source');
  const setMine = setFilter('mine');
  // Other pages link to one enquiry with ?open=<id>.
  const [search] = useSearchParams();
  const [openId, setOpenId] = useState<number | null>(() => Number(search.get('open')) || null);
  const [creating, setCreating] = useState(false);

  const centre = useCentre();
  const params = [
    centre.query,
    queryFor(view),
    q.trim() ? `q=${encodeURIComponent(q.trim())}` : '',
    source ? `source=${source}` : '',
    mine ? 'assignedTo=me' : '',
    `page=${page}`,
  ]
    .filter(Boolean)
    .join('&');
  const list = useQuery({
    queryKey: [...enquiriesKey, params],
    queryFn: () => api.get<EnquiryList>(`/enquiries?${params}`),
    enabled: view !== 'report',
    placeholderData: (prev) => prev,
  });
  const funnel = useFunnel(30);
  const counts = list.data?.counts;
  const today = todayIst();

  const columns: Column<Enquiry>[] = [
    {
      key: 'name',
      header: 'Student',
      cell: (e) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{e.studentName}</p>
          <p className="truncate text-xs text-slate-500">
            {e.parentName ? `${e.parentName} · ` : ''}
            {e.phone}
          </p>
        </div>
      ),
    },
    {
      key: 'course',
      header: 'Interested in',
      cell: (e) => (
        <div>
          <p className="text-slate-700">{e.courseName ?? '—'}</p>
          {e.classLevel ? <p className="text-xs text-slate-500">Class {e.classLevel}</p> : null}
        </div>
      ),
    },
    {
      key: 'source',
      header: 'Source',
      cell: (e) =>
        e.source === 'scholarship_test' ? (
          <Badge tone="warning">{LEAD_SOURCE_LABELS[e.source]}</Badge>
        ) : (
          <span className="text-slate-600">{LEAD_SOURCE_LABELS[e.source]}</span>
        ),
    },
    {
      key: 'status',
      header: 'Stage',
      cell: (e) => <Badge tone={STATUS_TONE[e.status]}>{ENQUIRY_STATUS_LABELS[e.status]}</Badge>,
    },
    {
      key: 'next',
      header: 'Next follow-up',
      sort: (e) => e.nextFollowUpOn,
      cell: (e) => <FollowUpDate date={e.nextFollowUpOn} today={today} />,
    },
    {
      key: 'owner',
      header: 'With',
      cell: (e) => <span className="text-slate-600">{e.assignedName ?? 'Unassigned'}</span>,
    },
  ];

  const tabs: Array<{ value: View; label: string; count?: number }> = [
    { value: 'open', label: 'Open', count: counts?.open },
    { value: 'due', label: 'Due today', count: counts?.due },
    { value: 'demo', label: 'Demo booked', count: counts?.demo_booked },
    { value: 'converted', label: 'Admitted', count: counts?.converted },
    { value: 'lost', label: 'Lost', count: counts?.lost },
    { value: 'all', label: 'All' },
    { value: 'report', label: 'Report' },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Front desk"
        title="Enquiries"
        description="Every walk-in, call and website lead, from first contact to admission."
        actions={
          <>
            {canAdmit ? (
              <Button
                variant="secondary"
                icon={UserPlus}
                onClick={() => navigate('/admissions/new')}
              >
                New admission
              </Button>
            ) : null}
            <Button icon={Plus} onClick={() => setCreating(true)}>
              New enquiry
            </Button>
          </>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Open enquiries" value={counts?.open ?? '—'} icon={Target} tone="brand" />
        <StatCard
          label="Follow-ups due"
          value={counts?.due ?? '—'}
          icon={CalendarClock}
          tone={counts?.due ? 'warning' : 'success'}
          hint={counts?.due ? 'Today or earlier' : 'All caught up'}
        />
        <StatCard
          label="Demos booked"
          value={counts?.demo_booked ?? '—'}
          icon={CalendarCheck}
          tone="info"
        />
        <StatCard
          label="Conversion, 30 days"
          value={funnel.data ? `${funnel.data.conversionRate}%` : '—'}
          icon={TrendingUp}
          tone="success"
          hint={
            funnel.data
              ? `${funnel.data.byStatus.converted} of ${funnel.data.total} admitted`
              : undefined
          }
        />
      </div>

      <Tabs tabs={tabs} value={view} onChange={setView} className="mb-4" />

      {view === 'report' ? (
        <FunnelReportView />
      ) : (
        <Card padded={false}>
          <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
            <Toolbar>
              <SearchInput
                value={q}
                onChange={setQ}
                placeholder="Search name or mobile"
                className="w-full sm:w-72"
              />
              <Select
                aria-label="Source"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder="All sources"
                options={LEAD_SOURCES.map((s) => ({ value: s, label: LEAD_SOURCE_LABELS[s] }))}
                className="w-44"
              />
              <label className="ml-auto flex items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  checked={mine}
                  onChange={(e) => setMine(e.target.checked)}
                  className="size-4 accent-brand-600"
                />
                Only mine
              </label>
            </Toolbar>
          </div>
          <DataTable
            columns={columns}
            rows={list.data?.items}
            rowKey={(e) => e.id}
            loading={list.isLoading}
            onRowClick={(e) => setOpenId(e.id)}
            empty={
              <EmptyState
                icon={Sparkles}
                title={view === 'due' ? 'No follow-ups due' : 'No enquiries here'}
                description={
                  view === 'due'
                    ? 'Nice work. New follow-ups show up here on the day they are due.'
                    : 'Add a walk-in or call with New enquiry. Website leads arrive on their own.'
                }
              />
            }
          />
          {list.data ? (
            <Pagination
              page={list.data.page}
              pageSize={list.data.pageSize}
              total={list.data.total}
              onPage={setPage}
            />
          ) : null}
        </Card>
      )}

      {creating ? (
        <EnquiryFormModal
          onClose={() => setCreating(false)}
          onSaved={(e) => {
            setCreating(false);
            setOpenId(e.id);
          }}
        />
      ) : null}
      {openId ? <EnquiryDrawer id={openId} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}

function FollowUpDate({ date, today }: { date: string | null; today: string }) {
  if (!date) return <span className="text-slate-400">—</span>;
  const overdue = date < today;
  const isToday = date === today;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 text-sm',
        overdue
          ? 'font-medium text-red-600'
          : isToday
            ? 'font-medium text-amber-700'
            : 'text-slate-600',
      )}
    >
      {overdue || isToday ? (
        <span className={cn('size-1.5 rounded-full', overdue ? 'bg-red-500' : 'bg-amber-500')} />
      ) : null}
      {isToday ? 'Today' : formatDate(date, true)}
      {overdue ? <span className="text-xs font-normal">overdue</span> : null}
    </span>
  );
}

function useFunnel(days: number) {
  const to = todayIst();
  const fromDate = new Date(`${to}T12:00:00Z`);
  fromDate.setUTCDate(fromDate.getUTCDate() - (days - 1));
  const from = fromDate.toISOString().slice(0, 10);
  return useQuery({
    queryKey: [...enquiriesKey, 'funnel', from, to],
    queryFn: () => api.get<FunnelReport>(`/enquiries/funnel?from=${from}&to=${to}`),
    staleTime: 60_000,
  });
}

const FUNNEL_STAGES: Array<{ label: string; statuses: EnquiryStatus[] }> = [
  {
    label: 'Enquired',
    statuses: ['new', 'contacted', 'demo_booked', 'demo_done', 'negotiating', 'converted', 'lost'],
  },
  {
    label: 'Contacted',
    statuses: ['contacted', 'demo_booked', 'demo_done', 'negotiating', 'converted'],
  },
  { label: 'Came for a demo', statuses: ['demo_done', 'negotiating', 'converted'] },
  { label: 'Admitted', statuses: ['converted'] },
];

function FunnelReportView() {
  const [days, setDays] = useState(30);
  const funnel = useFunnel(days);
  const f = funnel.data;
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <Card
        className="lg:col-span-3"
        title="Admissions funnel"
        description={f ? `${formatDate(f.from)} to ${formatDate(f.to)}` : undefined}
        actions={
          <Select
            aria-label="Period"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            options={[
              { value: 7, label: 'Last 7 days' },
              { value: 30, label: 'Last 30 days' },
              { value: 90, label: 'Last 90 days' },
              { value: 365, label: 'Last 12 months' },
            ]}
          />
        }
      >
        {!f ? (
          <Skeleton className="h-48" />
        ) : f.total === 0 ? (
          <EmptyState icon={Target} title="No enquiries in this period" />
        ) : (
          <div className="space-y-4">
            {FUNNEL_STAGES.map((stage) => {
              const n = stage.statuses.reduce((sum, s) => sum + (f.byStatus[s] ?? 0), 0);
              const pct = Math.round((n / f.total) * 100);
              return (
                <div key={stage.label}>
                  <div className="mb-1.5 flex items-baseline justify-between text-sm">
                    <span className="font-medium text-slate-700">{stage.label}</span>
                    <span className="tabular text-slate-500">
                      <span className="font-semibold text-slate-900">{n}</span> · {pct}%
                    </span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-brand-500 to-brand-400 transition-all duration-700"
                      style={{ width: `${Math.max(pct, 2)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 text-center">
              <Metric label="Conversion" value={`${f.conversionRate}%`} />
              <Metric label="Demo show-up" value={`${f.demoShowRate}%`} />
              <Metric label="Lost" value={String(f.byStatus.lost)} />
            </div>
          </div>
        )}
      </Card>
      <Card className="lg:col-span-2" title="Where enquiries come from">
        {!f ? (
          <Skeleton className="h-48" />
        ) : f.bySource.length === 0 ? (
          <p className="text-sm text-slate-500">Nothing yet.</p>
        ) : (
          <ul className="space-y-3">
            {f.bySource.map((s) => (
              <li key={s.source}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-slate-700">{LEAD_SOURCE_LABELS[s.source]}</span>
                  <span className="tabular text-slate-500">
                    {s.converted}/{s.total} admitted
                  </span>
                </div>
                <ProgressBar value={(s.total / f.total) * 100} />
              </li>
            ))}
          </ul>
        )}
        {f && f.byCourse.length ? (
          <>
            <h3 className="mt-6 mb-3 text-sm font-semibold text-slate-900">By course</h3>
            <ul className="divide-y divide-slate-100 text-sm">
              {f.byCourse.map((c) => (
                <li key={c.courseId ?? 0} className="flex justify-between py-2">
                  <span className="text-slate-700">{c.courseName ?? 'Not decided'}</span>
                  <span className="tabular text-slate-500">
                    {c.converted}/{c.total}
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </Card>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xl font-semibold tabular text-slate-900">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  );
}

// ---------------- Create / edit ----------------

function EnquiryFormModal({
  enquiry,
  onClose,
  onSaved,
}: {
  enquiry?: EnquiryDetail;
  onClose: () => void;
  onSaved: (e: EnquiryDetail) => void;
}) {
  const lookups = useLookups();
  const [f, setF] = useState({
    studentName: enquiry?.studentName ?? '',
    parentName: enquiry?.parentName ?? '',
    phone: enquiry?.phone.replace(/^\+91/, '') ?? '',
    altPhone: enquiry?.altPhone?.replace(/^\+91/, '') ?? '',
    email: enquiry?.email ?? '',
    classLevel: enquiry?.classLevel ?? '',
    school: enquiry?.school ?? '',
    courseId: enquiry?.courseId ? String(enquiry.courseId) : '',
    source: (enquiry?.source ?? 'walk_in') as LeadSource,
    referredBy: enquiry?.referredBy ?? '',
    assignedTo: enquiry?.assignedTo ? String(enquiry.assignedTo) : '',
    nextFollowUpOn: enquiry?.nextFollowUpOn ?? todayIst(),
    notes: enquiry?.notes ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));
  const digits = f.phone.replace(/\D/g, '');
  const dupes = useQuery({
    queryKey: ['enquiries', 'check-phone', digits],
    queryFn: () =>
      api.get<{ duplicates: EnquiryDetail['duplicates'] }>(
        `/enquiries/check-phone?phone=${digits}`,
      ),
    enabled: digits.length === 10 && !enquiry,
  });
  const save = useSave({
    fn: (body: EnquiryBody) =>
      enquiry
        ? api.put<EnquiryDetail>(`/enquiries/${enquiry.id}`, body)
        : api.post<EnquiryDetail>('/enquiries', body),
    success: enquiry ? 'Enquiry updated' : 'Enquiry added',
    invalidate: [enquiriesKey],
    onDone: onSaved,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate({
      ...f,
      courseId: f.courseId ? Number(f.courseId) : null,
      assignedTo: f.assignedTo ? Number(f.assignedTo) : null,
      nextFollowUpOn: f.nextFollowUpOn || null,
    });
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={enquiry ? 'Edit enquiry' : 'New enquiry'}
      description={enquiry ? undefined : 'Only the name and mobile number are needed now.'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="enquiry-form" loading={save.isPending}>
            {enquiry ? 'Save changes' : 'Add enquiry'}
          </Button>
        </>
      }
    >
      <form id="enquiry-form" onSubmit={submit} className="space-y-5">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        {dupes.data?.duplicates.length ? (
          <Alert tone="warning" title="This number is already known">
            {dupes.data.duplicates
              .map(
                (d) =>
                  `${d.name} (${d.kind === 'student' ? 'student' : 'enquiry'}, ${d.status.replace('_', ' ')})`,
              )
              .join(', ')}
          </Alert>
        ) : null}
        <FormGrid>
          <Input
            label="Student's name"
            required
            value={f.studentName}
            onChange={set('studentName')}
            autoFocus
          />
          <Input label="Parent's name" value={f.parentName} onChange={set('parentName')} />
          <Input
            label="Mobile"
            required
            inputMode="numeric"
            prefix="+91"
            value={f.phone}
            onChange={set('phone')}
            placeholder="98765 43210"
          />
          <Input
            label="Other mobile"
            inputMode="numeric"
            prefix="+91"
            value={f.altPhone}
            onChange={set('altPhone')}
          />
          <Select
            label="Course"
            value={f.courseId}
            onChange={set('courseId')}
            placeholder="Not decided"
            options={toOptions(lookups.data?.courses)}
          />
          <Input
            label="Class"
            value={f.classLevel}
            onChange={set('classLevel')}
            placeholder="e.g. 10"
          />
          <Input label="School" value={f.school} onChange={set('school')} />
          <Input label="Email" type="email" value={f.email} onChange={set('email')} />
          <Select
            label="How they heard of us"
            value={f.source}
            onChange={set('source')}
            options={LEAD_SOURCES.map((s) => ({ value: s, label: LEAD_SOURCE_LABELS[s] }))}
          />
          {f.source === 'referral' ? (
            <Input label="Referred by" value={f.referredBy} onChange={set('referredBy')} />
          ) : (
            <div className="hidden sm:block" />
          )}
          <Select
            label="Follow-up by"
            value={f.assignedTo}
            onChange={set('assignedTo')}
            placeholder="Me"
            options={(lookups.data?.staff ?? []).map((u) => ({ value: u.id, label: u.name }))}
          />
          <Input
            label="Next follow-up"
            type="date"
            value={f.nextFollowUpOn}
            onChange={set('nextFollowUpOn')}
          />
        </FormGrid>
        <Textarea label="Notes" rows={3} value={f.notes} onChange={set('notes')} />
      </form>
    </Modal>
  );
}

// ---------------- Detail drawer ----------------

function EnquiryDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const navigate = useNavigate();
  const canAdmit = useCan('admissions.manage');
  const detail = useQuery({
    queryKey: [...enquiriesKey, 'detail', id],
    queryFn: () => api.get<EnquiryDetail>(`/enquiries/${id}`),
  });
  const [mode, setMode] = useState<'followup' | 'demo' | 'lost' | 'edit' | null>(null);
  const e = detail.data;
  const closed = e?.status === 'converted' || e?.status === 'lost';
  const reopen = useSave({
    fn: () => api.post<EnquiryDetail>(`/enquiries/${id}/reopen`),
    success: 'Enquiry reopened',
    invalidate: [enquiriesKey],
  });

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={e?.studentName ?? 'Enquiry'}
      description={
        e ? `Enquired ${formatDate(e.createdAt)} · ${LEAD_SOURCE_LABELS[e.source]}` : undefined
      }
      footer={
        e && !closed ? (
          <>
            <Button variant="ghost" onClick={() => setMode('lost')}>
              Mark lost
            </Button>
            {canAdmit ? (
              <Button
                variant="secondary"
                icon={UserPlus}
                onClick={() => navigate(`/admissions/new?enquiry=${e.id}`)}
              >
                Admit
              </Button>
            ) : null}
            <Button icon={PhoneCall} onClick={() => setMode('followup')}>
              Log follow-up
            </Button>
          </>
        ) : e?.status === 'lost' ? (
          <Button
            variant="secondary"
            loading={reopen.isPending}
            onClick={() => reopen.mutate(undefined)}
          >
            Reopen enquiry
          </Button>
        ) : undefined
      }
    >
      {!e ? (
        <div className="space-y-3">
          <Skeleton className="h-20" />
          <Skeleton className="h-40" />
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={STATUS_TONE[e.status]}>{ENQUIRY_STATUS_LABELS[e.status]}</Badge>
            {e.nextFollowUpOn ? (
              <span className="text-sm text-slate-500">
                Next follow-up <FollowUpDate date={e.nextFollowUpOn} today={todayIst()} />
              </span>
            ) : null}
            {!closed ? (
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setMode('edit')}>
                Edit
              </Button>
            ) : null}
          </div>

          {e.lostReason ? (
            <Alert tone="neutral" title="Lost">
              {e.lostReason}
            </Alert>
          ) : null}
          {e.status === 'converted' && e.studentId ? (
            <Alert tone="success" title="Admitted">
              <button
                className="font-medium underline"
                onClick={() => navigate(`/students/${e.studentId}`)}
              >
                Open the student profile
              </button>
            </Alert>
          ) : null}
          {e.duplicates.length ? (
            <Alert tone="warning" title="Same number seen before">
              {e.duplicates
                .map((d) => `${d.name} (${d.kind}, ${d.status.replace('_', ' ')})`)
                .join(', ')}
            </Alert>
          ) : null}

          <div className="grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
            <Info icon={Phone} label="Mobile">
              <a href={`tel:${e.phone}`} className="font-medium text-brand-700">
                {e.phone}
              </a>
              {' · '}
              <a
                href={`https://wa.me/${e.phone.replace('+', '')}`}
                target="_blank"
                rel="noreferrer"
                className="text-emerald-700"
              >
                WhatsApp
              </a>
            </Info>
            <Info icon={Users} label="Parent">
              {e.parentName ?? '—'}
            </Info>
            <Info icon={Target} label="Course">
              {e.courseName ?? 'Not decided'}
              {e.classLevel ? ` · Class ${e.classLevel}` : ''}
            </Info>
            <Info icon={UserPlus} label="Follow-up by">
              {e.assignedName ?? 'Unassigned'}
            </Info>
            {e.school ? (
              <Info icon={Sparkles} label="School">
                {e.school}
              </Info>
            ) : null}
            {e.referredBy ? (
              <Info icon={Sparkles} label="Referred by">
                {e.referredBy}
              </Info>
            ) : null}
          </div>
          {e.notes ? <p className="text-sm whitespace-pre-line text-slate-600">{e.notes}</p> : null}

          <section>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">Demo lectures</h3>
              {!closed ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={CalendarCheck}
                  onClick={() => setMode('demo')}
                >
                  Book a demo
                </Button>
              ) : null}
            </div>
            {e.demos.length === 0 ? (
              <p className="text-sm text-slate-500">No demo booked yet.</p>
            ) : (
              <ul className="space-y-2">
                {e.demos.map((d) => (
                  <DemoRow key={d.id} demo={d} enquiryId={e.id} />
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Follow-ups</h3>
            {e.followUps.length === 0 ? (
              <p className="text-sm text-slate-500">No calls or visits logged yet.</p>
            ) : (
              <ol className="relative space-y-4 border-l border-slate-200 pl-6">
                {e.followUps.map((fu) => {
                  const Icon = CHANNEL_ICON[fu.channel];
                  return (
                    <li key={fu.id} className="relative">
                      <span className="absolute top-0.5 -left-[35px] flex size-6 items-center justify-center rounded-full bg-white ring-1 ring-slate-200">
                        <Icon className="size-3.5 text-brand-600" />
                      </span>
                      <p className="text-sm text-slate-800">{fu.outcome}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {CHANNEL_LABEL[fu.channel]} · {fu.byName ?? 'Someone'} ·{' '}
                        {formatDateTime(fu.createdAt)}
                        {fu.nextFollowUpOn ? ` · next ${formatDate(fu.nextFollowUpOn, true)}` : ''}
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      )}

      {e && mode === 'followup' ? (
        <FollowUpModal enquiry={e} onClose={() => setMode(null)} />
      ) : null}
      {e && mode === 'demo' ? <DemoModal enquiry={e} onClose={() => setMode(null)} /> : null}
      {e && mode === 'lost' ? <LostModal enquiry={e} onClose={() => setMode(null)} /> : null}
      {e && mode === 'edit' ? (
        <EnquiryFormModal enquiry={e} onClose={() => setMode(null)} onSaved={() => setMode(null)} />
      ) : null}
    </Drawer>
  );
}

function Info({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-2.5">
      <Icon className="mt-0.5 size-4 shrink-0 text-slate-400" />
      <div className="min-w-0">
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-slate-800">{children}</p>
      </div>
    </div>
  );
}

function DemoRow({ demo, enquiryId }: { demo: EnquiryDetail['demos'][number]; enquiryId: number }) {
  const mark = useSave({
    fn: (status: 'attended' | 'no_show' | 'cancelled') => api.put(`/demos/${demo.id}`, { status }),
    invalidate: [enquiriesKey],
    success: 'Demo updated',
  });
  const tone: Record<string, Tone> = {
    booked: 'info',
    attended: 'success',
    no_show: 'danger',
    cancelled: 'neutral',
  };
  const label: Record<string, string> = {
    booked: 'Booked',
    attended: 'Attended',
    no_show: 'Did not come',
    cancelled: 'Cancelled',
  };
  return (
    <li className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-slate-800">
          {demo.subjectName} · {demo.batchName}
        </p>
        <p className="text-xs text-slate-500">
          {formatDate(demo.date)} at {formatTime(demo.startTime)}
        </p>
      </div>
      <Badge tone={tone[demo.status]}>{label[demo.status]}</Badge>
      {demo.status === 'booked' ? (
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => mark.mutate('attended')}
            data-enquiry={enquiryId}
          >
            Came
          </Button>
          <Button size="sm" variant="ghost" onClick={() => mark.mutate('no_show')}>
            No show
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Cancel demo"
            onClick={() => mark.mutate('cancelled')}
          >
            <X className="size-4" />
          </Button>
        </div>
      ) : null}
    </li>
  );
}

function FollowUpModal({ enquiry, onClose }: { enquiry: EnquiryDetail; onClose: () => void }) {
  const tomorrow = new Date(`${todayIst()}T12:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 2);
  const [f, setF] = useState({
    channel: 'call' as FollowUpChannel,
    outcome: '',
    nextFollowUpOn: tomorrow.toISOString().slice(0, 10),
    status: '' as '' | EnquiryStatus,
  });
  const save = useSave({
    fn: () =>
      api.post(`/enquiries/${enquiry.id}/follow-ups`, {
        channel: f.channel,
        outcome: f.outcome,
        nextFollowUpOn: f.nextFollowUpOn || null,
        status: f.status || undefined,
      }),
    success: 'Follow-up logged',
    invalidate: [enquiriesKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Follow-up with ${enquiry.parentName ?? enquiry.studentName}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="fu-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="fu-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <div className="flex flex-wrap gap-2">
          {FOLLOW_UP_CHANNELS.map((c) => {
            const Icon = CHANNEL_ICON[c];
            return (
              <button
                key={c}
                type="button"
                onClick={() => setF((p) => ({ ...p, channel: c }))}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm ring-1 transition',
                  f.channel === c
                    ? 'bg-brand-50 text-brand-700 ring-brand-300'
                    : 'text-slate-600 ring-slate-200 hover:bg-slate-50',
                )}
              >
                <Icon className="size-4" />
                {CHANNEL_LABEL[c]}
              </button>
            );
          })}
        </div>
        <Textarea
          label="What happened"
          required
          rows={3}
          value={f.outcome}
          onChange={(e) => setF((p) => ({ ...p, outcome: e.target.value }))}
          placeholder="e.g. Father wants to compare fees, call back on Monday"
          autoFocus
        />
        <FormGrid>
          <Input
            label="Next follow-up"
            type="date"
            value={f.nextFollowUpOn}
            onChange={(e) => setF((p) => ({ ...p, nextFollowUpOn: e.target.value }))}
          />
          <Select
            label="Move to stage"
            value={f.status}
            onChange={(e) => setF((p) => ({ ...p, status: e.target.value as EnquiryStatus }))}
            placeholder="Keep as it is"
            options={OPEN_ENQUIRY_STATUSES.map((s) => ({
              value: s,
              label: ENQUIRY_STATUS_LABELS[s],
            }))}
          />
        </FormGrid>
      </form>
    </Modal>
  );
}

function DemoModal({ enquiry, onClose }: { enquiry: EnquiryDetail; onClose: () => void }) {
  const [date, setDate] = useState(todayIst());
  const [sessionId, setSessionId] = useState<number | null>(null);
  const [notify, setNotify] = useState(true);
  const sessions = useQuery({
    queryKey: ['timetable', 'sessions', 'day', date],
    queryFn: () =>
      api.get<{ items: ClassSession[] }>(`/timetable/sessions?from=${date}&to=${date}`),
    enabled: !!date,
  });
  const upcoming = (sessions.data?.items ?? []).filter((s) => s.status === 'scheduled');
  const save = useSave({
    fn: () => api.post(`/enquiries/${enquiry.id}/demos`, { sessionId, notify }),
    success: 'Demo booked',
    invalidate: [enquiriesKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Book a demo lecture"
      description={`${enquiry.studentName} sits in on a real class.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!sessionId}
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          >
            Book demo
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <Input
          label="Day"
          type="date"
          min={todayIst()}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
            setSessionId(null);
          }}
        />
        {sessions.isLoading ? (
          <Skeleton className="h-24" />
        ) : upcoming.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="No classes that day"
            description="Try another day."
          />
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2">
            {upcoming.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setSessionId(s.id)}
                  className={cn(
                    'w-full rounded-xl border p-3 text-left transition',
                    sessionId === s.id
                      ? 'border-brand-400 bg-brand-50 ring-4 ring-brand-500/10'
                      : 'border-slate-200 hover:border-slate-300',
                  )}
                >
                  <p className="text-sm font-medium text-slate-900">
                    <span
                      className="mr-1.5 inline-block size-2 rounded-full"
                      style={{ background: s.subjectColor ?? '#94a3b8' }}
                    />
                    {s.subjectName}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatTime(s.startTime)}–{formatTime(s.endTime)} · {s.batchName}
                  </p>
                  <p className="text-xs text-slate-500">{s.teacherName}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
        <Toggle
          checked={notify}
          onChange={setNotify}
          label="Send the details on WhatsApp"
          description={`To ${enquiry.phone}`}
        />
      </div>
    </Modal>
  );
}

function LostModal({ enquiry, onClose }: { enquiry: EnquiryDetail; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const reasons = [
    'Fees too high',
    'Joined another institute',
    'Timing does not suit',
    'Too far',
    'Not reachable',
  ];
  const save = useSave({
    fn: () => api.post(`/enquiries/${enquiry.id}/lost`, { reason }),
    success: 'Marked as lost',
    invalidate: [enquiriesKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title="Why was this enquiry lost?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={!reason.trim()}
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          >
            Mark lost
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {reasons.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={cn(
                'rounded-full px-3 py-1 text-xs ring-1',
                reason === r
                  ? 'bg-slate-900 text-white ring-slate-900'
                  : 'text-slate-600 ring-slate-200',
              )}
            >
              {r}
            </button>
          ))}
        </div>
        <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Modal>
  );
}
