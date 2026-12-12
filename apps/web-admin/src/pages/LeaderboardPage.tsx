import {
  BADGE_DEFS,
  BADGES,
  POINT_REASON_LABELS,
  POINTS,
  addDays,
  type Leaderboard,
  type LeaderboardRow,
  type LeaderboardScope,
  type StudentEngagement,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Crown,
  EyeOff,
  Flame,
  Medal,
  RefreshCw,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  DataTable,
  Drawer,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  type Column,
} from '../components/ui';
import { cn } from '../components/ui/cn';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';

const SCOPES: ReadonlyArray<{ value: LeaderboardScope; label: string }> = [
  { value: 'batch', label: 'This batch' },
  { value: 'course', label: 'All batches of the course' },
];

const RULES: Array<{ label: string; points: string }> = [
  { label: 'Came to a class', points: `+${POINTS.attendance}` },
  { label: 'Came late', points: `+${POINTS.late}` },
  { label: 'Homework on time', points: `+${POINTS.homework_on_time}` },
  { label: 'Homework late', points: `+${POINTS.homework_late}` },
  { label: 'A day of practice', points: `+${POINTS.practice_day}` },
  { label: 'Every 7 days in a row', points: `+${POINTS.streak_bonus}` },
  { label: 'Test score', points: '1 per 5%, up to 20' },
];

const PODIUM = [
  {
    place: 1,
    height: 'h-28',
    ring: 'ring-amber-300',
    bg: 'bg-amber-50',
    icon: Crown,
    text: 'text-amber-600',
  },
  {
    place: 2,
    height: 'h-20',
    ring: 'ring-slate-300',
    bg: 'bg-slate-50',
    icon: Medal,
    text: 'text-slate-500',
  },
  {
    place: 3,
    height: 'h-14',
    ring: 'ring-orange-300',
    bg: 'bg-orange-50',
    icon: Medal,
    text: 'text-orange-600',
  },
] as const;

const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');

function Podium({ rows, onOpen }: { rows: LeaderboardRow[]; onOpen: (r: LeaderboardRow) => void }) {
  const top = rows.filter((r) => r.points > 0).slice(0, 3);
  if (!top.length)
    return (
      <EmptyState
        icon={Trophy}
        title="No points yet this week"
        description="Points come from classes, homework, practice and published tests."
      />
    );
  // Second, first, third, the way a podium stands.
  const order = [top[1], top[0], top[2]];
  return (
    <div className="grid grid-cols-3 items-end gap-3 px-2 pt-4 sm:gap-6">
      {order.map((r, i) => {
        if (!r) return <div key={i} />;
        const look = PODIUM[r.rank === 1 ? 0 : r.rank === 2 ? 1 : 2]!;
        const Icon = look.icon;
        return (
          <button
            key={r.studentId ?? `${r.rank}-${i}`}
            type="button"
            onClick={() => onOpen(r)}
            className="group flex flex-col items-center text-center"
          >
            <Icon className={cn('mb-1 size-5', look.text)} />
            <span
              className={cn(
                'flex size-14 items-center justify-center rounded-full bg-white text-base font-semibold text-slate-700 shadow-sm ring-4 transition group-hover:scale-105',
                look.ring,
              )}
            >
              {initials(r.name)}
            </span>
            <span className="mt-2 line-clamp-1 text-sm font-semibold text-slate-900">{r.name}</span>
            <span className="text-xs text-slate-500">{r.points} points</span>
            <div
              className={cn(
                'mt-3 flex w-full items-start justify-center rounded-t-xl pt-2 text-2xl font-bold',
                look.height,
                look.bg,
                look.text,
              )}
            >
              {r.rank}
            </div>
          </button>
        );
      })}
    </div>
  );
}

function StudentDrawer({ studentId, onClose }: { studentId: number | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ['engagement', 'student', studentId],
    queryFn: () => api.get<StudentEngagement>(`/students/${studentId}/engagement`),
    enabled: studentId !== null,
  });
  const e = q.data;
  return (
    <Drawer open={studentId !== null} onClose={onClose} title={e?.name ?? 'Student'} width="lg">
      {q.isLoading || !e ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-6">
          {e.hideName && (
            <Alert tone="info" title="Name hidden from classmates">
              The family asked to keep this name off the boards other students see.
            </Alert>
          )}
          <div className="grid grid-cols-2 gap-3">
            <StatCard label="This week" value={e.weekPoints} icon={Sparkles} tone="brand" />
            <StatCard label="All time" value={e.totalPoints} icon={Trophy} tone="violet" />
            <StatCard
              label="Practice streak"
              value={`${e.streak} ${e.streak === 1 ? 'day' : 'days'}`}
              hint={`Best ${e.bestStreak}`}
              icon={Flame}
              tone="warning"
            />
            <StatCard label="Badges" value={e.badges.length} icon={Award} tone="success" />
          </div>
          <div>
            <p className="mb-3 text-sm font-semibold text-slate-900">Badges</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {BADGES.map((b) => {
                const got = e.badges.find((x) => x.badge === b);
                const def = BADGE_DEFS[b];
                return (
                  <div
                    key={b}
                    className={cn(
                      'rounded-xl border p-3 text-center',
                      got
                        ? 'border-amber-200 bg-amber-50/60'
                        : 'border-slate-100 opacity-50 grayscale',
                    )}
                    title={def.description}
                  >
                    <div className="text-2xl">{def.emoji}</div>
                    <div className="mt-1 text-xs font-semibold text-slate-800">{def.label}</div>
                    <div className="text-[11px] text-slate-500">
                      {got ? formatDate(got.earnedOn) : 'Not yet'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div>
            <p className="mb-3 text-sm font-semibold text-slate-900">Recent points</p>
            {e.recent.length ? (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100">
                {e.recent.map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-800">{POINT_REASON_LABELS[r.reason]}</p>
                      <p className="truncate text-xs text-slate-500">
                        {formatDate(r.day)}
                        {r.detail ? ` · ${r.detail}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-emerald-600">
                      +{r.points}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">Nothing yet.</p>
            )}
          </div>
        </div>
      )}
    </Drawer>
  );
}

export function LeaderboardPage() {
  const lookups = useLookups();
  const canSync = useCan('settings.manage');
  const [batchId, setBatchId] = useState('');
  const [scope, setScope] = useState<LeaderboardScope>('batch');
  const [week, setWeek] = useState(todayIst());
  const [open, setOpen] = useState<number | null>(null);
  const batch = batchId || String(lookups.data?.batches[0]?.id ?? '');

  const board = useQuery({
    queryKey: ['leaderboard', batch, scope, week],
    queryFn: () =>
      api.get<Leaderboard>(`/leaderboards?batchId=${batch}&scope=${scope}&week=${week}`),
    enabled: !!batch,
  });
  const recent = useQuery({
    queryKey: ['engagement', 'badges'],
    queryFn: () =>
      api.get<{
        items: Array<{
          studentId: number;
          name: string;
          badge: keyof typeof BADGE_DEFS;
          earnedOn: string;
        }>;
      }>('/engagement/badges'),
  });
  const sync = useSave({
    fn: () => api.post<{ rows: number; badges: number }>('/engagement/sync', { full: true }),
    success: (r) =>
      `Points rebuilt${r.badges ? `, ${r.badges} new ${r.badges === 1 ? 'badge' : 'badges'}` : ''}.`,
    invalidate: [['leaderboard'], ['engagement']],
  });

  const b = board.data;
  const thisWeek = b && todayIst() >= b.week.from && todayIst() <= b.week.to;
  const leader = b?.rows[0];
  const active = b?.rows.filter((r) => r.points > 0).length ?? 0;

  const columns: Column<LeaderboardRow>[] = [
    {
      key: 'rank',
      header: '#',
      cell: (r) => (
        <span
          className={cn(
            'inline-flex size-7 items-center justify-center rounded-full text-xs font-bold',
            r.rank === 1
              ? 'bg-amber-100 text-amber-700'
              : r.rank === 2
                ? 'bg-slate-200 text-slate-700'
                : r.rank === 3
                  ? 'bg-orange-100 text-orange-700'
                  : 'bg-slate-50 text-slate-500',
          )}
        >
          {r.rank}
        </span>
      ),
      sort: (r) => r.rank,
    },
    {
      key: 'name',
      header: 'Student',
      cell: (r) => (
        <span className="flex items-center gap-2 font-medium text-slate-900">
          {r.name}
          {r.hidden && (
            <span title="Hidden from classmates">
              <EyeOff className="size-3.5 text-slate-400" />
            </span>
          )}
        </span>
      ),
      sort: (r) => r.name,
    },
    {
      key: 'badges',
      header: 'Badges',
      align: 'right',
      cell: (r) => (r.badges ? <Badge tone="warning">{r.badges}</Badge> : '—'),
      sort: (r) => r.badges,
    },
    {
      key: 'points',
      header: 'Points',
      align: 'right',
      cell: (r) => <span className="font-semibold tabular-nums">{r.points}</span>,
      sort: (r) => r.points,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Engagement"
        title="Leaderboard"
        description="Weekly points for coming to class, homework, practice and tests. Students and parents see the top 10 and their own place."
        actions={
          canSync && (
            <Button
              variant="secondary"
              icon={RefreshCw}
              loading={sync.isPending}
              onClick={() => sync.mutate(undefined)}
            >
              Rebuild points
            </Button>
          )
        }
      />

      <div className="flex flex-wrap items-end gap-3">
        <Select
          label="Batch"
          value={batch}
          onChange={(e) => setBatchId(e.target.value)}
          options={toOptions(lookups.data?.batches)}
          className="w-60"
        />
        <Tabs tabs={SCOPES} value={scope} onChange={setScope} />
        <div className="ml-auto flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
          <Button
            variant="ghost"
            size="sm"
            icon={ChevronLeft}
            aria-label="Previous week"
            onClick={() => setWeek(addDays(b?.week.from ?? week, -7))}
          />
          <span className="min-w-44 text-center text-sm font-medium text-slate-700">
            {b ? `${formatDate(b.week.from)} – ${formatDate(b.week.to)}` : '…'}
          </span>
          <Button
            variant="ghost"
            size="sm"
            icon={ChevronRight}
            aria-label="Next week"
            disabled={!!thisWeek}
            onClick={() => setWeek(addDays(b?.week.from ?? week, 7))}
          />
          {!thisWeek && (
            <Button variant="subtle" size="sm" onClick={() => setWeek(todayIst())}>
              This week
            </Button>
          )}
        </div>
      </div>

      {board.isError && (
        <Alert tone="danger" title="Couldn't load the leaderboard">
          {errorMessage(board.error)}
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Leading"
          value={leader && leader.points ? leader.name : '—'}
          hint={leader && leader.points ? `${leader.points} points` : undefined}
          icon={Crown}
          tone="warning"
        />
        <StatCard
          label="Students earning points"
          value={b ? `${active} of ${b.total}` : '—'}
          icon={Users}
          tone="brand"
        />
        <StatCard
          label="Points this week"
          value={b ? b.rows.reduce((n, r) => n + r.points, 0) : '—'}
          icon={Sparkles}
          tone="violet"
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title={b?.title ?? 'Leaderboard'} description="Tap a student to see their badges.">
            {board.isLoading ? (
              <Skeleton className="h-52" />
            ) : (
              <Podium rows={b?.rows ?? []} onOpen={(r) => r.studentId && setOpen(r.studentId)} />
            )}
          </Card>
          <Card padded={false}>
            <DataTable
              columns={columns}
              rows={b?.rows}
              rowKey={(r) => r.studentId ?? `rank-${r.rank}-${r.name}`}
              loading={board.isLoading}
              onRowClick={(r) => r.studentId && setOpen(r.studentId)}
              empty={
                <EmptyState
                  icon={Users}
                  title="No students"
                  description="Nobody is enrolled in this batch yet."
                />
              }
            />
          </Card>
        </div>
        <div className="space-y-6">
          <Card title="How points work" description="Rebuilt every night, and when the page opens.">
            <ul className="space-y-2">
              {RULES.map((r) => (
                <li key={r.label} className="flex items-center justify-between text-sm">
                  <span className="text-slate-600">{r.label}</span>
                  <span className="font-semibold text-emerald-600">{r.points}</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card title="Recent badges">
            {recent.isLoading ? (
              <Skeleton className="h-32" />
            ) : recent.data?.items.length ? (
              <ul className="space-y-3">
                {recent.data.items.map((x) => {
                  const def = BADGE_DEFS[x.badge];
                  return (
                    <li key={`${x.studentId}-${x.badge}`}>
                      <button
                        type="button"
                        onClick={() => setOpen(x.studentId)}
                        className="flex w-full items-center gap-3 text-left"
                      >
                        <span className="flex size-9 items-center justify-center rounded-xl bg-amber-50 text-lg">
                          {def.emoji}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-slate-900">
                            {x.name}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {def.label} · {formatDate(x.earnedOn)}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">No badges earned yet.</p>
            )}
          </Card>
        </div>
      </div>

      <StudentDrawer studentId={open} onClose={() => setOpen(null)} />
    </div>
  );
}
