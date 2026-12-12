import type { StudentTestResult } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, FileText } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import { Badge, ButtonLink, Card, EmptyState, Skeleton } from './ui';

// Kept apart from components/exams so the student profile doesn't load the maths renderer.
/** Published test results on a student's profile, with a link to the report card. */
export function StudentTestsCard({ studentId }: { studentId: number }) {
  const q = useQuery({
    queryKey: ['exams', 'student', studentId],
    queryFn: () => api.get<{ items: StudentTestResult[] }>(`/students/${studentId}/tests`),
  });
  const items = q.data?.items ?? [];
  return (
    <Card
      title="Test results"
      padded={false}
      actions={
        <ButtonLink to={`/report-cards/${studentId}`} variant="secondary" size="sm" icon={FileText}>
          Report card
        </ButtonLink>
      }
    >
      {q.isPending ? (
        <div className="p-5">
          <Skeleton className="h-24" />
        </div>
      ) : !items.length ? (
        <EmptyState
          icon={ClipboardList}
          title="No results yet"
          description="Results appear here once a test's results are out."
        />
      ) : (
        <ul className="divide-y divide-slate-100">
          {items.slice(0, 8).map((r) => (
            <li key={r.testId} className="flex items-center justify-between gap-4 px-5 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-800">{r.name}</p>
                <p className="text-xs text-slate-500">
                  {formatDate(r.date, true)}
                  {r.classAverage !== null ? ` · class average ${r.classAverage}%` : ''}
                </p>
              </div>
              {r.absent ? (
                <Badge tone="neutral">Absent</Badge>
              ) : (
                <div className="text-right">
                  <p className="text-sm font-semibold text-slate-900 tabular-nums">
                    {r.total}/{r.maxMarks}
                  </p>
                  <p className="text-xs text-slate-500">
                    {r.percent}%{r.rank ? ` · rank ${r.rank} of ${r.outOf}` : ''}
                  </p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
