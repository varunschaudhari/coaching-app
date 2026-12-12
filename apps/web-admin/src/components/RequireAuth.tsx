import type { Permission } from '@coaching/types';
import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { errorMessage } from '../lib/errors';
import { ChangePasswordPage } from '../pages/LoginPage';
import { useSession } from '../lib/session';
import { Alert, EmptyState, Spinner } from './ui';

export function FullPageSpinner() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-brand-600">
      <Spinner className="size-7" />
    </div>
  );
}

export function RequireAuth({
  children,
  permission,
}: {
  children: ReactNode;
  permission?: Permission;
}) {
  const session = useSession();
  const location = useLocation();

  if (session.isPending) return <FullPageSpinner />;
  if (session.isError) {
    return (
      <div className="mx-auto max-w-md p-8">
        <Alert title="Could not load your account">{errorMessage(session.error)}</Alert>
      </div>
    );
  }
  if (!session.data) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  // A one-time password from the admin: nothing else opens until the person picks their own.
  if (session.data.user.mustChangePassword) return <ChangePasswordPage />;
  if (permission && !session.data.permissions.includes(permission)) {
    return (
      <EmptyState
        icon={ShieldAlert}
        title="No access"
        description="Your role does not include this page. Ask your super admin if you need it."
      />
    );
  }
  return <>{children}</>;
}
