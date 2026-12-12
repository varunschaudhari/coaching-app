import { formatIndianMobile, ROLE_LABELS } from '@coaching/types';
import { Card } from '../components/ui';
import { useSession } from '../lib/session';

export function DashboardPage() {
  const { data } = useSession();
  if (!data) return null;
  const { user, permissions } = data;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-semibold">Welcome, {user.name}</h1>
      <Card title="Your account">
        <dl className="grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
          <dt className="text-slate-500">Role</dt>
          <dd>{ROLE_LABELS[user.role]}</dd>
          <dt className="text-slate-500">Mobile</dt>
          <dd>{formatIndianMobile(user.phone)}</dd>
          <dt className="text-slate-500">Access</dt>
          <dd className="flex flex-wrap gap-1">
            {permissions.map((p) => (
              <span key={p} className="rounded bg-slate-100 px-2 py-0.5 font-mono text-xs">
                {p}
              </span>
            ))}
          </dd>
        </dl>
      </Card>
    </div>
  );
}
