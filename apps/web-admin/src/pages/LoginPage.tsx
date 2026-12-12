import { formatIndianMobile, isStaffRole, normalizeIndianMobile } from '@coaching/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router';
import { Button, Card, ErrorText, Field, TextButton } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { meQueryKey, useSession } from '../lib/session';

type Step = { name: 'phone' } | { name: 'code'; phone: string };

export function LoginPage() {
  const session = useSession();
  const queryClient = useQueryClient();
  const [step, setStep] = useState<Step>({ name: 'phone' });
  const [phoneInput, setPhoneInput] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  if (session.data) return <Navigate to="/" replace />;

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
    <main className="mx-auto mt-24 max-w-sm px-4">
      <h1 className="mb-6 text-center text-2xl font-semibold">Coaching Admin</h1>
      <Card>
        {step.name === 'phone' ? (
          <form className="space-y-4" onSubmit={onPhoneSubmit}>
            <Field
              label="Mobile number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="98765 43210"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              required
              autoFocus
            />
            <ErrorText>{error}</ErrorText>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Sending…' : 'Send code'}
            </Button>
          </form>
        ) : (
          <form className="space-y-4" onSubmit={onCodeSubmit}>
            <p className="text-sm text-slate-600">
              If {formatIndianMobile(step.phone)} has an account, a 6-digit code is on its way.
            </p>
            <Field
              label="Code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              required
              autoFocus
            />
            <Field
              label="Password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
            <ErrorText>{error}</ErrorText>
            <Button type="submit" className="w-full" disabled={busy || code.length !== 6}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
            <div className="flex justify-between">
              <TextButton
                type="button"
                onClick={() => {
                  setStep({ name: 'phone' });
                  setCode('');
                  setError('');
                }}
              >
                Change number
              </TextButton>
              <TextButton
                type="button"
                disabled={busy || resendIn > 0}
                onClick={() => sendCode(step.phone)}
              >
                {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
              </TextButton>
            </div>
          </form>
        )}
      </Card>
    </main>
  );
}
