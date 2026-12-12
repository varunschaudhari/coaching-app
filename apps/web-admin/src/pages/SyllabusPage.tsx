import type { SyllabusOverviewRow, SyllabusProgress, SyllabusSubject } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookMarked,
  CheckCircle2,
  ChevronDown,
  Circle,
  Clock,
  GaugeCircle,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  Skeleton,
  StatCard,
  cn,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import { useSave } from '../lib/hooks';
import { useCan } from '../lib/session';

const syllabusKey = ['syllabus'] as const;

/** Ahead, on track or behind, comparing topics covered with how far through the batch we are. */
function pace(percent: number, timePercent: number | null) {
  if (timePercent === null) return null;
  const gap = percent - timePercent;
  if (gap >= 5) return { label: 'Ahead', tone: 'success' as const };
  if (gap >= -10) return { label: 'On track', tone: 'info' as const };
  return { label: `${Math.round(-gap)}% behind`, tone: 'warning' as const };
}

/** A progress bar with a marker for where the batch should be by now. */
function PaceBar({ percent, timePercent }: { percent: number; timePercent: number | null }) {
  const p = pace(percent, timePercent);
  return (
    <div className="relative">
      <ProgressBar
        value={percent}
        tone={p?.tone === 'warning' ? 'warning' : percent >= 100 ? 'success' : 'brand'}
      />
      {timePercent !== null ? (
        <span
          className="absolute -top-1 h-4 w-0.5 rounded bg-slate-700"
          style={{ left: `${Math.min(100, timePercent)}%` }}
          title={`${timePercent}% of the batch's time has passed`}
        />
      ) : null}
    </div>
  );
}

export function SyllabusPage() {
  const navigate = useNavigate();
  const res = useQuery({
    queryKey: [...syllabusKey, 'overview'],
    queryFn: () => api.get<{ items: SyllabusOverviewRow[] }>('/syllabus'),
  });
  const rows = res.data?.items ?? [];
  const behind = rows.filter((r) => pace(r.percent, r.timePercent)?.tone === 'warning').length;
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.percent, 0) / rows.length) : 0;

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Syllabus progress"
        description="Topics covered in each batch, from classes marked complete and topics ticked by hand. The dark line shows where a batch should be by now."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Batches" value={rows.length} icon={BookMarked} tone="brand" />
        <StatCard label="Average covered" value={`${avg}%`} icon={GaugeCircle} tone="info" />
        <StatCard
          label="Behind schedule"
          value={behind}
          icon={Clock}
          tone={behind ? 'warning' : 'success'}
          hint={behind ? 'More than 10% behind the calendar' : 'Every batch is on track'}
        />
      </div>
      {res.isError ? <Alert tone="danger">{errorMessage(res.error)}</Alert> : null}
      {res.isPending ? (
        <Skeleton className="h-64" />
      ) : !rows.length ? (
        <Card>
          <EmptyState
            icon={BookMarked}
            title="No batches yet"
            description="Once batches have chapters and topics, their progress shows here."
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {rows.map((r) => {
            const p = pace(r.percent, r.timePercent);
            return (
              <button
                key={r.batchId}
                type="button"
                onClick={() => void navigate(`/syllabus/${r.batchId}`)}
                className="rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-card transition hover:border-brand-200 hover:shadow-pop"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{r.batchName}</p>
                    <p className="text-xs text-slate-500">
                      {r.timePercent === null
                        ? 'No dates set'
                        : `${r.timePercent}% of the batch's time has passed`}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular text-2xl font-semibold text-slate-900">{r.percent}%</p>
                    {p ? <Badge tone={p.tone}>{p.label}</Badge> : null}
                  </div>
                </div>
                <div className="mt-4">
                  <PaceBar percent={r.percent} timePercent={r.timePercent} />
                </div>
                <div className="mt-4 space-y-2">
                  {r.subjects.map((s) => (
                    <div key={s.subjectId} className="flex items-center gap-3 text-sm">
                      <span
                        className="size-2.5 shrink-0 rounded-full"
                        style={{ background: s.subjectColor ?? '#94a3b8' }}
                      />
                      <span className="w-28 truncate text-slate-600">{s.subjectName}</span>
                      <ProgressBar value={s.percent} className="h-1.5" />
                      <span className="tabular w-10 text-right text-xs text-slate-500">
                        {s.percent}%
                      </span>
                    </div>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}

function SubjectCard({
  s,
  batchId,
  timePercent,
  canMark,
}: {
  s: SyllabusSubject;
  batchId: number;
  timePercent: number | null;
  canMark: boolean;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const mark = useSave({
    fn: (v: { topicIds: number[]; covered: boolean }) =>
      api.post<{ kept: number[] }>('/syllabus/mark', { batchId, ...v }),
    success: (r) =>
      r.kept.length
        ? 'Saved. Topics taught in a class stay covered; change the class to undo them.'
        : 'Syllabus updated',
    invalidate: [syllabusKey],
  });
  const p = pace(s.percent, timePercent);

  return (
    <Card
      title={
        <span className="inline-flex items-center gap-2">
          <span
            className="size-3 rounded-full"
            style={{ background: s.subjectColor ?? '#94a3b8' }}
          />
          {s.subjectName}
        </span>
      }
      description={[
        s.teacherName ?? 'No teacher',
        `${s.hoursTaken} of ${s.hoursPlanned || '?'} hours`,
        s.lastTaught ? `last class ${formatDate(s.lastTaught, true)}` : 'no classes yet',
      ].join(' · ')}
      actions={
        <div className="text-right">
          <p className="tabular text-lg font-semibold text-slate-900">{s.percent}%</p>
          {p ? <Badge tone={p.tone}>{p.label}</Badge> : null}
        </div>
      }
    >
      <PaceBar percent={s.percent} timePercent={timePercent} />
      <p className="mt-2 text-xs text-slate-500">
        {s.topicsCovered} of {s.topicsTotal} topics covered
      </p>
      <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200">
        {s.chapters.map((c) => {
          const expanded = open === c.id;
          const all = c.topics.map((t) => t.id);
          return (
            <div key={c.id}>
              <button
                type="button"
                onClick={() => setOpen(expanded ? null : c.id)}
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
              >
                <ChevronDown
                  className={cn('size-4 text-slate-400 transition', expanded ? '' : '-rotate-90')}
                />
                <span className="flex-1 text-sm font-medium text-slate-800">{c.name}</span>
                <span className="tabular text-xs text-slate-500">
                  {c.covered}/{c.total}
                </span>
                <span className="w-20">
                  <ProgressBar
                    value={c.total ? (c.covered / c.total) * 100 : 0}
                    tone={c.total && c.covered === c.total ? 'success' : 'brand'}
                    className="h-1.5"
                  />
                </span>
              </button>
              {expanded ? (
                <div className="space-y-1 bg-slate-50/60 px-4 pt-1 pb-3">
                  {c.topics.map((t) => {
                    const done = t.coveredOn !== null;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        disabled={!canMark || mark.isPending}
                        onClick={() => mark.mutate({ topicIds: [t.id], covered: !done })}
                        className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-white disabled:cursor-default"
                      >
                        {done ? (
                          <CheckCircle2 className="size-4 text-emerald-500" />
                        ) : (
                          <Circle className="size-4 text-slate-300" />
                        )}
                        <span className={cn('flex-1', done ? 'text-slate-800' : 'text-slate-500')}>
                          {t.name}
                        </span>
                        {done ? (
                          <span className="text-xs text-slate-400">
                            {formatDate(t.coveredOn, true)}
                            {t.classes
                              ? ` · ${t.classes} ${t.classes === 1 ? 'class' : 'classes'}`
                              : ' · ticked'}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                  {canMark && c.topics.length ? (
                    <div className="flex gap-3 pt-1 pl-2 text-xs">
                      <button
                        type="button"
                        className="font-medium text-brand-700 hover:underline"
                        onClick={() => mark.mutate({ topicIds: all, covered: true })}
                      >
                        Mark chapter covered
                      </button>
                      <button
                        type="button"
                        className="text-slate-500 hover:underline"
                        onClick={() => mark.mutate({ topicIds: all, covered: false })}
                      >
                        Clear ticks
                      </button>
                    </div>
                  ) : null}
                  {!c.topics.length ? (
                    <p className="px-2 py-1 text-xs text-slate-400">No topics in this chapter.</p>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
        {!s.chapters.length ? (
          <p className="px-4 py-3 text-sm text-slate-500">
            Add chapters and topics for this subject under Courses &amp; subjects.
          </p>
        ) : null}
      </div>
      {mark.error ? (
        <div className="mt-3">
          <Alert tone="danger">{errorMessage(mark.error)}</Alert>
        </div>
      ) : null}
    </Card>
  );
}

export function BatchSyllabusPage() {
  const { batchId } = useParams();
  const navigate = useNavigate();
  const canMark = useCan('attendance.mark');
  const res = useQuery({
    queryKey: [...syllabusKey, 'batch', batchId],
    queryFn: () => api.get<SyllabusProgress>(`/batches/${batchId}/syllabus`),
  });
  if (res.isError) return <Alert tone="danger">{errorMessage(res.error)}</Alert>;
  const d = res.data;
  if (!d) return <Skeleton className="h-96" />;
  const total = d.subjects.reduce((n, s) => n + s.topicsTotal, 0);
  const covered = d.subjects.reduce((n, s) => n + s.topicsCovered, 0);
  const percent = total ? Math.round((covered / total) * 100) : 0;

  return (
    <>
      <button
        type="button"
        onClick={() => void navigate('/syllabus')}
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="size-4" /> All batches
      </button>
      <PageHeader
        eyebrow={d.batch.courseName}
        title={d.batch.name}
        description={`${formatDate(d.batch.startsOn)} to ${formatDate(d.batch.endsOn)}. Tick topics taught outside a marked class; topics from completed classes are covered on their own.`}
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Topics covered"
          value={`${percent}%`}
          icon={GaugeCircle}
          tone="brand"
          hint={`${covered} of ${total}`}
        />
        <StatCard
          label="Time passed"
          value={d.timePercent === null ? '—' : `${d.timePercent}%`}
          icon={Clock}
          tone="info"
        />
        <StatCard
          label="Hours taught"
          value={d.subjects.reduce((n, s) => n + s.hoursTaken, 0)}
          icon={BookMarked}
          tone="violet"
          hint={`of ${d.subjects.reduce((n, s) => n + s.hoursPlanned, 0)} planned`}
        />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        {d.subjects.map((s) => (
          <SubjectCard
            key={s.subjectId}
            s={s}
            batchId={d.batch.id}
            timePercent={d.timePercent}
            canMark={canMark}
          />
        ))}
      </div>
    </>
  );
}
