import {
  formatRupees,
  type Answer,
  type CandidateAttempt,
  type CandidatePaperQuestion,
  type CandidateSession,
  type OptionKey,
  type PublicCandidate,
  type PublicScholarship,
  type ScholarshipPaymentOrder,
} from '@coaching/types';
import { ApiError } from '@coaching/api-client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Award,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GraduationCap,
  IndianRupee,
  LogOut,
  MapPin,
  Phone,
  Plus,
  ShieldCheck,
  Sparkles,
  Timer,
  Trophy,
  UserRound,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useParams } from 'react-router';
import { MathText } from '../components/MathText';
import { Alert, Badge, Button, Input, Select, Skeleton, cn, type Tone } from '../components/ui';
import { formatDate, formatTime } from '../lib/format';

const BASE = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

/** The public page talks to the API with its own short-lived token, never the staff cookie. */
async function call<T>(
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  token: string | null,
  body?: unknown,
): Promise<T> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers['x-candidate-token'] = token;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'omit',
  });
  const text = await res.text();
  const json = text ? (JSON.parse(text) as unknown) : undefined;
  if (!res.ok) {
    const err = (json as { error?: { code: string; message: string } } | undefined)?.error;
    throw new ApiError(
      res.status,
      err?.code ?? 'http_error',
      err?.message ?? 'Something went wrong',
    );
  }
  return json as T;
}

const message = (e: unknown) =>
  e instanceof Error ? e.message : 'Something went wrong. Please try again.';

function useToken(slug: string) {
  const storageKey = `scholarship:${slug}`;
  const [token, setTokenState] = useState<string | null>(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (!raw) return null;
      const { token, expiresAt } = JSON.parse(raw) as { token: string; expiresAt: string };
      return new Date(expiresAt) > new Date() ? token : null;
    } catch {
      return null;
    }
  });
  const setToken = useCallback(
    (s: { token: string; expiresAt: string } | null) => {
      if (s) sessionStorage.setItem(storageKey, JSON.stringify(s));
      else sessionStorage.removeItem(storageKey);
      setTokenState(s?.token ?? null);
    },
    [storageKey],
  );
  return [token, setToken] as const;
}

const STAGE: Record<PublicCandidate['stage'], { label: string; tone: Tone }> = {
  payment_due: { label: 'Fee due', tone: 'warning' },
  ready: { label: 'Registered', tone: 'success' },
  in_progress: { label: 'Test running', tone: 'brand' },
  submitted: { label: 'Submitted', tone: 'info' },
  absent: { label: 'Did not appear', tone: 'neutral' },
  result: { label: 'Result out', tone: 'brand' },
};

// ---------------- The page ----------------

export function PublicScholarshipPage() {
  const slug = useParams().slug ?? '';
  const [token, setToken] = useToken(slug);
  const [testing, setTesting] = useState<number | null>(null);
  const info = useQuery({
    queryKey: ['public-scholarship', slug],
    queryFn: () => call<PublicScholarship>('GET', `/public/scholarships/${slug}`, null),
    retry: false,
  });

  useEffect(() => {
    if (info.data) document.title = `${info.data.name} · ${info.data.institute.name}`;
  }, [info.data]);

  if (info.isPending)
    return (
      <Shell>
        <Skeleton className="h-72" />
      </Shell>
    );
  if (info.error || !info.data)
    return (
      <Shell>
        <div className="rounded-2xl bg-white p-10 text-center shadow-card">
          <Award className="mx-auto mb-3 size-10 text-slate-300" />
          <h1 className="text-lg font-semibold text-slate-900">This test page isn't open</h1>
          <p className="mt-1 text-sm text-slate-500">
            Check the link with the institute, or ask them when registration opens.
          </p>
        </div>
      </Shell>
    );
  const s = info.data;

  if (testing && token)
    return (
      <TestRunner
        slug={slug}
        token={token}
        candidateId={testing}
        onDone={() => setTesting(null)}
        onExpired={() => setToken(null)}
      />
    );

  return (
    <Shell institute={s.institute}>
      <Hero s={s} />
      <div className="mt-6 grid gap-6 lg:grid-cols-5">
        <div className="lg:col-span-3">
          {token ? (
            <Family
              s={s}
              slug={slug}
              token={token}
              onExpired={() => setToken(null)}
              onSignOut={() => setToken(null)}
              onStart={setTesting}
            />
          ) : (
            <SignIn slug={slug} s={s} onSignedIn={setToken} />
          )}
        </div>
        <aside className="space-y-4 lg:col-span-2">
          <Slabs s={s} />
          {s.instructions ? (
            <div className="rounded-2xl bg-white p-5 shadow-card">
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Before the test</h3>
              <p className="text-sm whitespace-pre-line text-slate-600">{s.instructions}</p>
            </div>
          ) : null}
          {s.mode === 'centre' && s.centres.length ? (
            <div className="rounded-2xl bg-white p-5 shadow-card">
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Where</h3>
              <ul className="space-y-2">
                {s.centres.map((c) => (
                  <li key={c.id} className="flex gap-2 text-sm text-slate-600">
                    <MapPin className="mt-0.5 size-4 shrink-0 text-brand-500" />
                    <span>
                      <span className="font-medium text-slate-800">{c.name}</span>
                      {c.address ? <span className="block">{c.address}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </Shell>
  );
}

function Shell({
  children,
  institute,
}: {
  children: React.ReactNode;
  institute?: PublicScholarship['institute'];
}) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-brand-50 via-slate-50 to-slate-50">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
        <div className="flex items-center gap-3">
          {institute?.logoUrl ? (
            <img src={institute.logoUrl} alt="" className="size-10 rounded-xl object-contain" />
          ) : (
            <div className="flex size-10 items-center justify-center rounded-xl bg-brand-600 text-white">
              <GraduationCap className="size-5" />
            </div>
          )}
          <span className="font-semibold text-slate-900">{institute?.name ?? ''}</span>
        </div>
        {institute?.phone ? (
          <a
            href={`tel:${institute.phone}`}
            className="flex items-center gap-1.5 text-sm text-slate-600 hover:text-brand-700"
          >
            <Phone className="size-4" />
            {institute.phone}
          </a>
        ) : null}
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-16 sm:px-6">{children}</main>
    </div>
  );
}

function Hero({ s }: { s: PublicScholarship }) {
  const best = s.slabs.reduce((m, x) => Math.max(m, x.percentOff), 0);
  return (
    <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand-700 via-brand-600 to-brand-500 p-6 text-white shadow-pop sm:p-10">
      <div className="absolute -top-16 -right-16 size-64 rounded-full bg-white/10 blur-2xl" />
      <div className="relative">
        <Badge tone="warning" className="mb-4">
          <Sparkles className="size-3" />
          {s.registrationOpen ? 'Registration open' : 'Registration closed'}
        </Badge>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{s.name}</h1>
        {s.description ? (
          <p className="mt-3 max-w-2xl text-base text-white/85">{s.description}</p>
        ) : null}
        {best ? (
          <p className="mt-5 text-lg font-semibold">
            Win up to <span className="text-amber-300">{best}% off</span> the course fee
            {s.courseNames.length ? ` for ${s.courseNames.join(', ')}` : ''}.
          </p>
        ) : null}
        <dl className="mt-6 grid gap-3 sm:grid-cols-4">
          {[
            {
              icon: CalendarDays,
              label: 'Test day',
              value: formatDate(s.testDate),
            },
            {
              icon: Clock,
              label: s.mode === 'online' ? 'Start between' : 'Starts at',
              value:
                s.mode === 'online'
                  ? `${formatTime(s.startTime)} and ${formatTime(s.endTime)}`
                  : formatTime(s.startTime),
            },
            {
              icon: Timer,
              label: 'Duration',
              value: `${s.durationMinutes} min${s.questionCount ? `, ${s.questionCount} questions` : ''}`,
            },
            {
              icon: IndianRupee,
              label: 'Test fee',
              value: s.feeTotal ? `${formatRupees(s.feeTotal)} incl. GST` : 'Free',
            },
          ].map((x) => (
            <div key={x.label} className="rounded-xl bg-white/10 p-3 ring-1 ring-white/15">
              <dt className="flex items-center gap-1.5 text-xs text-white/70">
                <x.icon className="size-3.5" />
                {x.label}
              </dt>
              <dd className="mt-1 text-sm font-semibold">{x.value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-xs text-white/70">
          {s.mode === 'online' ? 'Take it online from home. ' : 'Take it on paper at our centre. '}
          {s.classLevels.length ? `For ${s.classLevels.join(', ')}. ` : ''}
          Registration closes {formatDate(s.registrationCloses)}.
        </p>
      </div>
    </section>
  );
}

function Slabs({ s }: { s: PublicScholarship }) {
  if (!s.slabs.length) return null;
  return (
    <div className="rounded-2xl bg-white p-5 shadow-card">
      <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
        <Trophy className="size-4 text-amber-500" />
        Scholarships
      </h3>
      <ul className="space-y-2">
        {s.slabs.map((x) => (
          <li
            key={x.label}
            className="flex items-center justify-between rounded-xl bg-amber-50/60 px-3 py-2.5 ring-1 ring-amber-100"
          >
            <span className="text-sm text-slate-700">{x.label}</span>
            <span className="text-sm font-bold text-amber-700">{x.percentOff}% off</span>
          </li>
        ))}
      </ul>
      {s.discountValidUntil ? (
        <p className="mt-3 text-xs text-slate-500">
          Use the scholarship by joining before {formatDate(s.discountValidUntil)}.
        </p>
      ) : null}
    </div>
  );
}

// ---------------- Sign in with the parent's phone ----------------

function SignIn({
  slug,
  s,
  onSignedIn,
}: {
  slug: string;
  s: PublicScholarship;
  onSignedIn: (session: CandidateSession) => void;
}) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const qc = useQueryClient();
  const send = useMutation({
    mutationFn: () => call('POST', `/public/scholarships/${slug}/otp`, null, { phone }),
    onSuccess: () => setSent(true),
  });
  const verify = useMutation({
    mutationFn: () =>
      call<CandidateSession>('POST', `/public/scholarships/${slug}/session`, null, {
        phone,
        code,
      }),
    onSuccess: (session) => {
      qc.setQueryData(['candidates', slug, session.token], { candidates: session.candidates });
      onSignedIn(session);
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (sent) verify.mutate();
    else send.mutate();
  };
  return (
    <form onSubmit={submit} className="rounded-2xl bg-white p-6 shadow-card sm:p-8">
      <div className="mb-5 flex items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
          <ShieldCheck className="size-5" />
        </div>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            {s.registrationOpen ? 'Register or check results' : 'Sign in'}
          </h2>
          <p className="text-sm text-slate-500">
            Use a parent's mobile number. We send a code to confirm it.
          </p>
        </div>
      </div>
      <div className="space-y-4">
        {send.error || verify.error ? (
          <Alert tone="danger">{message(send.error ?? verify.error)}</Alert>
        ) : null}
        <Input
          label="Parent's mobile number"
          inputMode="tel"
          autoComplete="tel"
          prefix="+91"
          value={phone}
          disabled={sent}
          onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, '').slice(0, 10))}
          required
          autoFocus
        />
        {sent ? (
          <Input
            label="Code sent by SMS"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
            hint={
              <button
                type="button"
                className="text-brand-700 hover:underline"
                onClick={() => {
                  setSent(false);
                  setCode('');
                }}
              >
                Change number
              </button>
            }
            required
            autoFocus
          />
        ) : null}
        <Button
          type="submit"
          size="lg"
          className="w-full"
          loading={send.isPending || verify.isPending}
          disabled={phone.length !== 10 || (sent && code.length !== 6)}
        >
          {sent ? 'Confirm' : 'Send code'}
        </Button>
      </div>
    </form>
  );
}

// ---------------- The family's children ----------------

function Family({
  s,
  slug,
  token,
  onExpired,
  onSignOut,
  onStart,
}: {
  s: PublicScholarship;
  slug: string;
  token: string;
  onExpired: () => void;
  onSignOut: () => void;
  onStart: (id: number) => void;
}) {
  const qc = useQueryClient();
  const queryKey = ['candidates', slug, token];
  const mine = useQuery({
    queryKey,
    queryFn: () =>
      call<{ candidates: PublicCandidate[] }>('GET', `/public/scholarships/${slug}/me`, token),
    refetchInterval: 60_000,
    retry: false,
  });
  useEffect(() => {
    if (mine.error instanceof ApiError && mine.error.status === 401) onExpired();
  }, [mine.error, onExpired]);
  const [adding, setAdding] = useState(false);
  const list = mine.data?.candidates ?? [];
  const set = (candidates: PublicCandidate[]) => qc.setQueryData(queryKey, { candidates });

  if (mine.isPending) return <Skeleton className="h-64" />;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">Your children</h2>
        <button
          onClick={onSignOut}
          className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
        >
          <LogOut className="size-4" /> Sign out
        </button>
      </div>
      {list.map((c) => (
        <CandidateCard
          key={c.id}
          c={c}
          s={s}
          slug={slug}
          token={token}
          onUpdate={set}
          onStart={onStart}
        />
      ))}
      {adding || (!list.length && s.registrationOpen) ? (
        <RegisterForm
          s={s}
          slug={slug}
          token={token}
          first={!list.length}
          onCancel={list.length ? () => setAdding(false) : undefined}
          onDone={(candidates) => {
            set(candidates);
            setAdding(false);
          }}
        />
      ) : s.registrationOpen ? (
        <Button variant="secondary" icon={Plus} className="w-full" onClick={() => setAdding(true)}>
          Register another child
        </Button>
      ) : !list.length ? (
        <div className="rounded-2xl bg-white p-6 text-center text-sm text-slate-500 shadow-card">
          No children are registered with this number, and registration has closed.
        </div>
      ) : null}
    </div>
  );
}

function RegisterForm({
  s,
  slug,
  token,
  first,
  onCancel,
  onDone,
}: {
  s: PublicScholarship;
  slug: string;
  token: string;
  first: boolean;
  onCancel?: () => void;
  onDone: (candidates: PublicCandidate[]) => void;
}) {
  const [studentName, setStudentName] = useState('');
  const [parentName, setParentName] = useState('');
  const [email, setEmail] = useState('');
  const [classLevel, setClassLevel] = useState(s.classLevels.length === 1 ? s.classLevels[0]! : '');
  const [school, setSchool] = useState('');
  const [centreId, setCentreId] = useState(s.centres.length === 1 ? String(s.centres[0]!.id) : '');
  const [website, setWebsite] = useState('');
  const save = useMutation({
    mutationFn: () =>
      call<{ candidateId: number; candidates: PublicCandidate[] }>(
        'POST',
        `/public/scholarships/${slug}/candidates`,
        token,
        {
          studentName,
          parentName,
          email: email || null,
          classLevel,
          school: school || null,
          centreId: centreId ? Number(centreId) : null,
          website,
        },
      ),
    onSuccess: (r) => onDone(r.candidates),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="rounded-2xl bg-white p-6 shadow-card"
    >
      <h3 className="mb-4 flex items-center gap-2 font-semibold text-slate-900">
        <UserRound className="size-5 text-brand-600" />
        {first ? 'Register your child' : 'Register another child'}
      </h3>
      <div className="space-y-4">
        {save.error ? <Alert tone="danger">{message(save.error)}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Child's full name"
            value={studentName}
            maxLength={120}
            onChange={(e) => setStudentName(e.target.value)}
            required
            autoFocus
          />
          <Input
            label="Parent's name"
            value={parentName}
            maxLength={120}
            onChange={(e) => setParentName(e.target.value)}
            required
          />
          {s.classLevels.length ? (
            <Select
              label="Class"
              value={classLevel}
              placeholder="Pick a class"
              onChange={(e) => setClassLevel(e.target.value)}
              options={s.classLevels.map((c) => ({ value: c, label: c }))}
              required
            />
          ) : (
            <Input
              label="Class"
              value={classLevel}
              maxLength={20}
              placeholder="Class 10"
              onChange={(e) => setClassLevel(e.target.value)}
              required
            />
          )}
          <Input
            label="School"
            value={school}
            maxLength={120}
            onChange={(e) => setSchool(e.target.value)}
          />
          <Input
            label="Email (optional)"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {s.mode === 'centre' ? (
            <Select
              label="Centre"
              value={centreId}
              placeholder="Where will your child sit the test?"
              onChange={(e) => setCentreId(e.target.value)}
              options={s.centres.map((c) => ({ value: c.id, label: c.name }))}
              required
            />
          ) : null}
        </div>
        {/* Left empty by people; bots fill it in. */}
        <input
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          value={website}
          onChange={(e) => setWebsite(e.target.value)}
          className="hidden"
          aria-hidden="true"
        />
        <div className="flex gap-2">
          {onCancel ? (
            <Button type="button" variant="secondary" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
          <Button type="submit" className="flex-1" loading={save.isPending}>
            {s.feeTotal ? `Register, then pay ${formatRupees(s.feeTotal)}` : 'Register'}
          </Button>
        </div>
      </div>
    </form>
  );
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

function loadCheckout(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('The payment page could not load. Please try again.'));
    document.head.appendChild(script);
  });
}

function CandidateCard({
  c,
  s,
  slug,
  token,
  onUpdate,
  onStart,
}: {
  c: PublicCandidate;
  s: PublicScholarship;
  slug: string;
  token: string;
  onUpdate: (list: PublicCandidate[]) => void;
  onStart: (id: number) => void;
}) {
  const base = `/public/scholarships/${slug}/candidates/${c.id}`;
  const [error, setError] = useState<string | null>(null);
  const pay = useMutation({
    mutationFn: async () => {
      setError(null);
      const order = await call<ScholarshipPaymentOrder>('POST', `${base}/pay`, token);
      if (order.testMode) {
        return call<{ candidates: PublicCandidate[] }>('POST', `${base}/pay/test`, token);
      }
      await loadCheckout();
      return new Promise<{ candidates: PublicCandidate[] }>((resolve, reject) => {
        const rzp = new window.Razorpay!({
          key: order.keyId,
          amount: order.amount,
          currency: order.currency,
          order_id: order.orderId,
          name: order.name,
          description: order.description,
          prefill: order.prefill,
          handler: (r: {
            razorpay_order_id: string;
            razorpay_payment_id: string;
            razorpay_signature: string;
          }) => {
            call<{ candidates: PublicCandidate[] }>('POST', `${base}/pay/verify`, token, {
              orderId: r.razorpay_order_id,
              paymentId: r.razorpay_payment_id,
              signature: r.razorpay_signature,
            }).then(resolve, reject);
          },
          modal: { ondismiss: () => reject(new Error('Payment was not finished.')) },
        });
        rzp.open();
      });
    },
    onSuccess: (r) => onUpdate(r.candidates),
    onError: (e) => setError(message(e)),
  });

  const stage = STAGE[c.stage];
  return (
    <div className="overflow-hidden rounded-2xl bg-white shadow-card">
      <div className="flex items-start justify-between gap-3 p-5">
        <div>
          <p className="font-semibold text-slate-900">{c.studentName}</p>
          <p className="mt-0.5 text-xs text-slate-500">
            Roll no. <span className="font-mono">{c.rollNo}</span>
            {c.classLevel ? ` · ${c.classLevel}` : ''}
            {c.centreName ? ` · ${c.centreName}` : ''}
          </p>
        </div>
        <Badge tone={stage.tone} dot>
          {stage.label}
        </Badge>
      </div>
      {error ? (
        <div className="px-5 pb-3">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}

      {c.result ? (
        <ResultPanel r={c.result} />
      ) : c.stage === 'payment_due' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-amber-50/50 px-5 py-4">
          <p className="text-sm text-slate-700">
            Pay the test fee of <strong>{formatRupees(s.feeTotal)}</strong> to confirm the seat.
          </p>
          <Button icon={IndianRupee} loading={pay.isPending} onClick={() => pay.mutate()}>
            Pay now
          </Button>
        </div>
      ) : c.stage === 'ready' && s.mode === 'online' ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-brand-50/40 px-5 py-4">
          <p className="text-sm text-slate-700">
            {c.canStart
              ? `The test is open. It runs for ${s.durationMinutes} minutes once started.`
              : `Start any time between ${new Date(c.startsAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })} and ${new Date(c.closesAt).toLocaleTimeString('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' })}.`}
          </p>
          <Button disabled={!c.canStart} onClick={() => onStart(c.id)}>
            Start test
          </Button>
        </div>
      ) : c.stage === 'in_progress' ? (
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-brand-50/40 px-5 py-4">
          <p className="text-sm text-slate-700">The test is running.</p>
          <Button onClick={() => onStart(c.id)}>Continue</Button>
        </div>
      ) : c.stage === 'ready' ? (
        <p className="border-t border-slate-100 px-5 py-4 text-sm text-slate-600">
          Seat confirmed. Please reach {c.centreName ?? 'the centre'} by {formatTime(s.startTime)}{' '}
          on {formatDate(s.testDate)} with this roll number.
        </p>
      ) : c.stage === 'submitted' ? (
        <p className="flex items-center gap-2 border-t border-slate-100 px-5 py-4 text-sm text-slate-600">
          <CheckCircle2 className="size-4 text-emerald-600" />
          Answers received. Results come by SMS and WhatsApp, and show here.
        </p>
      ) : null}
      {c.feeReceiptNo ? (
        <p className="border-t border-slate-100 px-5 py-2 text-xs text-slate-400">
          Fee {formatRupees(c.feePaid)} received, receipt {c.feeReceiptNo}
        </p>
      ) : null}
    </div>
  );
}

function ResultPanel({ r }: { r: NonNullable<PublicCandidate['result']> }) {
  return (
    <div className="border-t border-slate-100 bg-gradient-to-br from-slate-50 to-white px-5 py-5">
      <div className="grid grid-cols-3 gap-3 text-center">
        <div>
          <p className="tabular text-2xl font-bold text-slate-900">
            {r.score}
            <span className="text-base font-medium text-slate-400">/{r.maxMarks}</span>
          </p>
          <p className="text-xs text-slate-500">Score ({r.scorePercent}%)</p>
        </div>
        <div>
          <p className="tabular text-2xl font-bold text-slate-900">
            #{r.rank}
            <span className="text-base font-medium text-slate-400"> of {r.outOf}</span>
          </p>
          <p className="text-xs text-slate-500">Rank</p>
        </div>
        <div>
          <p className="tabular text-2xl font-bold text-slate-900">{r.percentile}</p>
          <p className="text-xs text-slate-500">Percentile</p>
        </div>
      </div>
      {r.percentOff ? (
        <div className="mt-4 flex items-center gap-3 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-3 text-white shadow-sm">
          <Trophy className="size-6 shrink-0" />
          <div>
            <p className="font-semibold">{r.percentOff}% scholarship on the course fee</p>
            <p className="text-xs text-white/90">
              {r.slabLabel}. Visit the centre or call us to take admission.
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-4 text-center text-sm text-slate-600">
          Well done for taking the test. Talk to us about the course and batches.
        </p>
      )}
    </div>
  );
}

// ---------------- The online test ----------------

function TestRunner({
  slug,
  token,
  candidateId,
  onDone,
  onExpired,
}: {
  slug: string;
  token: string;
  candidateId: number;
  onDone: () => void;
  onExpired: () => void;
}) {
  const base = `/public/scholarships/${slug}/candidates/${candidateId}`;
  const qc = useQueryClient();
  const attempt = useQuery({
    queryKey: ['scholarship-attempt', candidateId],
    // Starting again returns the attempt already running, so this is safe after a reload.
    queryFn: () => call<CandidateAttempt>('POST', `${base}/start`, token),
    retry: false,
    refetchOnWindowFocus: false,
    staleTime: Infinity,
  });
  // Answers typed here, laid over what the server already has.
  const [edits, setEdits] = useState<Record<number, Answer>>({});
  const answers = useMemo(
    () => ({ ...(attempt.data?.answers ?? {}), ...edits }),
    [attempt.data, edits],
  );
  const [index, setIndex] = useState(0);
  const [confirming, setConfirming] = useState(false);
  const dirty = useRef<Set<number>>(new Set());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (attempt.error instanceof ApiError && attempt.error.status === 401) onExpired();
  }, [attempt.error, onExpired]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const flush = useCallback(async () => {
    const ids = [...dirty.current];
    if (!ids.length) return;
    dirty.current.clear();
    try {
      await call('PUT', `${base}/answers`, token, {
        answers: ids.map((questionId) => ({ questionId, answer: answers[questionId] ?? null })),
      });
    } catch {
      for (const id of ids) dirty.current.add(id);
    }
  }, [answers, base, token]);

  useEffect(() => {
    const t = setTimeout(() => void flush(), 1500);
    return () => clearTimeout(t);
  }, [answers, flush]);

  const submit = useMutation({
    mutationFn: async () => {
      await flush();
      return call<CandidateAttempt>('POST', `${base}/submit`, token);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['candidates', slug] });
      onDone();
    },
  });

  const endsAt = attempt.data ? new Date(attempt.data.endsAt).getTime() : 0;
  const left = Math.max(0, Math.floor((endsAt - now) / 1000));
  const finished = !!attempt.data?.submittedAt;
  useEffect(() => {
    if (attempt.data && !finished && left === 0 && !submit.isPending && !submit.isSuccess)
      submit.mutate();
  }, [left, attempt.data, finished, submit]);

  const questions = useMemo(() => attempt.data?.questions ?? [], [attempt.data]);
  const q = questions[index];
  const answered = useMemo(
    () =>
      questions.filter((x) => {
        const a = answers[x.questionId];
        return a !== undefined && a !== null && !(Array.isArray(a) && !a.length);
      }).length,
    [questions, answers],
  );

  const setAnswer = (questionId: number, answer: Answer) => {
    dirty.current.add(questionId);
    setEdits((m) => ({ ...m, [questionId]: answer }));
  };

  if (attempt.isPending)
    return (
      <Shell>
        <Skeleton className="h-96" />
      </Shell>
    );
  if (attempt.error)
    return (
      <Shell>
        <Alert tone="danger">{message(attempt.error)}</Alert>
        <Button variant="secondary" className="mt-4" icon={ChevronLeft} onClick={onDone}>
          Back
        </Button>
      </Shell>
    );
  if (finished || !q)
    return (
      <Shell>
        <div className="rounded-2xl bg-white p-10 text-center shadow-card">
          <CheckCircle2 className="mx-auto mb-3 size-12 text-emerald-500" />
          <h1 className="text-xl font-semibold text-slate-900">Test submitted</h1>
          <p className="mt-1 text-sm text-slate-500">
            Results come by SMS and WhatsApp once they are out.
          </p>
          <Button className="mt-6" onClick={onDone}>
            Done
          </Button>
        </div>
      </Shell>
    );

  const mm = String(Math.floor(left / 60)).padStart(2, '0');
  const ss = String(left % 60).padStart(2, '0');
  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="min-w-0">
            <p className="truncate font-semibold text-slate-900">{attempt.data.name}</p>
            <p className="text-xs text-slate-500">
              {answered} of {questions.length} answered
            </p>
          </div>
          <div
            className={cn(
              'tabular flex items-center gap-1.5 rounded-full px-3 py-1.5 font-mono text-sm font-semibold',
              left < 300 ? 'bg-red-50 text-red-700' : 'bg-brand-50 text-brand-700',
            )}
          >
            <Timer className="size-4" />
            {mm}:{ss}
          </div>
          <Button size="sm" onClick={() => setConfirming(true)}>
            Submit
          </Button>
        </div>
      </header>
      <main className="mx-auto grid max-w-5xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-4">
        <section className="lg:col-span-3">
          <QuestionCard
            q={q}
            answer={answers[q.questionId] ?? null}
            onAnswer={(a) => setAnswer(q.questionId, a)}
          />
          <div className="mt-4 flex justify-between">
            <Button
              variant="secondary"
              icon={ChevronLeft}
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            >
              Previous
            </Button>
            {index < questions.length - 1 ? (
              <Button onClick={() => setIndex(index + 1)}>
                Next <ChevronRight className="size-4" />
              </Button>
            ) : (
              <Button onClick={() => setConfirming(true)}>Finish</Button>
            )}
          </div>
        </section>
        <aside className="rounded-2xl bg-white p-4 shadow-card lg:self-start">
          <p className="mb-3 text-xs font-medium text-slate-500 uppercase">Questions</p>
          <div className="grid grid-cols-6 gap-2 lg:grid-cols-5">
            {questions.map((x, i) => {
              const a = answers[x.questionId];
              const done = a !== undefined && a !== null && !(Array.isArray(a) && !a.length);
              return (
                <button
                  key={x.questionId}
                  onClick={() => setIndex(i)}
                  className={cn(
                    'tabular size-9 rounded-lg text-sm font-medium transition',
                    i === index && 'ring-2 ring-brand-500 ring-offset-1',
                    done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-700',
                  )}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </aside>
      </main>
      {confirming ? (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-pop">
            <h2 className="text-lg font-semibold text-slate-900">Submit the test?</h2>
            <p className="mt-1 text-sm text-slate-600">
              {answered} of {questions.length} answered. You can't change answers after this.
            </p>
            {submit.error ? (
              <div className="mt-3">
                <Alert tone="danger">{message(submit.error)}</Alert>
              </div>
            ) : null}
            <div className="mt-5 flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setConfirming(false)}>
                Keep going
              </Button>
              <Button className="flex-1" loading={submit.isPending} onClick={() => submit.mutate()}>
                Submit
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function QuestionCard({
  q,
  answer,
  onAnswer,
}: {
  q: CandidatePaperQuestion;
  answer: Answer;
  onAnswer: (a: Answer) => void;
}) {
  const picked = Array.isArray(answer) ? answer : [];
  const toggle = (key: OptionKey) => {
    if (q.type === 'single') onAnswer(picked[0] === key ? [] : [key]);
    else onAnswer(picked.includes(key) ? picked.filter((k) => k !== key) : [...picked, key]);
  };
  return (
    <div className="rounded-2xl bg-white p-6 shadow-card">
      <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone="brand">Question {q.order}</Badge>
        <Badge>{q.subjectName}</Badge>
        <span className="text-slate-500">
          +{q.marks}
          {q.negative ? `, −${q.negative} if wrong` : ''}
          {q.type === 'multiple' ? ' · more than one may be right' : ''}
        </span>
      </div>
      <MathText text={q.text} className="text-base leading-relaxed text-slate-900" />
      {q.type === 'numeric' ? (
        <div className="mt-6 max-w-xs">
          <Input
            label="Your answer"
            type="number"
            step="any"
            inputMode="decimal"
            value={typeof answer === 'number' ? answer : ''}
            onChange={(e) => onAnswer(e.target.value === '' ? null : Number(e.target.value))}
          />
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {q.options.map((o) => {
            const on = picked.includes(o.key);
            return (
              <li key={o.key}>
                <button
                  type="button"
                  onClick={() => toggle(o.key)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-xl border p-4 text-left transition',
                    on
                      ? 'border-brand-500 bg-brand-50 ring-4 ring-brand-500/10'
                      : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center text-sm font-semibold',
                      q.type === 'single' ? 'rounded-full' : 'rounded-md',
                      on ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600',
                    )}
                  >
                    {o.key}
                  </span>
                  <MathText text={o.text} className="pt-0.5 text-slate-800" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
