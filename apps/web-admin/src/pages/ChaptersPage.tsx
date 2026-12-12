import { WEAK_BELOW_PERCENT, WEAK_MIN_ATTEMPTS, type BatchChapters } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Target, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import {
  Alert,
  Badge,
  Card,
  EmptyState,
  PageHeader,
  ProgressBar,
  Select,
  Skeleton,
  StatCard,
  Toolbar,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { toOptions, useLookups } from '../lib/hooks';

function tone(accuracy: number | null) {
  if (accuracy === null) return 'brand' as const;
  if (accuracy >= 75) return 'success' as const;
  if (accuracy >= WEAK_BELOW_PERCENT) return 'warning' as const;
  return 'danger' as const;
}

/**
 * How a batch does chapter by chapter, from online tests and practice in the apps, and who
 * is weak where. Teachers use it to plan revision; students see their own weak chapters.
 */
export function ChaptersPage() {
  const lookups = useLookups();
  const [batchId, setBatchId] = useState('');
  const batches = lookups.data?.batches ?? [];
  const active = batchId || (batches[0] ? String(batches[0].id) : '');
  const q = useQuery({
    queryKey: ['exams', 'chapters', active],
    queryFn: () => api.get<BatchChapters>(`/batches/${active}/chapters`),
    enabled: !!active,
  });
  const rows = q.data?.rows ?? [];
  const judged = rows.filter((r) => r.attempted >= WEAK_MIN_ATTEMPTS);
  const weak = judged.filter((r) => r.weak);
  const best = judged.slice().sort((a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0))[0];
  const subjects = [...new Set(rows.map((r) => r.subjectName))];

  return (
    <>
      <PageHeader
        eyebrow="Insights"
        title="Chapter analysis"
        description={`Accuracy by chapter from online tests and practice in the app. A chapter is weak under ${WEAK_BELOW_PERCENT}% once there are at least ${WEAK_MIN_ATTEMPTS} answers.`}
      />
      <Toolbar>
        <Select
          aria-label="Batch"
          value={active}
          onChange={(e) => setBatchId(e.target.value)}
          options={toOptions(batches)}
        />
      </Toolbar>
      {q.isError ? <Alert tone="danger">{errorMessage(q.error)}</Alert> : null}
      {q.isPending && active ? (
        <Skeleton className="h-96" />
      ) : !rows.length ? (
        <Card>
          <EmptyState
            icon={Target}
            title="No answers to look at yet"
            description="Once students take online tests or practise in the app, each chapter's accuracy shows here."
          />
        </Card>
      ) : (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Chapters with answers"
              value={rows.length}
              icon={Target}
              tone="brand"
            />
            <StatCard
              label="Weak chapters"
              value={weak.length}
              icon={TrendingDown}
              tone={weak.length ? 'danger' : 'success'}
            />
            <StatCard
              label="Strongest chapter"
              value={best ? `${best.accuracy}%` : '—'}
              hint={best?.chapterName}
              icon={TrendingUp}
              tone="success"
            />
          </div>
          <div className="space-y-6">
            {subjects.map((subject) => (
              <Card key={subject} title={subject} padded={false}>
                <ul className="divide-y divide-slate-100">
                  {rows
                    .filter((r) => r.subjectName === subject)
                    .map((r) => (
                      <li
                        key={`${r.subjectId}:${r.chapterId}`}
                        className="grid gap-3 px-5 py-3.5 md:grid-cols-[14rem_1fr_1fr] md:items-center"
                      >
                        <div>
                          <p className="font-medium text-slate-900">{r.chapterName}</p>
                          <p className="text-xs text-slate-500">
                            {r.correct} of {r.attempted} right · {r.students}{' '}
                            {r.students === 1 ? 'student' : 'students'}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <ProgressBar value={r.accuracy ?? 0} tone={tone(r.accuracy)} />
                          <span className="w-12 shrink-0 text-right text-sm font-semibold tabular text-slate-800">
                            {r.accuracy === null ? '—' : `${r.accuracy}%`}
                          </span>
                          {r.weak ? <Badge tone="danger">Weak</Badge> : null}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {r.weakStudents.slice(0, 6).map((s) => (
                            <Link
                              key={s.id}
                              to={`/students/${s.id}`}
                              className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-700 hover:bg-red-100"
                            >
                              {s.name} · {s.accuracy}%
                            </Link>
                          ))}
                          {r.weakStudents.length > 6 ? (
                            <span className="text-xs text-slate-500">
                              and {r.weakStudents.length - 6} more
                            </span>
                          ) : null}
                        </div>
                      </li>
                    ))}
                </ul>
              </Card>
            ))}
          </div>
        </>
      )}
    </>
  );
}
