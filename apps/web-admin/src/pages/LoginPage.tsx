import { formatIndianMobile, isStaffRole, normalizeIndianMobile } from '@coaching/types';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BarChart3, CalendarCheck, IndianRupee, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate, useLocation } from 'react-router';
import { BrandMark } from '../components/Layout';
import { Alert, Button, Input } from '../components/ui';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { useT } from '../lib/i18n';
import { meQueryKey, useSession } from '../lib/session';

type Step = { name: 'phone' } | { name: 'code'; phone: string };

const HIGHLIGHTS = [
  { icon: CalendarCheck, text: 'Batches, timetable and attendance in one place' },
  { icon: IndianRupee, text: 'UPI fees, GST receipts and automatic reminders' },
  { icon: BarChart3, text: 'Tests, ranks and reports parents can see' },
];

export function LoginPage() {
  const session = useSession();
  const queryClient = useQueryClient();
  const location = useLocation();
  const t = useT();
  const { branding, institute } = useBranding();
  const [step, setStep] = useState<Step>({ name: 'phone' });
  const [phoneInput, setPhoneInput] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  if (session.data) {
    const from = (location.state as { from?: string } | null)?.from ?? '/';
    return <Navigate to={from} replace />;
  }

  async function sendCode(phone: string) {
    setBusy(true);
    setError('');
    try {
      const res = await api.auth.requestOtp({ phone });
      setStep({ name: 'code', phone });
      setResendIn(res.retryAfterSeconds);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function onPhoneSubmit(e: FormEvent) {
    e.preventDefault();
    const phone = normalizeIndianMobile(phoneInput);
    if (!phone) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    await sendCode(phone);
  }

  async function onCodeSubmit(e: FormEvent) {
    e.preventDefault();
    if (step.name !== 'code') return;
    setBusy(true);
    setError('');
    try {
      const res = await api.auth.verifyOtp({ phone: step.phone, code, password });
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
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-brand-700 via-brand-800 to-brand-950 lg:flex lg:flex-col lg:justify-between lg:p-12">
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
          <h2 className="text-4xl leading-tight font-semibold tracking-tight text-white">
            Run your institute from one calm, simple dashboard.
          </h2>
          <ul className="mt-8 space-y-4">
            {HIGHLIGHTS.map((h) => (
              <li key={h.text} className="flex items-center gap-3 text-brand-100">
                <span className="rounded-lg bg-white/10 p-2 ring-1 ring-white/15">
                  <h.icon className="size-4" />
                </span>
                {h.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-brand-200/80">
          <ShieldCheck className="size-4" /> Staff sign in with a one-time code and a password.
        </p>
      </div>

      <div className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <BrandMark />
            <p className="font-semibold">{branding.appName}</p>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{t('auth.title')}</h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {step.name === 'phone'
              ? t('auth.subtitle')
              : t('auth.codeSent', { phone: formatIndianMobile(step.phone) })}
          </p>

          {step.name === 'phone' ? (
            <form className="mt-8 space-y-5" onSubmit={onPhoneSubmit}>
              <Input
                label={t('auth.mobile')}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                placeholder="98765 43210"
                prefix="+91"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                required
                autoFocus
              />
              <Alert>{error || null}</Alert>
              <Button type="submit" size="lg" className="w-full" loading={busy}>
                {t('auth.sendCode')}
              </Button>
            </form>
          ) : (
            <form className="mt-8 space-y-5" onSubmit={onCodeSubmit}>
              <Input
                label={t('auth.code')}
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                placeholder="••••••"
                className="[&_input]:text-center [&_input]:text-lg [&_input]:tracking-[0.5em]"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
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
              <Button
                type="submit"
                size="lg"
                className="w-full"
                loading={busy}
                disabled={code.length !== 6}
              >
                {t('auth.signIn')}
              </Button>
              <div className="flex items-center justify-between text-sm">
                <button
                  type="button"
                  className="inline-flex items-center gap-1 font-medium text-slate-600 hover:text-slate-900"
                  onClick={() => {
                    setStep({ name: 'phone' });
                    setCode('');
                    setError('');
                  }}
                >
                  <ArrowLeft className="size-4" /> {t('auth.changeNumber')}
                </button>
                <button
                  type="button"
                  className="font-medium text-brand-600 hover:text-brand-700 disabled:text-slate-400"
                  disabled={busy || resendIn > 0}
                  onClick={() => sendCode(step.phone)}
                >
                  {resendIn > 0 ? t('auth.resendIn', { seconds: resendIn }) : t('auth.resend')}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
