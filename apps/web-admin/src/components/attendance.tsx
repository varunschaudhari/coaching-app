import { ATTENDANCE_LABELS, type AttendanceStatus, type StudentAttendance } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatTime } from '../lib/format';
import { Badge, Card, EmptyState, ProgressBar, Skeleton, type Tone } from './ui';
import { cn } from './ui/cn';

export const attendanceKey = ['attendance'] as const;

export const STATUS_TONE: Record<AttendanceStatus, Tone> = {
  present: 'success',
  absent: 'danger',
  late: 'warning',
  excused: 'info',
};

/** One-letter codes for the tap-to-mark buttons. */
export const STATUS_SHORT: Record<AttendanceStatus, string> = {
  present: 'P',
  absent: 'A',
  late: 'L',
  excused: 'OL',
};

/** Colour for an attendance percentage against the institute's low mark. */
export function percentTone(p: number | null, low = 75): 'success' | 'warning' | 'danger' {
  if (p === null || p >= low) return 'success';
  return p >= low - 15 ? 'warning' : 'danger';
}

export function PercentPill({ value, low = 75 }: { value: number | null; low?: number }) {
  if (value === null) return <span className="text-xs text-slate-400">No classes</span>;
  const tone = percentTone(value, low);
  return (
    <span
      className={cn(
        'inline-flex min-w-14 justify-center rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums',
        tone === 'success' && 'bg-emerald-50 text-emerald-700',
        tone === 'warning' && 'bg-amber-50 text-amber-700',
        tone === 'danger' && 'bg-red-50 text-red-700',
      )}
    >
      {value}%
    </span>
  );
}

/** Attendance on a student's profile: the last 30 days, by subject, and recent classes. */
export function StudentAttendanceCard({ studentId }: { studentId: number }) {
  const q = useQuery({
    queryKey: [...attendanceKey, 'student', studentId],
    queryFn: () => api.get<StudentAttendance>(`/students/${studentId}/attendance`),
  });
  const d = q.data;
  return (
    <Card
      title="Attendance"
      description={d ? `${formatDate(d.from, true)} to ${formatDate(d.to, true)}` : undefined}
      actions={d ? <PercentPill value={d.counts.percent} /> : null}
    >
      {q.isPending ? (
        <Skeleton className="h-32" />
      ) : !d || d.counts.total + d.counts.excused === 0 ? (
        <EmptyState
          icon={CalendarCheck}
          title="No attendance yet"
          description="Marks appear here once teachers take attendance in class."
        />
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-4 gap-2 text-center">
            {(['present', 'late', 'absent', 'excused'] as const).map((st) => (
              <div key={st} className="rounded-xl bg-slate-50 px-2 py-3">
                <p className="text-lg font-semibold text-slate-900 tabular-nums">{d.counts[st]}</p>
                <p className="text-xs text-slate-500">{ATTENDANCE_LABELS[st]}</p>
              </div>
            ))}
          </div>
          <div className="space-y-3">
            {d.bySubject.map((s) => (
              <div key={s.subjectId}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="font-medium text-slate-700">{s.subjectName}</span>
                  <span className="text-slate-500 tabular-nums">
                    {s.present + s.late}/{s.total}
                    {s.percent !== null ? ` · ${s.percent}%` : ''}
                  </span>
                </div>
                <ProgressBar value={s.percent ?? 0} tone={percentTone(s.percent)} />
              </div>
            ))}
          </div>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {d.recent.slice(0, 8).map((r) => (
              <li key={r.sessionId} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-slate-800">{r.subjectName}</p>
                  <p className="text-xs text-slate-500">
                    {formatDate(r.date, true)} · {formatTime(r.startTime)}
                    {r.note ? ` · ${r.note}` : ''}
                  </p>
                </div>
                <Badge tone={STATUS_TONE[r.status]} dot>
                  {ATTENDANCE_LABELS[r.status]}
                </Badge>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
