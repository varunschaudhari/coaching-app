import type { StudentChapters } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { Badge, Card, ProgressBar, Skeleton } from './ui';

/** A student's weakest and strongest chapters, from online tests and practice in the app. */
export function StudentChaptersCard({ studentId, name }: { studentId: number; name: string }) {
  const q = useQuery({
    queryKey: ['exams', 'student-chapters', studentId],
    queryFn: () => api.get<StudentChapters>(`/students/${studentId}/chapters`),
  });
  const judged = (q.data?.chapters ?? []).filter((c) => c.accuracy !== null && c.attempted >= 5);
  const strong = judged
    .filter((c) => !c.weak)
    .sort((a, b) => (b.accuracy ?? 0) - (a.accuracy ?? 0))
    .slice(0, 3);
  const weak = (q.data?.weak ?? []).slice(0, 5);
  return (
    <Card title="Chapters" description="From online tests and practice in the app">
      {q.isPending ? (
        <Skeleton className="h-24" />
      ) : !judged.length ? (
        <p className="text-sm text-slate-500">
          Not enough answers yet. This fills in as {name} takes online tests and practises.
        </p>
      ) : (
        <div className="space-y-4">
          {[
            { label: 'Needs work', items: weak, tone: 'danger' as const },
            { label: 'Strongest', items: strong, tone: 'success' as const },
          ].map((group) =>
            group.items.length ? (
              <div key={group.label}>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {group.label}
                </p>
                <ul className="space-y-2">
                  {group.items.map((c) => (
                    <li key={`${c.subjectId}:${c.chapterId}`} className="text-sm">
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="truncate text-slate-800">
                          {c.chapterName}{' '}
                          <span className="text-xs text-slate-400">{c.subjectName}</span>
                        </span>
                        <Badge tone={group.tone}>{c.accuracy}%</Badge>
                      </div>
                      <ProgressBar value={c.accuracy ?? 0} tone={group.tone} />
                    </li>
                  ))}
                </ul>
              </div>
            ) : null,
          )}
        </div>
      )}
    </Card>
  );
}
