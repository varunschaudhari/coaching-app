import type { Permission } from '@coaching/types';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { errorMessage } from '../lib/errors';
import { useSession } from '../lib/session';
import { ErrorText } from './ui';

export function RequireAuth({
  children,
  permission,
}: {
  children: ReactNode;
  permission?: Permission;
}) {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) return <p className="p-8 text-sm text-slate-500">Loading…</p>;
  if (session.isError) {
    return (
      <div className="p-8">
        <ErrorText>{errorMessage(session.error)}</ErrorText>
      </div>
    );
  }
  if (!session.data) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (permission && !session.data.permissions.includes(permission)) {
    return <p className="text-sm text-slate-600">You do not have access to this page.</p>;
  }
  return <>{children}</>;
}
