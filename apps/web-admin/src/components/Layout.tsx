import { ROLE_LABELS } from '@coaching/types';
import { NavLink, Outlet, useNavigate } from 'react-router';
import { useCan, useSession, useSignOut } from '../lib/session';
import { TextButton } from './ui';

export function Layout() {
  const { data } = useSession();
  const canSeeUsers = useCan('users.read');
  const signOut = useSignOut();
  const navigate = useNavigate();

  const link = ({ isActive }: { isActive: boolean }) =>
    `rounded-md px-3 py-2 text-sm font-medium ${isActive ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-100'}`;

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <span className="font-semibold">Coaching Admin</span>
          <nav className="flex gap-1">
            <NavLink to="/" end className={link}>
              Home
            </NavLink>
            {canSeeUsers ? (
              <NavLink to="/users" className={link}>
                Users
              </NavLink>
            ) : null}
          </nav>
          <div className="ml-auto flex items-center gap-3 text-sm text-slate-600">
            {data ? (
              <span>
                {data.user.name} · {ROLE_LABELS[data.user.role]}
              </span>
            ) : null}
            <TextButton
              onClick={async () => {
                await signOut();
                navigate('/login', { replace: true });
              }}
            >
              Sign out
            </TextButton>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
