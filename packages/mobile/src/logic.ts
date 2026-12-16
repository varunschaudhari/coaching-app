/**
 * Plain functions behind the app screens. They hold the rules the screens show, so they are
 * tested here without a phone.
 */
import type {
  Answer,
  AttendanceCounts,
  ClassSession,
  FeeInstalment,
  Homework,
  PaperQuestion,
  Role,
  Submission,
} from '@coaching/types';

export type AppRole = 'student' | 'parent' | 'teacher';

/**
 * Who may sign in to each app. The super admin and the owner may also use the teacher app,
 * to check what teachers see; the student and parent apps stay for their own role only.
 */
export const APP_ACCOUNT_ROLES: Record<AppRole, readonly Role[]> = {
  student: ['student'],
  parent: ['parent'],
  teacher: ['teacher', 'super_admin', 'owner'],
};

export function canUseApp(app: AppRole, role: Role): boolean {
  return APP_ACCOUNT_ROLES[app].includes(role);
}

/** True for the super admin or owner using the teacher app: they see every class, not only their own. */
export function isAdminInTeacherApp(app: AppRole, role: Role): boolean {
  return app === 'teacher' && role !== 'teacher' && canUseApp(app, role);
}

/** The doubts inbox. A teacher sees theirs and their batches'; an admin sees every doubt. */
export function doubtsInboxPath(role: Role): string {
  return role === 'teacher' ? '/doubts' : '/doubts?scope=all';
}

/** "Good morning" and friends, by the hour in India. */
export function greeting(now: Date): string {
  const h = Number(
    new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
      .format(now)
      .slice(0, 2),
  );
  if (h < 5) return 'Hello';
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/** Today in India as YYYY-MM-DD. */
export function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Monday of the week the day falls in. */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}

const DAY = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const DATE = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatDay(day: string): string {
  return DAY.format(new Date(`${day}T00:00:00Z`));
}

export function formatDate(day: string): string {
  return DATE.format(new Date(`${day.slice(0, 10)}T00:00:00Z`));
}

/** "Today", "Tomorrow", "Yesterday", or the date. */
export function relativeDay(day: string, today: string): string {
  if (day === today) return 'Today';
  if (day === addDays(today, 1)) return 'Tomorrow';
  if (day === addDays(today, -1)) return 'Yesterday';
  return formatDay(day);
}

/** 14:30 → 2:30 PM. */
export function formatTime(hhmm: string | null | undefined): string {
  if (!hhmm) return '';
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour = h % 12 || 12;
  return `${hour}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function rupees(paise: number): string {
  const r = paise / 100;
  return `₹${r.toLocaleString('en-IN', { maximumFractionDigits: r % 1 ? 2 : 0, minimumFractionDigits: r % 1 ? 2 : 0 })}`;
}

/** Classes grouped by day, in order, for the timetable. */
export function groupByDay<T extends Pick<ClassSession, 'date' | 'startTime'>>(
  sessions: T[],
): Array<{ date: string; items: T[] }> {
  const map = new Map<string, T[]>();
  for (const s of [...sessions].sort(
    (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime),
  )) {
    map.set(s.date, [...(map.get(s.date) ?? []), s]);
  }
  return [...map.entries()].map(([date, items]) => ({ date, items }));
}

/** The class happening now, or the next one today. */
export function nextClass<
  T extends Pick<ClassSession, 'date' | 'startTime' | 'endTime' | 'status'>,
>(sessions: T[], today: string, nowHhmm: string): { session: T; live: boolean } | null {
  const todays = sessions
    .filter((s) => s.date === today && s.status !== 'cancelled' && s.endTime > nowHhmm)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const s = todays[0];
  return s ? { session: s, live: s.startTime <= nowHhmm } : null;
}

export function nowHhmm(now = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Asia/Kolkata',
  }).format(now);
}

/** Where an online class stands for joining, from the app's clock (IST). */
export function liveJoinState(
  s: Pick<ClassSession, 'date' | 'startTime' | 'endTime' | 'status'>,
  today: string,
  now: string,
  minutesBefore = 15,
): { state: 'open' | 'soon' | 'over' | 'later'; opensAt: string } {
  const [h, m] = s.startTime.split(':').map(Number) as [number, number];
  const open = Math.max(0, h * 60 + m - minutesBefore);
  const opensAt = `${String(Math.floor(open / 60)).padStart(2, '0')}:${String(open % 60).padStart(2, '0')}`;
  if (s.status === 'cancelled' || s.date < today || (s.date === today && now >= s.endTime))
    return { state: 'over', opensAt };
  if (s.date > today) return { state: 'later', opensAt };
  return { state: now >= opensAt ? 'open' : 'soon', opensAt };
}

/** Colour band for an attendance percentage against the institute's limit. */
export function attendanceTone(
  counts: Pick<AttendanceCounts, 'percent'>,
  limit = 75,
): 'good' | 'warn' | 'bad' | 'none' {
  if (counts.percent === null) return 'none';
  if (counts.percent >= limit) return 'good';
  if (counts.percent >= limit - 15) return 'warn';
  return 'bad';
}

/** Classes a student can still miss and stay at or above the limit (or must attend to get there). */
export function attendanceHeadroom(
  counts: Pick<AttendanceCounts, 'present' | 'late' | 'total'>,
  limit = 75,
): { canMiss: number } | { mustAttend: number } {
  const attended = counts.present + counts.late;
  const p = limit / 100;
  if (counts.total === 0 || attended / counts.total >= p) {
    // attended / (total + x) >= p  →  x <= attended / p - total
    return { canMiss: Math.max(0, Math.floor(attended / p - counts.total + 1e-9)) };
  }
  // (attended + x) / (total + x) >= p  →  x >= (p·total − attended) / (1 − p)
  return { mustAttend: Math.ceil((p * counts.total - attended) / (1 - p) - 1e-9) };
}

// ---------------- Fees ----------------

/** Instalments still to pay, the overdue ones first, then by due date. */
export function openInstalments(instalments: FeeInstalment[]): FeeInstalment[] {
  return instalments
    .filter((i) => i.balance > 0 && i.status !== 'waived')
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || a.dueOn.localeCompare(b.dueOn));
}

/** The return link's query after the hosted checkout. */
export function paymentOutcome(url: string): {
  status: 'paid' | 'cancelled' | 'failed' | 'unknown';
  receiptId: number | null;
} {
  const q = url.includes('?') ? url.slice(url.indexOf('?') + 1) : '';
  const params = new URLSearchParams(q);
  const raw = params.get('status');
  const status = raw === 'paid' || raw === 'cancelled' || raw === 'failed' ? raw : 'unknown';
  const id = Number(params.get('receiptId'));
  return { status, receiptId: Number.isInteger(id) && id > 0 ? id : null };
}

// ---------------- Homework ----------------

export type HomeworkState = 'todo' | 'overdue' | 'submitted' | 'checked' | 'redo';

export function homeworkState(
  h: Pick<Homework, 'dueDate'>,
  sub: Pick<Submission, 'status'>,
  today: string,
): HomeworkState {
  if (sub.status === 'checked') return 'checked';
  if (sub.status === 'returned') return 'redo';
  if (sub.status === 'submitted' || sub.status === 'late') return 'submitted';
  return h.dueDate < today ? 'overdue' : 'todo';
}

export function canSubmit(
  h: Pick<Homework, 'dueDate' | 'allowLate'>,
  sub: Pick<Submission, 'status'>,
  today: string,
): boolean {
  if (sub.status === 'checked') return false;
  return h.allowLate || h.dueDate >= today;
}

/** "Due today", "Due in 3 days", "2 days late". */
export function dueLabel(dueDate: string, today: string): string {
  const days = Math.round(
    (Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000,
  );
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? '1 day late' : `${-days} days late`;
}

// ---------------- Online tests ----------------

/** mm:ss, or h:mm:ss for long tests; never negative. */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function isAnswered(a: Answer | undefined): boolean {
  if (a === undefined || a === null) return false;
  if (Array.isArray(a)) return a.length > 0;
  return Number.isFinite(a);
}

export type QuestionState = 'answered' | 'review' | 'answeredReview' | 'skipped';

export function questionState(
  q: Pick<PaperQuestion, 'questionId'>,
  answers: Record<number, Answer>,
  review: number[],
): QuestionState {
  const answered = isAnswered(answers[q.questionId]);
  const marked = review.includes(q.questionId);
  if (answered && marked) return 'answeredReview';
  if (marked) return 'review';
  return answered ? 'answered' : 'skipped';
}

/** Counts for the summary before submitting. */
export function paperSummary(
  questions: Array<Pick<PaperQuestion, 'questionId'>>,
  answers: Record<number, Answer>,
  review: number[],
) {
  const out = { answered: 0, review: 0, skipped: 0 };
  for (const q of questions) {
    const st = questionState(q, answers, review);
    if (st === 'answered' || st === 'answeredReview') out.answered++;
    else out.skipped++;
    if (st === 'review' || st === 'answeredReview') out.review++;
  }
  return out;
}

/** Tapping an option: one choice for single, a toggle for multiple. */
export function toggleOption(
  type: PaperQuestion['type'],
  current: Answer | undefined,
  key: string,
): Answer {
  const list = Array.isArray(current) ? current : [];
  if (type === 'single') return list[0] === key ? [] : ([key] as Answer);
  return (
    list.includes(key as never) ? list.filter((k) => k !== key) : [...list, key].sort()
  ) as Answer;
}

/** A numeric answer as typed; empty or not a number clears it. */
export function parseNumeric(text: string): number | null {
  const t = text.trim().replace(/,/g, '');
  if (!t || t === '-' || t === '.') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Strips the LaTeX markers so maths reads plainly on a phone: $x^2$ → x^2. */
export function plainMaths(text: string): string {
  return text
    .replace(/\$\$([\s\S]+?)\$\$/g, '$1')
    .replace(/\$([^$\n]+?)\$/g, '$1')
    .replace(/\\frac\{([^}]*)\}\{([^}]*)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^}]*)\}/g, '√($1)')
    .replace(/\\times/g, '×')
    .replace(/\\cdot/g, '·')
    .replace(/\\pi/g, 'π')
    .replace(/\\theta/g, 'θ')
    .replace(/\\alpha/g, 'α')
    .replace(/\\beta/g, 'β')
    .replace(/\\leq?/g, '≤')
    .replace(/\\geq?/g, '≥')
    .replace(/\\neq/g, '≠')
    .replace(/\\infty/g, '∞')
    .replace(/\\(left|right)/g, '')
    .replace(/\^\{([^}]*)\}/g, '^($1)')
    .replace(/_\{([^}]*)\}/g, '_($1)');
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}
