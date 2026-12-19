import { greetingKey } from '@coaching/i18n';
import type { DashboardSummary, JobSummary } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  MessageCircleQuestion,
  Activity,
  AlertTriangle,
  ArrowRight,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  GraduationCap,
  IndianRupee,
  PhoneCall,
  TrendingDown,
  TrendingUp,
  Trophy,
  UserPlus,
  Wallet,
  BookOpen,
  CalendarCheck,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@coaching/types';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Alert, Badge, Card, EmptyState, IconTile, Skeleton, StatCard, cn } from '../components/ui';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { formatDate, formatRupees, formatTime, timeAgo, todayIst } from '../lib/format';
import { useT } from '../lib/i18n';
import { NAV } from '../lib/nav';
import { useCan, useSession } from '../lib/session';
import { useCentre } from '../lib/centre';

function QuickLinks() {
  const { data } = useSession();
  const t = useT();
  const items = NAV.flatMap((g) => g.items.map((item) => ({ item, tone: g.tone }))).filter(
    ({ item: i }) => i.to !== '/' && (!i.permission || data?.permissions.includes(i.permission)),
  );
  return (
    <Card title="Quick links" description="Everything you can open, grouped by colour">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
        {items.map(({ item, tone }) => (
          <Link
            key={item.to}
            to={item.to}
            className="group flex flex-col items-start gap-3 rounded-2xl border border-slate-200/70 bg-white p-4 transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-pop"
          >
            <IconTile icon={item.icon} tone={tone} />
            <span className="text-sm font-semibold text-slate-800">{t(item.label)}</span>
          </Link>
        ))}
      </div>
    </Card>
  );
}

function SystemHealth() {
  const jobs = useQuery({
    queryKey: ['system', 'jobs'],
    queryFn: () => api.get<JobSummary>('/system/jobs'),
    refetchInterval: 60_000,
  });
  const d = jobs.data;
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <StatCard
        label="Messages and jobs waiting"
        value={d?.pending ?? '—'}
        icon={Clock}
        tone="info"
        hint="Sent by the cron every few minutes"
      />
      <StatCard
        label="Background jobs done"
        value={d?.done ?? '—'}
        icon={CheckCircle2}
        tone="success"
        hint={d?.lastRunAt ? `Last run ${timeAgo(d.lastRunAt)}` : 'The cron has not run yet'}
      />
      <StatCard
        label="Failed jobs"
        value={d?.failed ?? '—'}
        icon={d?.failed ? AlertTriangle : Activity}
        tone={d?.failed ? 'danger' : 'brand'}
        hint={d?.recentFailures[0]?.type ?? 'Nothing failing'}
      />
    </div>
  );
}

function change(now: number, before: number): ReactNode {
  if (!before) return null;
  const pct = Math.round(((now - before) / before) * 100);
  const up = pct >= 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span
      className={cn('inline-flex items-center gap-1', up ? 'text-emerald-600' : 'text-red-600')}
    >
      <Icon className="size-3.5" />
      {up ? '+' : ''}
      {pct}% on last month
    </span>
  );
}

function monthLabel(month: string) {
  return new Date(`${month}-01T00:00:00Z`).toLocaleDateString('en-IN', {
    month: 'short',
    timeZone: 'UTC',
  });
}

function CollectionsChart({ data }: { data: Array<{ month: string; amount: number }> }) {
  const max = Math.max(...data.map((d) => d.amount), 1);
  return (
    <Card title="Collections" description="Fees received in the last six months, after refunds">
      <div className="flex h-48 items-end gap-3" role="img" aria-label="Collections by month">
        {data.map((d, i) => {
          const last = i === data.length - 1;
          return (
            <div
              key={d.month}
              className="group flex h-full flex-1 flex-col items-center justify-end gap-2"
            >
              <span className="tabular text-[11px] font-medium text-slate-500 opacity-0 transition group-hover:opacity-100">
                {formatRupees(d.amount)}
              </span>
              <div
                className={cn(
                  'w-full max-w-14 rounded-t-lg transition-all',
                  last
                    ? 'bg-gradient-to-t from-brand-700 to-brand-500'
                    : 'bg-brand-100 group-hover:bg-brand-200',
                )}
                style={{ height: `${Math.max((d.amount / max) * 100, d.amount ? 4 : 1)}%` }}
                title={`${monthLabel(d.month)}: ${formatRupees(d.amount)}`}
              />
              <span
                className={cn('text-xs', last ? 'font-semibold text-slate-800' : 'text-slate-500')}
              >
                {monthLabel(d.month)}
              </span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function TodayClasses({ classes }: { classes: DashboardSummary['classes'] }) {
  return (
    <Card
      title="Today's classes"
      description={
        classes.attendancePercent === null
          ? 'Attendance shows here once classes are marked'
          : `${classes.attendancePercent}% present in the classes marked so far`
      }
      actions={
        <Link to="/attendance" className="text-sm font-medium text-brand-700 hover:underline">
          Attendance
        </Link>
      }
      padded={false}
    >
      {classes.today.length ? (
        <ul className="divide-y divide-slate-100">
          {classes.today.map((c) => (
            <li key={c.sessionId} className="flex items-center gap-3 px-5 py-3">
              <span
                className="h-9 w-1 rounded-full"
                style={{ background: c.subjectColor ?? 'var(--color-brand-500)' }}
              />
              <div className="w-24 shrink-0">
                <p className="tabular text-sm font-medium text-slate-800">
                  {formatTime(c.startTime)}
                </p>
                <p className="tabular text-xs text-slate-500">{formatTime(c.endTime)}</p>
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900">
                  {c.subjectName} · {c.batchName}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {[c.teacherName, c.roomName].filter(Boolean).join(' · ') || 'No teacher set'}
                </p>
              </div>
              {c.status === 'cancelled' ? (
                <Badge tone="danger">Cancelled</Badge>
              ) : c.marked ? (
                <Badge tone="success" dot>
                  Marked
                </Badge>
              ) : (
                <Badge tone="neutral">Not marked</Badge>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={CalendarClock}
          title="No classes today"
          description="Enjoy the quiet day."
        />
      )}
    </Card>
  );
}

function Todo({
  to,
  icon: Icon,
  label,
  count,
  tone,
}: {
  to: string;
  icon: typeof Clock;
  label: string;
  count: number;
  tone: 'warning' | 'danger' | 'info';
}) {
  const tile = ({ warning: 'amber', danger: 'rose', info: 'sky' } as const)[tone];
  return (
    <Link
      to={to}
      className="group flex items-center gap-3 rounded-xl border border-slate-200/70 p-3 transition hover:border-brand-200 hover:bg-brand-50/40"
    >
      <IconTile icon={Icon} tone={count ? tile : 'slate'} size="sm" />
      <span className="flex-1 text-sm text-slate-700">{label}</span>
      <span
        className={cn('tabular text-lg font-semibold', count ? 'text-slate-900' : 'text-slate-300')}
      >
        {count}
      </span>
      <ArrowRight className="size-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
    </Link>
  );
}

function Academics({ d, unmarked }: { d: DashboardSummary['academics']; unmarked: number }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card title="Needs attention">
        <div className="space-y-2">
          <Todo
            to="/attendance"
            icon={CalendarClock}
            label="Past classes without attendance"
            count={unmarked}
            tone="warning"
          />
          <Todo
            to="/tests"
            icon={ClipboardList}
            label="Tests to mark or publish"
            count={d.testsToFinish}
            tone="info"
          />
          <Todo
            to="/homework"
            icon={BookOpenCheck}
            label="Homework handed in, not checked"
            count={d.homeworkToCheck}
            tone="info"
          />
          <Todo
            to="/doubts"
            icon={MessageCircleQuestion}
            label="Student doubts waiting for an answer"
            count={d.doubtsOpen}
            tone="warning"
          />
        </div>
        {d.upcomingTests.length ? (
          <div className="mt-5">
            <p className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">
              Coming tests
            </p>
            <ul className="space-y-2">
              {d.upcomingTests.map((t) => (
                <li key={t.id}>
                  <Link
                    to={`/tests/${t.id}`}
                    className="flex items-center gap-3 text-sm hover:underline"
                  >
                    <span className="w-20 shrink-0 text-slate-500">{formatDate(t.date, true)}</span>
                    <span className="truncate font-medium text-slate-800">{t.name}</span>
                    <span className="ml-auto truncate text-xs text-slate-500">{t.batches}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>
      <Card
        title="Low attendance"
        description="Students under your attendance limit in the last 30 days"
        padded={false}
      >
        {d.lowAttendance.length ? (
          <ul className="divide-y divide-slate-100">
            {d.lowAttendance.map((s) => (
              <li key={s.studentId}>
                <Link
                  to={`/students/${s.studentId}`}
                  className="flex items-center gap-3 px-5 py-2.5 hover:bg-slate-50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">
                      {s.name}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{s.batchName}</span>
                  </span>
                  <Badge tone={s.percent < 50 ? 'danger' : 'warning'}>{s.percent}%</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={CheckCircle2}
            title="Everyone is attending"
            description="No student is under the limit."
          />
        )}
      </Card>
    </div>
  );
}

function Overview() {
  const centre = useCentre();
  const q = useQuery({
    queryKey: ['dashboard', centre.centreId],
    queryFn: () => api.get<DashboardSummary>(`/dashboard?${centre.query}`),
    refetchInterval: 60_000,
  });
  if (q.isError) return <Alert tone="danger">{errorMessage(q.error)}</Alert>;
  const d = q.data;
  if (!d)
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );
  const { people, money } = d;
  return (
    <div className="space-y-6">
      {people || money ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {people ? (
            <>
              <StatCard
                label="Active students"
                value={people.activeStudents}
                icon={GraduationCap}
                tone="brand"
                hint={
                  <>
                    {people.admissionsThisMonth} admitted this month{' '}
                    {change(people.admissionsThisMonth, people.admissionsLastMonth)}
                  </>
                }
              />
              <StatCard
                label="Open enquiries"
                value={people.openEnquiries}
                icon={PhoneCall}
                tone={people.followUpsDue ? 'warning' : 'info'}
                hint={
                  people.followUpsDue
                    ? `${people.followUpsDue} follow-ups due today`
                    : 'No follow-ups due'
                }
              />
            </>
          ) : null}
          {money ? (
            <>
              <StatCard
                label="Collected this month"
                value={formatRupees(money.collectedThisMonth)}
                icon={IndianRupee}
                tone="success"
                hint={
                  <>
                    {formatRupees(money.collectedToday)} today{' '}
                    {change(money.collectedThisMonth, money.collectedLastMonth)}
                  </>
                }
              />
              <StatCard
                label="Overdue fees"
                value={formatRupees(money.overdue)}
                icon={Wallet}
                tone={money.overdue ? 'danger' : 'success'}
                hint={`${money.overdueStudents} students · ${formatRupees(money.outstanding)} still to come in total`}
              />
            </>
          ) : null}
        </div>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-2">
        {money ? <CollectionsChart data={money.byMonth} /> : null}
        <TodayClasses classes={d.classes} />
      </div>
      <Academics d={d.academics} unmarked={d.classes.unmarked} />
    </div>
  );
}

const HERO_ACTIONS: Array<{ to: string; label: string; icon: LucideIcon; permission: Permission }> =
  [
    { to: '/admissions/new', label: 'Admit a student', icon: UserPlus, permission: 'users.manage' },
    { to: '/fees', label: 'Collect fees', icon: IndianRupee, permission: 'fees.collect' },
    {
      to: '/attendance',
      label: 'Mark attendance',
      icon: CalendarCheck,
      permission: 'attendance.mark',
    },
  ];

/** The welcome banner: greeting, date and the day's most common jobs. */
function Hero({ firstName, instituteName }: { firstName: string; instituteName: string }) {
  const t = useT();
  const { data } = useSession();
  const actions = HERO_ACTIONS.filter((a) => data?.permissions.includes(a.permission));
  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-brand-700 to-brand-900 p-6 text-white shadow-soft sm:p-8">
      <div className="bg-dots pointer-events-none absolute inset-0 opacity-60" aria-hidden />
      <div
        className="pointer-events-none absolute -top-20 -right-16 size-72 rounded-full bg-brand-400/40 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-24 left-1/3 size-64 rounded-full bg-accent-500/25 blur-3xl"
        aria-hidden
      />
      <div className="relative flex flex-wrap items-center justify-between gap-6">
        <div className="max-w-xl">
          <p className="text-sm font-medium text-brand-100">{formatDate(todayIst())}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
            {t(greetingKey(new Date()), { name: firstName })}
          </h1>
          <p className="mt-2 text-sm text-brand-100">
            Here is what is happening at {instituteName} today.
          </p>
          {actions.length ? (
            <div className="mt-5 flex flex-wrap gap-2">
              {actions.map((a) => (
                <Link
                  key={a.to}
                  to={a.to}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/15 px-4 text-sm font-semibold text-white ring-1 ring-white/25 backdrop-blur transition hover:bg-white/25"
                >
                  <a.icon className="size-4" /> {a.label}
                </Link>
              ))}
            </div>
          ) : null}
        </div>
        <div className="relative hidden h-32 w-56 md:block" aria-hidden>
          <span className="absolute top-0 left-6 rotate-[-8deg] rounded-2xl bg-white p-3 shadow-xl">
            <IconTile icon={GraduationCap} tone="violet" />
          </span>
          <span className="absolute top-8 right-2 rotate-[6deg] rounded-2xl bg-white p-3 shadow-xl">
            <IconTile icon={Trophy} tone="amber" />
          </span>
          <span className="absolute bottom-0 left-20 rotate-[-2deg] rounded-2xl bg-white p-3 shadow-xl">
            <IconTile icon={BookOpen} tone="green" />
          </span>
        </div>
      </div>
    </section>
  );
}

export function DashboardPage() {
  const { data } = useSession();
  const { institute } = useBranding();
  const isOwner = useCan('settings.manage');
  if (!data) return null;
  const firstName = data.user.name.split(' ')[0] ?? data.user.name;
  const family = data.user.role === 'student' || data.user.role === 'parent';

  return (
    <div className="space-y-6">
      <Hero firstName={firstName} instituteName={institute.name} />
      {family ? null : <Overview />}
      {isOwner ? <SystemHealth /> : null}
      <QuickLinks />
    </div>
  );
}
