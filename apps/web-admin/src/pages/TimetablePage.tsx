import {
  addDays,
  minutesOf,
  WEEKDAY_LABELS,
  weekdayOf,
  type Batch,
  type Chapter,
  type ClassSession,
  type Clash,
  type SlotBody,
  type TimetableSlot,
  type Weekday,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  User,
  UsersRound,
  XCircle,
} from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  ConfirmDialog,
  EmptyState,
  FormGrid,
  IconButton,
  Input,
  Modal,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
  Textarea,
  Toolbar,
} from '../components/ui';
import { cn } from '../components/ui/cn';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatTime, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan, useSession } from '../lib/session';

type ViewBy = 'batchId' | 'teacherId' | 'roomId';
const DAY_START = 7 * 60;
const DAY_END = 21 * 60;
const PX_PER_MIN = 1.1;

function mondayOf(date: string): string {
  return addDays(date, 1 - weekdayOf(date));
}

export function TimetablePage() {
  const [params, setParams] = useSearchParams();
  const canManage = useCan('batches.manage');
  const tab = params.get('tab') === 'pattern' ? 'pattern' : 'week';
  const viewBy =
    (['batchId', 'teacherId', 'roomId'] as const).find((k) => params.get(k)) ?? 'batchId';
  const viewId = params.get(viewBy) ?? '';
  const week = mondayOf(params.get('week') ?? todayIst());
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const lookups = useLookups();
  const [extra, setExtra] = useState(false);

  const viewOptions = {
    batchId: toOptions(lookups.data?.batches),
    teacherId: toOptions(lookups.data?.teachers),
    roomId: (lookups.data?.rooms ?? []).map((r) => ({
      value: r.id,
      label: `${r.name} · ${r.centreName}`,
    })),
  }[viewBy];

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Timetable"
        description="The weekly pattern makes the classes; change a single class here when plans change."
        actions={
          canManage ? (
            <Button variant="secondary" icon={CalendarPlus} onClick={() => setExtra(true)}>
              Extra class
            </Button>
          ) : null
        }
      />
      <Toolbar>
        <Tabs
          value={tab}
          onChange={(v) => set({ tab: v === 'week' ? null : v })}
          tabs={[
            { value: 'week', label: 'Week' },
            { value: 'pattern', label: 'Weekly pattern' },
          ]}
        />
        <div className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
          <Select
            aria-label="View by"
            className="w-36"
            value={viewBy}
            onChange={(e) =>
              set({ batchId: null, teacherId: null, roomId: null, [e.target.value]: '' })
            }
            options={[
              { value: 'batchId', label: 'Batch' },
              { value: 'teacherId', label: 'Teacher' },
              { value: 'roomId', label: 'Room' },
            ]}
          />
          <Select
            aria-label="Which one"
            className="w-full sm:w-60"
            value={viewId}
            onChange={(e) => set({ [viewBy]: e.target.value })}
            placeholder={
              viewBy === 'batchId'
                ? 'All batches'
                : viewBy === 'teacherId'
                  ? 'All teachers'
                  : 'All rooms'
            }
            options={viewOptions}
          />
        </div>
      </Toolbar>
      {tab === 'week' ? (
        <WeekView
          week={week}
          filter={viewId ? { [viewBy]: viewId } : {}}
          onWeek={(w) => set({ week: w })}
        />
      ) : (
        <PatternView
          filter={viewId ? { [viewBy]: viewId } : {}}
          defaultBatch={viewBy === 'batchId' ? viewId : ''}
        />
      )}
      {extra ? (
        <ExtraClassModal
          onClose={() => setExtra(false)}
          defaultBatch={viewBy === 'batchId' ? viewId : ''}
        />
      ) : null}
    </div>
  );
}

// ---------------- Week view ----------------

function WeekView({
  week,
  filter,
  onWeek,
}: {
  week: string;
  filter: Partial<Record<ViewBy, string>>;
  onWeek: (week: string) => void;
}) {
  const to = addDays(week, 6);
  const sessions = useQuery({
    queryKey: ['sessions', week, filter],
    queryFn: () =>
      api.get<{ items: ClassSession[] }>('/timetable/sessions', { from: week, to, ...filter }),
  });
  const [open, setOpen] = useState<ClassSession | null>(null);
  const today = todayIst();
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  const items = useMemo(() => sessions.data?.items ?? [], [sessions.data]);
  const showSunday = items.some((s) => s.date === days[6]);
  const visibleDays = showSunday ? days : days.slice(0, 6);
  const range = useMemo(() => {
    let start = DAY_START;
    let end = DAY_END;
    for (const s of items) {
      start = Math.min(start, Math.floor(minutesOf(s.startTime) / 60) * 60);
      end = Math.max(end, Math.ceil(minutesOf(s.endTime) / 60) * 60);
    }
    return { start, end };
  }, [items]);
  const hours = Array.from(
    { length: (range.end - range.start) / 60 },
    (_, i) => range.start / 60 + i,
  );
  const counts = {
    total: items.length,
    cancelled: items.filter((s) => s.status === 'cancelled').length,
    done: items.filter((s) => s.status === 'completed').length,
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 shadow-sm">
          <IconButton
            icon={ChevronLeft}
            label="Previous week"
            onClick={() => onWeek(addDays(week, -7))}
          />
          <button
            type="button"
            onClick={() => onWeek(mondayOf(today))}
            className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            This week
          </button>
          <IconButton
            icon={ChevronRight}
            label="Next week"
            onClick={() => onWeek(addDays(week, 7))}
          />
        </div>
        <p className="text-sm font-semibold text-slate-900">
          {formatDate(week, true)} – {formatDate(to, true)}
        </p>
        <div className="ml-auto flex gap-2 text-xs text-slate-500">
          <Badge>{counts.total} classes</Badge>
          {counts.done ? <Badge tone="success">{counts.done} taken</Badge> : null}
          {counts.cancelled ? <Badge tone="danger">{counts.cancelled} cancelled</Badge> : null}
        </div>
      </div>
      <Alert>{sessions.error ? errorMessage(sessions.error) : null}</Alert>
      {sessions.isPending ? (
        <Skeleton className="h-[560px] rounded-2xl" />
      ) : !items.length ? (
        <Card>
          <EmptyState
            icon={CalendarClock}
            title="No classes this week"
            description="Add classes to the weekly pattern and they appear here automatically."
          />
        </Card>
      ) : (
        <>
          {/* Desktop grid */}
          <Card padded={false} className="hidden overflow-hidden md:block">
            <div
              className="grid border-b border-slate-100"
              style={{ gridTemplateColumns: `56px repeat(${visibleDays.length}, minmax(0, 1fr))` }}
            >
              <div />
              {visibleDays.map((d) => (
                <div
                  key={d}
                  className={cn(
                    'border-l border-slate-100 px-3 py-3 text-center',
                    d === today && 'bg-brand-50/60',
                  )}
                >
                  <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">
                    {WEEKDAY_LABELS[weekdayOf(d) as Weekday].slice(0, 3)}
                  </p>
                  <p
                    className={cn(
                      'tabular mt-0.5 text-lg font-semibold',
                      d === today ? 'text-brand-600' : 'text-slate-900',
                    )}
                  >
                    {Number(d.slice(8))}
                  </p>
                </div>
              ))}
            </div>
            <div
              className="relative grid"
              style={{
                gridTemplateColumns: `56px repeat(${visibleDays.length}, minmax(0, 1fr))`,
                height: (range.end - range.start) * PX_PER_MIN,
              }}
            >
              <div className="relative">
                {hours.map((h) => (
                  <span
                    key={h}
                    className="tabular absolute right-2 -translate-y-2 text-[11px] text-slate-400"
                    style={{ top: (h * 60 - range.start) * PX_PER_MIN }}
                  >
                    {formatTime(`${String(h).padStart(2, '0')}:00`)}
                  </span>
                ))}
              </div>
              {visibleDays.map((d) => (
                <div
                  key={d}
                  className={cn(
                    'relative border-l border-slate-100',
                    d === today && 'bg-brand-50/30',
                  )}
                >
                  {hours.map((h) => (
                    <div
                      key={h}
                      className="absolute inset-x-0 border-t border-slate-100"
                      style={{ top: (h * 60 - range.start) * PX_PER_MIN }}
                    />
                  ))}
                  {layoutDay(items.filter((s) => s.date === d)).map(({ s, col, cols }) => (
                    <SessionBlock
                      key={s.id}
                      session={s}
                      onClick={() => setOpen(s)}
                      style={{
                        top: (minutesOf(s.startTime) - range.start) * PX_PER_MIN + 1,
                        height: Math.max(
                          (minutesOf(s.endTime) - minutesOf(s.startTime)) * PX_PER_MIN - 2,
                          26,
                        ),
                        left: `calc(${(col / cols) * 100}% + 3px)`,
                        width: `calc(${100 / cols}% - 6px)`,
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </Card>
          {/* Phone list */}
          <div className="space-y-4 md:hidden">
            {days
              .filter((d) => items.some((s) => s.date === d))
              .map((d) => (
                <Card key={d} padded={false} title={formatDate(d)}>
                  <ul className="divide-y divide-slate-100">
                    {items
                      .filter((s) => s.date === d)
                      .map((s) => (
                        <li key={s.id}>
                          <button
                            type="button"
                            onClick={() => setOpen(s)}
                            className="flex w-full items-center gap-3 px-5 py-3 text-left"
                          >
                            <span
                              className="h-10 w-1 rounded-full"
                              style={{ background: s.subjectColor ?? '#64748b' }}
                            />
                            <span className="flex-1">
                              <span
                                className={cn(
                                  'block text-sm font-medium',
                                  s.status === 'cancelled'
                                    ? 'text-slate-400 line-through'
                                    : 'text-slate-900',
                                )}
                              >
                                {s.subjectName} · {s.batchName}
                              </span>
                              <span className="block text-xs text-slate-500">
                                {formatTime(s.startTime)}–{formatTime(s.endTime)} · {s.teacherName}
                                {s.live ? ' · Online' : s.roomName ? ` · ${s.roomName}` : ''}
                              </span>
                            </span>
                            <StatusBadge status={s.status} />
                          </button>
                        </li>
                      ))}
                  </ul>
                </Card>
              ))}
          </div>
        </>
      )}
      {open ? <SessionModal session={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** Side-by-side columns for overlapping classes (several batches at once). */
function layoutDay(list: ClassSession[]) {
  const sorted = [...list].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const out: Array<{ s: ClassSession; col: number; cols: number }> = [];
  let group: typeof out = [];
  let groupEnd = '';
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    for (const g of group) out.push({ ...g, cols });
    group = [];
  };
  for (const s of sorted) {
    if (group.length && s.startTime >= groupEnd) {
      flush();
      groupEnd = '';
    }
    const used = new Set(group.filter((g) => g.s.endTime > s.startTime).map((g) => g.col));
    let col = 0;
    while (used.has(col)) col++;
    group.push({ s, col, cols: 1 });
    if (s.endTime > groupEnd) groupEnd = s.endTime;
  }
  if (group.length) flush();
  return out;
}

function SessionBlock({
  session: s,
  onClick,
  style,
}: {
  session: ClassSession;
  onClick: () => void;
  style: CSSProperties;
}) {
  const color = s.subjectColor ?? '#64748b';
  const cancelled = s.status === 'cancelled';
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ ...style, borderLeftColor: color, background: cancelled ? undefined : `${color}14` }}
      className={cn(
        'absolute overflow-hidden rounded-lg border-l-[3px] px-2 py-1 text-left text-xs transition hover:z-10 hover:shadow-pop focus-visible:z-10',
        cancelled ? 'bg-slate-50 text-slate-400' : 'text-slate-800',
      )}
    >
      <p className={cn('truncate font-semibold', cancelled && 'line-through')}>
        {s.subjectName}
        {s.status === 'completed' ? (
          <CheckCircle2 className="ml-1 inline size-3 text-emerald-600" />
        ) : null}
      </p>
      <p className="truncate text-[11px] opacity-80">{s.batchName}</p>
      <p className="truncate text-[11px] opacity-70">
        {formatTime(s.startTime)} · {s.teacherName.split(' ')[0]}
        {s.live ? ' · Online' : s.roomName ? ` · ${s.roomName}` : ''}
      </p>
    </button>
  );
}

function StatusBadge({ status }: { status: ClassSession['status'] }) {
  if (status === 'cancelled') return <Badge tone="danger">Cancelled</Badge>;
  if (status === 'completed') return <Badge tone="success">Taken</Badge>;
  return <Badge tone="brand">Scheduled</Badge>;
}

// ---------------- One class ----------------

function SessionModal({ session: s, onClose }: { session: ClassSession; onClose: () => void }) {
  const canManage = useCan('batches.manage');
  const me = useSession().data?.user;
  const [mode, setMode] = useState<'view' | 'cancel' | 'move' | 'complete'>('view');
  const isMine = me?.id === s.teacherId;
  const past = s.date <= todayIst();

  return (
    <Modal
      open
      onClose={onClose}
      title={`${s.subjectName} · ${s.batchName}`}
      description={formatDate(s.date)}
    >
      {mode === 'view' ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Fact
              icon={Clock}
              label="Time"
              value={`${formatTime(s.startTime)} – ${formatTime(s.endTime)}`}
            />
            <Fact icon={User} label="Teacher" value={s.teacherName} />
            <Fact icon={MapPin} label="Room" value={s.roomName ?? 'Not set'} />
            <div>
              <p className="text-xs text-slate-500">Status</p>
              <div className="mt-1">
                <StatusBadge status={s.status} />
              </div>
            </div>
          </div>
          {s.cancelReason ? <Alert tone="warning">Cancelled: {s.cancelReason}</Alert> : null}
          {s.topicName ? (
            <Alert tone="success">
              Covered: {s.topicName}
              {s.notes ? ` · ${s.notes}` : ''}
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-4">
            {s.status !== 'cancelled' && past && (canManage || isMine) ? (
              <Button icon={CheckCircle2} onClick={() => setMode('complete')}>
                {s.status === 'completed' ? 'Change topic' : 'Mark as taken'}
              </Button>
            ) : null}
            {s.status !== 'cancelled' && past && (canManage || isMine) ? (
              <ButtonLink to={`/attendance/${s.id}`} variant="secondary" icon={UsersRound}>
                Attendance
              </ButtonLink>
            ) : null}
            {s.status === 'scheduled' && canManage ? (
              <>
                <Button variant="secondary" icon={CalendarClock} onClick={() => setMode('move')}>
                  Move
                </Button>
                <Button variant="danger" icon={XCircle} onClick={() => setMode('cancel')}>
                  Cancel class
                </Button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
      {mode === 'cancel' ? (
        <CancelForm session={s} onDone={onClose} onBack={() => setMode('view')} />
      ) : null}
      {mode === 'move' ? (
        <MoveForm session={s} onDone={onClose} onBack={() => setMode('view')} />
      ) : null}
      {mode === 'complete' ? (
        <CompleteForm session={s} onDone={onClose} onBack={() => setMode('view')} />
      ) : null}
    </Modal>
  );
}

function Fact({ icon: Icon, label, value }: { icon: typeof Clock; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <Icon className="mt-0.5 size-4 text-slate-400" />
      <div>
        <p className="text-xs text-slate-500">{label}</p>
        <p className="text-sm font-medium text-slate-900">{value}</p>
      </div>
    </div>
  );
}

function CancelForm({
  session,
  onDone,
  onBack,
}: {
  session: ClassSession;
  onDone: () => void;
  onBack: () => void;
}) {
  const [reason, setReason] = useState('');
  const [notify, setNotify] = useState(true);
  const save = useSave({
    fn: () =>
      api.post<{ notified: number }>(`/timetable/sessions/${session.id}/cancel`, {
        reason,
        notify,
      }),
    success: (r: { notified: number }) =>
      r.notified ? `Class cancelled. ${r.notified} people told.` : 'Class cancelled',
    invalidate: [['sessions']],
    onDone,
  });
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), save.mutate(undefined))}>
      <Textarea
        label="Reason"
        rows={2}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        required
        placeholder="Teacher unwell"
      />
      <Checkbox
        label="Tell students and parents"
        description="Sent in the app and on WhatsApp, with SMS if WhatsApp fails."
        checked={notify}
        onChange={(e) => setNotify(e.target.checked)}
      />
      <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" variant="danger" loading={save.isPending}>
          Cancel class
        </Button>
      </div>
    </form>
  );
}

function MoveForm({
  session,
  onDone,
  onBack,
}: {
  session: ClassSession;
  onDone: () => void;
  onBack: () => void;
}) {
  const lookups = useLookups();
  const [form, setForm] = useState({
    date: session.date,
    startTime: session.startTime,
    endTime: session.endTime,
    roomId: String(session.roomId ?? ''),
    teacherId: String(session.teacherId),
  });
  const save = useSave({
    fn: () =>
      api.post(`/timetable/sessions/${session.id}/reschedule`, {
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        roomId: form.roomId ? Number(form.roomId) : null,
        teacherId: Number(form.teacherId),
      }),
    success: 'Class moved',
    invalidate: [['sessions']],
    onDone,
  });
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), save.mutate(undefined))}>
      <FormGrid cols={3}>
        <Input
          label="Date"
          type="date"
          value={form.date}
          onChange={(e) => setForm({ ...form, date: e.target.value })}
          required
        />
        <Input
          label="From"
          type="time"
          value={form.startTime}
          onChange={(e) => setForm({ ...form, startTime: e.target.value })}
          required
        />
        <Input
          label="To"
          type="time"
          value={form.endTime}
          onChange={(e) => setForm({ ...form, endTime: e.target.value })}
          required
        />
      </FormGrid>
      <FormGrid>
        <Select
          label="Teacher"
          value={form.teacherId}
          onChange={(e) => setForm({ ...form, teacherId: e.target.value })}
          options={toOptions(lookups.data?.teachers)}
        />
        <Select
          label="Room"
          value={form.roomId}
          onChange={(e) => setForm({ ...form, roomId: e.target.value })}
          placeholder="No room"
          options={(lookups.data?.rooms ?? []).map((r) => ({ value: r.id, label: r.name }))}
        />
      </FormGrid>
      <ClashAlert error={save.error} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" loading={save.isPending}>
          Move class
        </Button>
      </div>
    </form>
  );
}

function CompleteForm({
  session,
  onDone,
  onBack,
}: {
  session: ClassSession;
  onDone: () => void;
  onBack: () => void;
}) {
  const chapters = useQuery({
    queryKey: ['chapters', session.subjectId],
    queryFn: () => api.get<{ items: Chapter[] }>(`/subjects/${session.subjectId}/chapters`),
  });
  const [topicId, setTopicId] = useState(String(session.topicId ?? ''));
  const [notes, setNotes] = useState(session.notes ?? '');
  const save = useSave({
    fn: () =>
      api.post(`/timetable/sessions/${session.id}/complete`, {
        topicId: topicId ? Number(topicId) : null,
        notes,
      }),
    success: 'Marked as taken',
    invalidate: [['sessions']],
    onDone,
  });
  const options = (chapters.data?.items ?? []).flatMap((c) =>
    c.topics.map((t) => ({ value: t.id, label: `${c.name} › ${t.name}` })),
  );
  return (
    <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), save.mutate(undefined))}>
      <Select
        label="Topic covered"
        value={topicId}
        onChange={(e) => setTopicId(e.target.value)}
        placeholder={options.length ? 'Pick a topic' : 'No topics for this subject yet'}
        options={options}
        hint="This updates the batch's syllabus progress."
      />
      <Textarea label="Notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
      <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onBack}>
          Back
        </Button>
        <Button type="submit" loading={save.isPending}>
          Save
        </Button>
      </div>
    </form>
  );
}

function ClashAlert({ error, clashes }: { error?: unknown; clashes?: Clash[] }) {
  const list =
    clashes ??
    ((error as { code?: string; details?: Clash[] } | null)?.code === 'timetable_clash'
      ? ((error as { details?: Clash[] }).details ?? [])
      : null);
  if (list && list.length) {
    return (
      <div className="rounded-xl bg-amber-50 p-3.5 ring-1 ring-amber-200 ring-inset">
        <p className="flex items-center gap-2 text-sm font-medium text-amber-900">
          <AlertTriangle className="size-4" /> This clashes with another class
        </p>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-6 text-sm text-amber-800">
          {list.map((c, i) => (
            <li key={i}>{c.description}</li>
          ))}
        </ul>
      </div>
    );
  }
  return <Alert>{error ? errorMessage(error) : null}</Alert>;
}

// ---------------- Weekly pattern ----------------

function PatternView({
  filter,
  defaultBatch,
}: {
  filter: Partial<Record<ViewBy, string>>;
  defaultBatch: string;
}) {
  const canManage = useCan('batches.manage');
  const slots = useQuery({
    queryKey: ['slots', filter],
    queryFn: () =>
      api.get<{ items: TimetableSlot[] }>('/timetable/slots', { ...filter, activeOn: todayIst() }),
  });
  const [editing, setEditing] = useState<TimetableSlot | 'new' | null>(null);
  const [removing, setRemoving] = useState<TimetableSlot | null>(null);
  const remove = useSave({
    fn: (id: number) => api.del(`/timetable/slots/${id}`),
    success: 'Removed from the timetable. Past classes are kept.',
    invalidate: [['slots'], ['sessions']],
    onDone: () => setRemoving(null),
  });
  const byDay = ([1, 2, 3, 4, 5, 6, 7] as Weekday[])
    .map((d) => ({ day: d, items: slots.data?.items.filter((s) => s.weekday === d) ?? [] }))
    .filter((g) => g.items.length || g.day <= 6);

  return (
    <>
      {canManage ? (
        <div className="mb-4 flex justify-end">
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Add weekly class
          </Button>
        </div>
      ) : null}
      <Alert>{slots.error ? errorMessage(slots.error) : null}</Alert>
      {slots.isPending ? (
        <Skeleton className="h-80 rounded-2xl" />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {byDay.map(({ day, items }) => (
            <Card
              key={day}
              padded={false}
              title={WEEKDAY_LABELS[day]}
              description={`${items.length} classes`}
            >
              {items.length ? (
                <ul className="divide-y divide-slate-100">
                  {items.map((s) => (
                    <li key={s.id} className="group flex items-center gap-3 px-5 py-3">
                      <span
                        className="h-9 w-1 rounded-full"
                        style={{ background: s.subjectColor ?? '#64748b' }}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {s.subjectName} · {s.batchName}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          {formatTime(s.startTime)}–{formatTime(s.endTime)} · {s.teacherName}
                          {s.roomName ? ` · ${s.roomName}` : ''}
                        </p>
                      </div>
                      {canManage ? (
                        <div className="flex opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                          <IconButton icon={Pencil} label="Edit" onClick={() => setEditing(s)} />
                          <IconButton icon={Trash2} label="Remove" onClick={() => setRemoving(s)} />
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-5 py-6 text-center text-sm text-slate-400">No classes</p>
              )}
            </Card>
          ))}
        </div>
      )}
      {editing ? (
        <SlotModal slot={editing} defaultBatch={defaultBatch} onClose={() => setEditing(null)} />
      ) : null}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && remove.mutate(removing.id)}
        title="Remove this weekly class?"
        description="Future classes from it disappear from the timetable. Classes already held, with their attendance, are kept."
        confirmLabel="Remove"
        danger
        loading={remove.isPending}
      />
    </>
  );
}

function useDebounced<T>(value: T, ms = 400): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function SlotModal({
  slot,
  defaultBatch,
  onClose,
}: {
  slot: TimetableSlot | 'new';
  defaultBatch: string;
  onClose: () => void;
}) {
  const isNew = slot === 'new';
  const lookups = useLookups();
  const [form, setForm] = useState({
    batchId: isNew ? defaultBatch : String(slot.batchId),
    subjectId: isNew ? '' : String(slot.subjectId),
    teacherId: isNew ? '' : String(slot.teacherId),
    roomId: isNew ? '' : String(slot.roomId ?? ''),
    weekday: isNew ? '1' : String(slot.weekday),
    startTime: isNew ? '09:00' : slot.startTime,
    endTime: isNew ? '10:00' : slot.endTime,
    effectiveFrom: isNew ? todayIst() : slot.effectiveFrom,
    effectiveTo: isNew ? '' : (slot.effectiveTo ?? ''),
  });
  const batchesQuery = useQuery({
    queryKey: ['batches'],
    queryFn: () => api.get<{ items: Batch[] }>('/batches'),
  });
  const batch = batchesQuery.data?.items.find((b) => b.id === Number(form.batchId));

  // Picking a subject fills in the batch's teacher for it.
  function pickSubject(subjectId: string) {
    const t = batch?.teachers.find((x) => x.subjectId === Number(subjectId));
    setForm((f) => ({ ...f, subjectId, teacherId: t ? String(t.teacherId) : f.teacherId }));
  }
  function pickBatch(batchId: string) {
    const b = batchesQuery.data?.items.find((x) => x.id === Number(batchId));
    setForm((f) => ({ ...f, batchId, roomId: f.roomId || String(b?.defaultRoomId ?? '') }));
  }

  const body: SlotBody | null =
    form.batchId && form.subjectId && form.teacherId
      ? {
          batchId: Number(form.batchId),
          subjectId: Number(form.subjectId),
          teacherId: Number(form.teacherId),
          roomId: form.roomId ? Number(form.roomId) : null,
          weekday: Number(form.weekday),
          startTime: form.startTime,
          endTime: form.endTime,
          effectiveFrom: form.effectiveFrom,
          effectiveTo: form.effectiveTo || null,
        }
      : null;
  const debounced = useDebounced(body);
  const check = useQuery({
    queryKey: ['slot-check', debounced, isNew ? 0 : slot.id],
    enabled: !!debounced && debounced.endTime > debounced.startTime,
    queryFn: () =>
      api.post<{ clashes: Clash[] }>(
        `/timetable/slots/check${isNew ? '' : `?excludeId=${slot.id}`}`,
        debounced,
      ),
    retry: false,
  });
  const save = useSave({
    fn: (b: SlotBody) =>
      isNew ? api.post('/timetable/slots', b) : api.put(`/timetable/slots/${slot.id}`, b),
    success: isNew ? 'Added to the timetable' : 'Timetable updated',
    invalidate: [['slots'], ['sessions']],
    onDone: onClose,
  });
  const clashes = check.data?.clashes ?? [];
  const subjectOptions = lookups.data?.subjects ?? [];

  function submit(e: FormEvent) {
    e.preventDefault();
    if (body) save.mutate(body);
  }

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={isNew ? 'Add a weekly class' : 'Change weekly class'}
      description="It repeats every week between the dates you set."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="slot-form"
            loading={save.isPending}
            disabled={!body || clashes.length > 0}
          >
            Save
          </Button>
        </>
      }
    >
      <form id="slot-form" className="space-y-4" onSubmit={submit}>
        <FormGrid>
          <Select
            label="Batch"
            required
            value={form.batchId}
            onChange={(e) => pickBatch(e.target.value)}
            placeholder="Pick a batch"
            options={toOptions(lookups.data?.batches)}
          />
          <Select
            label="Subject"
            required
            value={form.subjectId}
            onChange={(e) => pickSubject(e.target.value)}
            placeholder="Pick a subject"
            options={toOptions(subjectOptions)}
          />
        </FormGrid>
        <FormGrid>
          <Select
            label="Teacher"
            required
            value={form.teacherId}
            onChange={(e) => setForm({ ...form, teacherId: e.target.value })}
            placeholder="Pick a teacher"
            options={toOptions(lookups.data?.teachers)}
          />
          <Select
            label="Room"
            value={form.roomId}
            onChange={(e) => setForm({ ...form, roomId: e.target.value })}
            placeholder="No room (online)"
            options={(lookups.data?.rooms ?? [])
              .filter((r) => !batch || r.centreId === batch.centreId)
              .map((r) => ({ value: r.id, label: `${r.name} · ${r.capacity} seats` }))}
          />
        </FormGrid>
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Day</p>
          <div className="grid grid-cols-7 gap-1.5">
            {([1, 2, 3, 4, 5, 6, 7] as Weekday[]).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setForm({ ...form, weekday: String(d) })}
                className={cn(
                  'rounded-lg py-2 text-sm font-medium transition',
                  form.weekday === String(d)
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                )}
              >
                {WEEKDAY_LABELS[d].slice(0, 3)}
              </button>
            ))}
          </div>
        </div>
        <FormGrid cols={2}>
          <Input
            label="Starts at"
            type="time"
            value={form.startTime}
            onChange={(e) => setForm({ ...form, startTime: e.target.value })}
            required
          />
          <Input
            label="Ends at"
            type="time"
            value={form.endTime}
            onChange={(e) => setForm({ ...form, endTime: e.target.value })}
            required
          />
        </FormGrid>
        <FormGrid cols={2}>
          <Input
            label="From"
            type="date"
            value={form.effectiveFrom}
            onChange={(e) => setForm({ ...form, effectiveFrom: e.target.value })}
            required
          />
          <Input
            label="Until"
            type="date"
            hint="Leave empty to run until the batch ends."
            value={form.effectiveTo}
            onChange={(e) => setForm({ ...form, effectiveTo: e.target.value })}
          />
        </FormGrid>
        {clashes.length ? (
          <ClashAlert clashes={clashes} />
        ) : body && check.isSuccess ? (
          <p className="flex items-center gap-2 text-sm text-emerald-700">
            <CheckCircle2 className="size-4" /> No clashes with teachers, rooms or the batch.
          </p>
        ) : null}
        {save.error ? <ClashAlert error={save.error} /> : null}
      </form>
    </Modal>
  );
}

function ExtraClassModal({ onClose, defaultBatch }: { onClose: () => void; defaultBatch: string }) {
  const lookups = useLookups();
  const [form, setForm] = useState({
    batchId: defaultBatch,
    subjectId: '',
    teacherId: '',
    roomId: '',
    date: todayIst(),
    startTime: '16:00',
    endTime: '17:00',
    notes: '',
  });
  const save = useSave({
    fn: () =>
      api.post('/timetable/sessions', {
        batchId: Number(form.batchId),
        subjectId: Number(form.subjectId),
        teacherId: Number(form.teacherId),
        roomId: form.roomId ? Number(form.roomId) : null,
        date: form.date,
        startTime: form.startTime,
        endTime: form.endTime,
        notes: form.notes,
      }),
    success: 'Extra class added',
    invalidate: [['sessions']],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="Extra class"
      description="A one-off class, such as a doubt session or a make-up class."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="extra-form" loading={save.isPending}>
            Add class
          </Button>
        </>
      }
    >
      <form
        id="extra-form"
        className="space-y-4"
        onSubmit={(e) => (e.preventDefault(), save.mutate(undefined))}
      >
        <FormGrid>
          <Select
            label="Batch"
            required
            value={form.batchId}
            onChange={(e) => setForm({ ...form, batchId: e.target.value })}
            placeholder="Pick a batch"
            options={toOptions(lookups.data?.batches)}
          />
          <Select
            label="Subject"
            required
            value={form.subjectId}
            onChange={(e) => setForm({ ...form, subjectId: e.target.value })}
            placeholder="Pick a subject"
            options={toOptions(lookups.data?.subjects)}
          />
        </FormGrid>
        <FormGrid>
          <Select
            label="Teacher"
            required
            value={form.teacherId}
            onChange={(e) => setForm({ ...form, teacherId: e.target.value })}
            placeholder="Pick a teacher"
            options={toOptions(lookups.data?.teachers)}
          />
          <Select
            label="Room"
            value={form.roomId}
            onChange={(e) => setForm({ ...form, roomId: e.target.value })}
            placeholder="No room"
            options={(lookups.data?.rooms ?? []).map((r) => ({ value: r.id, label: r.name }))}
          />
        </FormGrid>
        <FormGrid cols={3}>
          <Input
            label="Date"
            type="date"
            value={form.date}
            onChange={(e) => setForm({ ...form, date: e.target.value })}
            required
          />
          <Input
            label="From"
            type="time"
            value={form.startTime}
            onChange={(e) => setForm({ ...form, startTime: e.target.value })}
            required
          />
          <Input
            label="To"
            type="time"
            value={form.endTime}
            onChange={(e) => setForm({ ...form, endTime: e.target.value })}
            required
          />
        </FormGrid>
        <Input
          label="Note"
          placeholder="Doubt session before the unit test"
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
        />
        <ClashAlert error={save.error} />
      </form>
    </Modal>
  );
}
