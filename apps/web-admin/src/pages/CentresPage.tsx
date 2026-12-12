import {
  monthLabel,
  shareOf,
  type CentreFigures,
  type CentreOverview,
  type CentreOverviewRow,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { Building2, CalendarCheck, IndianRupee, Inbox, TriangleAlert, Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  Alert,
  Badge,
  Card,
  DataTable,
  EmptyState,
  Input,
  PageHeader,
  ProgressBar,
  StatCard,
  type Column,
} from '../components/ui';
import { api } from '../lib/api';
import { setCentre } from '../lib/centre';
import { formatRupees, todayIst } from '../lib/format';

const pct = (v: number | null) => (v === null ? 'No marks' : `${v}%`);

function attendanceTone(v: number | null) {
  if (v === null) return 'neutral' as const;
  if (v >= 85) return 'success' as const;
  if (v >= 75) return 'warning' as const;
  return 'danger' as const;
}

/** Every centre's month side by side, so the owner can see where to look. */
export function CentresPage() {
  const [month, setMonth] = useState(todayIst().slice(0, 7));
  const q = useQuery({
    queryKey: ['centres', 'overview', month],
    queryFn: () => api.get<CentreOverview>('/centres/overview', { month }),
    placeholderData: (prev) => prev,
  });
  const data = q.data;
  const totals: CentreFigures | undefined = data?.totals;
  const rows = data?.rows ?? [];

  const columns: Column<CentreOverviewRow>[] = [
    {
      key: 'name',
      header: 'Centre',
      sort: (r) => r.name.toLowerCase(),
      cell: (r) => (
        <div className="flex items-center gap-3">
          <span className="inline-flex size-9 items-center justify-center rounded-xl bg-brand-50 text-xs font-bold text-brand-700">
            {r.code.slice(0, 3)}
          </span>
          <div>
            <p className="font-medium text-slate-900">{r.name}</p>
            <p className="text-xs text-slate-500">
              {r.activeBatches} active batch{r.activeBatches === 1 ? '' : 'es'}
              {r.isActive ? '' : ' · closed'}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'students',
      header: 'Students',
      align: 'right',
      sort: (r) => r.activeStudents,
      cell: (r) => (
        <div>
          <p className="font-semibold text-slate-900 tabular-nums">{r.activeStudents}</p>
          <p className="text-xs text-slate-500">+{r.newAdmissions} joined</p>
        </div>
      ),
    },
    {
      key: 'enquiries',
      header: 'Open enquiries',
      align: 'right',
      sort: (r) => r.openEnquiries,
      cell: (r) => (
        <div>
          <p className="font-semibold text-slate-900 tabular-nums">{r.openEnquiries}</p>
          <p className="text-xs text-slate-500">{r.newEnquiries} new</p>
        </div>
      ),
    },
    {
      key: 'collected',
      header: 'Collected',
      align: 'right',
      sort: (r) => r.collected,
      cell: (r) => (
        <div className="min-w-32">
          <p className="font-semibold text-slate-900 tabular-nums">{formatRupees(r.collected)}</p>
          <ProgressBar value={shareOf(r.collected, totals?.collected ?? 0)} />
        </div>
      ),
    },
    {
      key: 'overdue',
      header: 'Overdue',
      align: 'right',
      sort: (r) => r.overdue,
      cell: (r) => (
        <div>
          <p
            className={
              r.overdue ? 'font-semibold text-rose-700 tabular-nums' : 'text-slate-500 tabular-nums'
            }
          >
            {formatRupees(r.overdue)}
          </p>
          <p className="text-xs text-slate-500">of {formatRupees(r.outstanding)} to come</p>
        </div>
      ),
    },
    {
      key: 'attendance',
      header: 'Attendance',
      align: 'right',
      sort: (r) => r.attendancePercent ?? -1,
      cell: (r) => (
        <Badge tone={attendanceTone(r.attendancePercent)}>{pct(r.attendancePercent)}</Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Centres"
        description="Each centre's month side by side. Pick a row to see that centre across the app."
        actions={
          <div className="w-44">
            <Input
              type="month"
              value={month}
              max={todayIst().slice(0, 7)}
              onChange={(e) => e.target.value && setMonth(e.target.value)}
              aria-label="Month"
            />
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active students"
          value={totals?.activeStudents ?? '–'}
          icon={Users}
          hint={totals ? `${totals.newAdmissions} joined in ${monthLabel(month)}` : undefined}
        />
        <StatCard
          label={`Collected, ${monthLabel(month)}`}
          value={totals ? formatRupees(totals.collected) : '–'}
          icon={IndianRupee}
          tone="success"
          hint="After refunds"
        />
        <StatCard
          label="Overdue fees"
          value={totals ? formatRupees(totals.overdue) : '–'}
          icon={TriangleAlert}
          tone="danger"
          hint={totals ? `${formatRupees(totals.outstanding)} still to come in all` : undefined}
        />
        <StatCard
          label="Attendance"
          value={totals ? pct(totals.attendancePercent) : '–'}
          icon={CalendarCheck}
          tone="info"
          hint={totals ? `${totals.openEnquiries} open enquiries` : undefined}
        />
      </div>

      {rows.length === 1 && !q.isPending ? (
        <Alert tone="info" title="One centre so far">
          Add a branch under{' '}
          <Link to="/academics?tab=centres">Academics → Centres &amp; rooms</Link> to compare
          centres here and tie front-desk staff to the centre they work at.
        </Alert>
      ) : null}

      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.centreId}
          loading={q.isPending}
          onRowClick={(r) => {
            setCentre(r.centreId);
            toast.success(`Showing ${r.name} across the app. Switch back from the top bar.`);
          }}
          empty={
            <EmptyState
              icon={Building2}
              title="No centres yet"
              description="Add your first centre under Academics."
            />
          }
        />
      </Card>
      {totals && totals.openEnquiries > rows.reduce((n, r) => n + r.openEnquiries, 0) ? (
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Inbox className="size-3.5" /> Enquiries with no centre yet count in the total only.
        </p>
      ) : null}
    </div>
  );
}
