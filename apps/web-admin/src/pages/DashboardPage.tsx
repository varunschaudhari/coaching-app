import { greetingKey } from '@coaching/i18n';
import type { JobSummary } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, Clock } from 'lucide-react';
import { Link } from 'react-router';
import { Card, PageHeader, StatCard } from '../components/ui';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { formatDate, timeAgo, todayIst } from '../lib/format';
import { useT } from '../lib/i18n';
import { NAV } from '../lib/nav';
import { useCan, useSession } from '../lib/session';

function QuickLinks() {
  const { data } = useSession();
  const t = useT();
  const items = NAV.flatMap((g) => g.items).filter(
    (i) => i.to !== '/' && (!i.permission || data?.permissions.includes(i.permission)),
  );
  return (
    <Card title="Quick links">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className="group flex items-center gap-3 rounded-xl border border-slate-200 p-3.5 transition hover:border-brand-200 hover:bg-brand-50/40"
          >
            <span className="rounded-lg bg-slate-100 p-2 text-slate-600 transition group-hover:bg-brand-100 group-hover:text-brand-700">
              <item.icon className="size-4" />
            </span>
            <span className="text-sm font-medium text-slate-800">{t(item.label)}</span>
            <ArrowRight className="ml-auto size-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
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

export function DashboardPage() {
  const { data } = useSession();
  const t = useT();
  const { institute } = useBranding();
  const isOwner = useCan('settings.manage');
  if (!data) return null;
  const firstName = data.user.name.split(' ')[0] ?? data.user.name;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={formatDate(todayIst())}
        title={t(greetingKey(new Date()), { name: firstName })}
        description={`Here is what is happening at ${institute.name} today.`}
      />
      {isOwner ? <SystemHealth /> : null}
      <QuickLinks />
    </div>
  );
}
