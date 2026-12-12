import { percentBand, type ReportCard } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { useState } from 'react';
import { useParams } from 'react-router';
import { Alert, Button, Input, Skeleton } from '../components/ui';
import { cn } from '../components/ui/cn';
import { api } from '../lib/api';
import { useBranding } from '../lib/branding';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime } from '../lib/format';

/** A progress report for one student over a period, laid out for A4 printing. */
export function ReportCardPage() {
  const { id } = useParams();
  const brand = useBranding();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const card = useQuery({
    queryKey: ['exams', 'report-card', Number(id), from, to],
    queryFn: () =>
      api.get<ReportCard>(`/students/${id}/report-card`, {
        from: from || undefined,
        to: to || undefined,
      }),
  });

  if (card.isError) {
    return (
      <div className="mx-auto max-w-xl p-8">
        <Alert tone="danger">{errorMessage(card.error)}</Alert>
      </div>
    );
  }
  const r = card.data;

  return (
    <div className="min-h-screen bg-slate-100 py-8 print:bg-white print:py-0">
      <div className="mx-auto mb-4 flex max-w-4xl flex-wrap items-end justify-between gap-3 px-4 print:hidden">
        <Button variant="ghost" icon={ArrowLeft} onClick={() => window.history.back()}>
          Back
        </Button>
        <div className="flex flex-wrap items-end gap-2">
          <Input
            label="From"
            type="date"
            value={from || r?.from || ''}
            onChange={(e) => setFrom(e.target.value)}
          />
          <Input
            label="To"
            type="date"
            value={to || r?.to || ''}
            onChange={(e) => setTo(e.target.value)}
          />
          <Button icon={Printer} onClick={() => window.print()} disabled={!r}>
            Print or save as PDF
          </Button>
        </div>
      </div>

      {!r ? (
        <div className="mx-auto max-w-4xl px-4">
          <Skeleton className="h-[40rem]" />
        </div>
      ) : (
        <article className="mx-auto max-w-4xl rounded-2xl bg-white p-10 text-sm text-slate-800 shadow-card print:max-w-none print:rounded-none print:p-0 print:shadow-none">
          <header className="flex items-start justify-between gap-6 border-b-2 border-brand-600 pb-5">
            <div className="flex items-center gap-4">
              {brand.branding.logoUrl ? (
                <img src={brand.branding.logoUrl} alt="" className="h-12 w-auto" />
              ) : null}
              <div>
                <h1 className="text-xl font-semibold text-slate-900">{brand.institute.name}</h1>
                <p className="text-slate-500">Progress report</p>
              </div>
            </div>
            <div className="text-right text-slate-500">
              <p>
                {formatDate(r.from)} to {formatDate(r.to)}
              </p>
            </div>
          </header>

          <section className="mt-6 grid gap-6 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Student</p>
              <p className="mt-1 text-lg font-semibold text-slate-900">{r.student.name}</p>
              <p className="text-slate-500">
                {r.student.admissionNo}
                {r.student.course ? ` · ${r.student.course}` : ''}
                {r.student.batches.length ? ` · ${r.student.batches.join(', ')}` : ''}
              </p>
            </div>
            <div className="rounded-xl bg-brand-50 p-4 text-center">
              <p className="text-xs font-medium uppercase tracking-wide text-brand-700">Overall</p>
              <p className="tabular mt-1 text-3xl font-bold text-brand-700">
                {r.overall.percent !== null ? `${r.overall.percent}%` : '—'}
              </p>
              {r.overall.percent !== null ? (
                <p className="text-xs text-brand-700/80">{percentBand(r.overall.percent)}</p>
              ) : null}
            </div>
          </section>

          <section className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Fact label="Tests taken" value={r.overall.testsTaken} />
            <Fact
              label="Tests missed"
              value={r.overall.testsMissed}
              warn={r.overall.testsMissed > 0}
            />
            <Fact label="Best rank" value={r.overall.bestRank ?? '—'} />
            <Fact
              label="Attendance"
              value={r.attendance.percent !== null ? `${r.attendance.percent}%` : '—'}
              warn={r.attendance.percent !== null && r.attendance.percent < 75}
              hint={`${r.attendance.present + r.attendance.late} of ${r.attendance.total} classes`}
            />
          </section>

          <section className="mt-8">
            <h2 className="mb-3 text-base font-semibold text-slate-900">Subjects</h2>
            {r.bySubject.length ? (
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2">Subject</th>
                    <th className="py-2 text-right">Marks</th>
                    <th className="py-2 text-right">Percent</th>
                    <th className="w-48 py-2 pl-6">Test by test</th>
                  </tr>
                </thead>
                <tbody>
                  {r.bySubject.map((s) => (
                    <tr key={s.subjectId} className="border-b border-slate-100">
                      <td className="py-2.5 font-medium">
                        <span
                          className="mr-2 inline-block size-2.5 rounded-full align-middle"
                          style={{ background: s.subjectColor ?? 'var(--color-brand-500)' }}
                        />
                        {s.subjectName}
                        {r.overall.strongest === s.subjectName ? (
                          <span className="ml-2 text-xs font-normal text-emerald-600">
                            strongest
                          </span>
                        ) : r.overall.weakest === s.subjectName ? (
                          <span className="ml-2 text-xs font-normal text-amber-600">
                            needs work
                          </span>
                        ) : null}
                      </td>
                      <td className="tabular py-2.5 text-right">
                        {s.marks} / {s.maxMarks}
                      </td>
                      <td className="tabular py-2.5 text-right font-semibold">
                        {s.percent !== null ? `${s.percent}%` : '—'}
                      </td>
                      <td className="py-2.5 pl-6">
                        <Sparkline values={s.trend} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="text-slate-500">No test results in this period.</p>
            )}
          </section>

          {r.tests.length ? (
            <section className="mt-8">
              <h2 className="mb-3 text-base font-semibold text-slate-900">Tests</h2>
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2">Date</th>
                    <th className="py-2">Test</th>
                    <th className="py-2 text-right">Score</th>
                    <th className="py-2 text-right">Percent</th>
                    <th className="py-2 text-right">Class average</th>
                    <th className="py-2 text-right">Rank</th>
                  </tr>
                </thead>
                <tbody>
                  {r.tests.map((x) => (
                    <tr key={x.testId} className="border-b border-slate-100">
                      <td className="py-2 text-slate-500">{formatDate(x.date, true)}</td>
                      <td className="py-2">{x.name}</td>
                      {x.absent ? (
                        <td colSpan={4} className="py-2 text-right text-slate-400">
                          Absent
                        </td>
                      ) : (
                        <>
                          <td className="tabular py-2 text-right">
                            {x.total} / {x.maxMarks}
                          </td>
                          <td className="tabular py-2 text-right font-medium">{x.percent}%</td>
                          <td className="tabular py-2 text-right text-slate-500">
                            {x.classAverage !== null ? `${x.classAverage}%` : '—'}
                          </td>
                          <td className="tabular py-2 text-right">
                            {x.rank ? `${x.rank} / ${x.outOf}` : '—'}
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}

          <footer className="mt-12 flex items-end justify-between text-xs text-slate-400">
            <p>Generated {formatDateTime(r.generatedAt)}</p>
            <div className="w-48 border-t border-slate-300 pt-2 text-center text-slate-500">
              Signature
            </div>
          </footer>
        </article>
      )}
    </div>
  );
}

function Fact({
  label,
  value,
  hint,
  warn,
}: {
  label: string;
  value: string | number;
  hint?: string;
  warn?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p
        className={cn(
          'tabular mt-1 text-lg font-semibold',
          warn ? 'text-amber-600' : 'text-slate-900',
        )}
      >
        {value}
      </p>
      {hint ? <p className="text-xs text-slate-400">{hint}</p> : null}
    </div>
  );
}

/** A tiny line of percentages, so a parent sees the direction at a glance. */
function Sparkline({ values }: { values: number[] }) {
  if (values.length < 2) {
    return <span className="text-xs text-slate-400">{values.length ? `${values[0]}%` : '—'}</span>;
  }
  const w = 160;
  const h = 28;
  const min = Math.min(0, ...values);
  const max = Math.max(100, ...values);
  const x = (i: number) => (i / (values.length - 1)) * (w - 6) + 3;
  const y = (v: number) => h - 3 - ((v - min) / (max - min)) * (h - 6);
  const points = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const last = values[values.length - 1]!;
  const up = last >= values[0]!;
  return (
    <svg width={w} height={h} role="img" aria-label={`Percent by test: ${values.join(', ')}`}>
      <polyline
        points={points}
        fill="none"
        strokeWidth={2}
        className={up ? 'stroke-emerald-500' : 'stroke-amber-500'}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle
        cx={x(values.length - 1)}
        cy={y(last)}
        r={3}
        className={up ? 'fill-emerald-500' : 'fill-amber-500'}
      />
    </svg>
  );
}
