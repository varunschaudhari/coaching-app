import { isStaffRole, normalizeIndianMobile } from '@coaching/types';
import { useQueryClient } from '@tanstack/react-query';
import type { TileTone } from '@coaching/theme';
import {
  BarChart3,
  CalendarCheck,
  IndianRupee,
  KeyRound,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { BrandMark } from '../components/Layout';
import { InstallButton } from '../components/Pwa';
import { Alert, Button, IconTile, Input } from '../components/ui';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { useT } from '../lib/i18n';
import { meQueryKey, useSession, useSignOut } from '../lib/session';

const HIGHLIGHTS: Array<{ icon: LucideIcon; tone: TileTone; title: string; text: string }> = [
  {
    icon: CalendarCheck,
    tone: 'violet',
    title: 'Classes',
    text: 'Batches, timetable and attendance in one place',
  },
  {
    icon: IndianRupee,
    tone: 'green',
    title: 'Fees',
    text: 'UPI fees, GST receipts and automatic reminders',
  },
  {
    icon: BarChart3,
    tone: 'amber',
    title: 'Results',
    text: 'Tests, ranks and reports parents can see',
  },
];

/** The two-column sign-in layout: brand panel on the left, the form on the right. */
function AuthLayout({ children }: { children: ReactNode }) {
  const { branding, institute } = useBranding();
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative m-3 hidden overflow-hidden rounded-3xl bg-gradient-to-br from-brand-600 via-brand-700 to-brand-950 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <div className="bg-dots pointer-events-none absolute inset-0 opacity-50" aria-hidden />
        <div
          className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-brand-400/30 blur-3xl"
          aria-hidden
        />
        <div
          className="pointer-events-none absolute -bottom-32 -left-16 size-[28rem] rounded-full bg-accent-500/20 blur-3xl"
          aria-hidden
        />
        <div className="relative flex items-center gap-3">
          <BrandMark size="lg" />
          <div>
            <p className="text-lg font-semibold text-white">{branding.appName}</p>
            <p className="text-sm text-brand-200">{institute.name}</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-4xl leading-tight font-bold tracking-tight text-white">
            Run your institute from one calm, simple dashboard.
          </h2>
          <ul className="mt-8 space-y-3">
            {HIGHLIGHTS.map((h) => (
              <li
                key={h.text}
                className="flex items-center gap-4 rounded-2xl bg-white/95 p-3.5 shadow-lg shadow-brand-950/20"
              >
                <IconTile icon={h.icon} tone={h.tone} />
                <span>
                  <span className="block text-sm font-bold text-slate-900">{h.title}</span>
                  <span className="block text-sm text-slate-600">{h.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-brand-200/80">
          <ShieldCheck className="size-4" /> Accounts are added by your institute admin. Passwords
          are stored encrypted.
        </p>
      </div>

      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm rounded-3xl border border-slate-200/70 bg-white p-7 shadow-card sm:p-8">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <BrandMark />
            <p className="font-semibold">{branding.appName}</p>
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}

/**
 * Mobile number and password. Nobody signs up here: the super admin adds every account and
 * resets forgotten passwords.
 */
export function LoginPage() {
  const session = useSession();
  const queryClient = useQueryClient();
  const location = useLocation();
  const t = useT();
  const [phoneInput, setPhoneInput] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (session.data) {
    const from = (location.state as { from?: string } | null)?.from ?? '/';
    return <Navigate to={from} replace />;
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const phone = normalizeIndianMobile(phoneInput);
    if (!phone) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api.auth.login({ phone, password });
      if (!isStaffRole(res.user.role)) {
        await api.auth.logout();
        setError('This site is for institute staff. Students and parents use the mobile app.');
        return;
      }
      queryClient.setQueryData(meQueryKey, { user: res.user, permissions: res.permissions });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <h1 className="text-2xl font-bold tracking-tight">{t('auth.title')}</h1>
      <p className="mt-1.5 text-sm text-slate-500">{t('auth.subtitle')}</p>
      <form className="mt-8 space-y-5" onSubmit={onSubmit}>
        <Input
          label={t('auth.mobile')}
          type="tel"
          inputMode="tel"
          autoComplete="username"
          placeholder="98765 43210"
          prefix="+91"
          value={phoneInput}
          onChange={(e) => setPhoneInput(e.target.value)}
          required
          autoFocus
        />
        <Input
          label={t('auth.password')}
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <Alert>{error || null}</Alert>
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('auth.signIn')}
        </Button>
        <p className="flex items-start gap-2 text-xs text-slate-500">
          <KeyRound className="mt-0.5 size-3.5 shrink-0" />
          {t('auth.forgot')}
        </p>
      </form>
      <InstallButton className="mt-6 w-full" />
    </AuthLayout>
  );
}

/** Shown in place of every page after signing in with a one-time password. */
export function ChangePasswordPage() {
  const session = useSession();
  const queryClient = useQueryClient();
  const signOut = useSignOut();
  const t = useT();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (next !== again) {
      setError(t('auth.newPassword.mismatch'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const me = await api.auth.changePassword({ currentPassword: current, newPassword: next });
      queryClient.setQueryData(meQueryKey, me);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      <h1 className="text-2xl font-bold tracking-tight">{t('auth.newPassword.title')}</h1>
      <p className="mt-1.5 text-sm text-slate-500">{t('auth.newPassword.subtitle')}</p>
      {session.data ? (
        <p className="mt-4 text-sm font-medium text-slate-700">{session.data.user.name}</p>
      ) : null}
      <form className="mt-6 space-y-5" onSubmit={onSubmit}>
        <Input
          label={t('auth.password')}
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          required
          autoFocus
        />
        <Input
          label={t('auth.newPassword.new')}
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          hint={t('auth.newPassword.hint')}
          required
        />
        <Input
          label={t('auth.newPassword.confirm')}
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          required
        />
        <Alert>{error || null}</Alert>
        <Button type="submit" size="lg" className="w-full" loading={busy}>
          {t('auth.newPassword.save')}
        </Button>
        <button
          type="button"
          className="w-full text-center text-sm font-medium text-slate-500 hover:text-slate-800"
          onClick={() => void signOut()}
        >
          {t('action.signOut')}
        </button>
      </form>
    </AuthLayout>
  );
}
