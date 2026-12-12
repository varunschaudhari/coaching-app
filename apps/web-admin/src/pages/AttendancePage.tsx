import {
  addDays,
  ATTENDANCE_LABELS,
  ATTENDANCE_STATUSES,
  type AttendanceOverview,
  type AttendanceReport,
  type AttendanceStatus,
  type SessionAttendance,
} from '@coaching/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  CalendarCheck,
  CalendarClock,
  CheckCheck,
  CircleAlert,
  Clock,
  Download,
  MapPin,
  MessageSquareText,
  Percent,
  QrCode,
  Save,
  TriangleAlert,
  User,
  UsersRound,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { toast } from 'sonner';
import {
  attendanceKey,
  PercentPill,
  percentTone,
  STATUS_SHORT,
  STATUS_TONE,
} from '../components/attendance';
import { QrAttendanceModal } from '../components/QrAttendance';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  ButtonLink,
  Card,
  DataTable,
  EmptyState,
  Input,
  PageHeader,
  ProgressBar,
  SearchInput,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Toolbar,
  type Column,
} from '../components/ui';
import { cn } from '../components/ui/cn';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime, formatTime, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';

type Tab = 'day' | 'report';

export function AttendancePage() {
  const [tab, setTab] = useState<Tab>('day');
  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Attendance"
        description="Take attendance class by class. Parents hear about absences the same day."
      />
      <Tabs<Tab>
        className="mb-6"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'day', label: 'By day' },
          { value: 'report', label: 'Batch report' },
        ]}
      />
      {tab === 'day' ? <DayView /> : <ReportView />}
    </>
  );
}

// ---------------- By day ----------------

function DayView() {
  const [date, setDate] = useState(todayIst());
  const q = useQuery({
    queryKey: [...attendanceKey, 'overview', date],
    queryFn: () => api.get<AttendanceOverview>('/attendance/overview', { date }),
  });
  const d = q.data;
  const live = d?.sessions.filter((s) => s.status !== 'cancelled') ?? [];
  const marked = live.filter((s) => s.marked).length;
  const future = date > todayIst();

  return (
    <div className="space-y-6">
      <Toolbar>
        <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, -1))}>
          Previous day
        </Button>
        <Input
          type="date"
          aria-label="Date"
          value={date}
          onChange={(e) => e.target.value && setDate(e.target.value)}
          className="w-44"
        />
        <Button variant="secondary" size="sm" onClick={() => setDate(addDays(date, 1))}>
          Next day
        </Button>
        {date !== todayIst() ? (
          <Button variant="ghost" size="sm" onClick={() => setDate(todayIst())}>
            Today
          </Button>
        ) : null}
      </Toolbar>
      <Alert>{q.error ? errorMessage(q.error) : null}</Alert>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Classes" value={d ? live.length : '–'} icon={CalendarClock} />
        <StatCard
          label="Marked"
          value={d ? `${marked}/${live.length}` : '–'}
          icon={CheckCheck}
          tone={live.length && marked === live.length ? 'success' : 'warning'}
        />
        <StatCard
          label="Attendance"
          value={d?.counts.percent != null ? `${d.counts.percent}%` : '–'}
          icon={Percent}
          tone="info"
          hint={d ? `${d.counts.absent} absent` : undefined}
        />
        <StatCard
          label="Waiting from the last week"
          value={d ? d.unmarked.length : '–'}
          icon={CircleAlert}
          tone={d?.unmarked.length ? 'danger' : 'success'}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-3 xl:col-span-2">
          {q.isPending ? (
            <Skeleton className="h-64" />
          ) : !live.length && !d?.sessions.length ? (
            <Card>
              <EmptyState
                icon={CalendarCheck}
                title="No classes on this day"
                description="Classes come from the weekly timetable."
              />
            </Card>
          ) : (
            d?.sessions.map((s) => (
              <div
                key={s.sessionId}
                className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center"
              >
                <div
                  className="hidden h-12 w-1.5 shrink-0 rounded-full sm:block"
                  style={{ background: s.subjectColor ?? '#94a3b8' }}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-slate-900">{s.subjectName}</p>
                    <span className="text-sm text-slate-500">· {s.batchName}</span>
                    {s.status === 'cancelled' ? <Badge tone="neutral">Cancelled</Badge> : null}
                  </div>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {formatTime(s.startTime)} to {formatTime(s.endTime)} · {s.teacherName}
                  </p>
                  {s.marked ? (
                    <div className="mt-2 flex items-center gap-3">
                      <ProgressBar
                        className="max-w-56 flex-1"
                        value={s.expected ? (s.present / s.expected) * 100 : 0}
                        tone="success"
                      />
                      <span className="text-xs text-slate-600 tabular-nums">
                        {s.present} present · {s.absent} absent
                      </span>
                    </div>
                  ) : null}
                </div>
                {s.status === 'cancelled' ? null : s.marked ? (
                  <ButtonLink
                    to={`/attendance/${s.sessionId}`}
                    variant="secondary"
                    size="sm"
                    icon={CheckCheck}
                  >
                    View
                  </ButtonLink>
                ) : future ? (
                  <Badge tone="neutral">Upcoming</Badge>
                ) : (
                  <ButtonLink to={`/attendance/${s.sessionId}`} size="sm" icon={UsersRound}>
                    Take attendance
                  </ButtonLink>
                )}
              </div>
            ))
          )}
        </div>

        <Card
          title="Still to mark"
          description="Past classes from the last 7 days with no attendance."
          padded={false}
        >
          {!d?.unmarked.length ? (
            <p className="px-5 py-8 text-center text-sm text-slate-500">
              {q.isPending ? 'Loading…' : 'Everything is marked.'}
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {d.unmarked.map((u) => (
                <li key={u.sessionId}>
                  <Link
                    to={`/attendance/${u.sessionId}`}
                    className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {u.subjectName} · {u.batchName}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDate(u.date, true)} · {u.teacherName}
                      </p>
                    </div>
                    <Badge tone="warning">Mark</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

// ---------------- Batch report ----------------

function ReportView() {
  const lookups = useLookups();
  const [batchId, setBatchId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [from, setFrom] = useState(addDays(todayIst(), -29));
  const [to, setTo] = useState(todayIst());
  const [downloading, setDownloading] = useState(false);
  const batch = batchId || String(lookups.data?.batches[0]?.id ?? '');
  const query = { batchId: batch, from, to, subjectId: subjectId || undefined };
  const q = useQuery({
    queryKey: [...attendanceKey, 'report', query],
    queryFn: () => api.get<AttendanceReport>('/attendance/report', query),
    enabled: Boolean(batch) && from <= to,
  });
  const r = q.data;
  const low = r?.rows.filter((x) => x.percent !== null && x.percent < r.lowPercent).length ?? 0;

  const download = async () => {
    setDownloading(true);
    try {
      const res = await api.raw(
        `/attendance/report.csv?${new URLSearchParams(
          Object.entries(query).filter((e): e is [string, string] => Boolean(e[1])),
        )}`,
      );
      const name =
        res.headers.get('content-disposition')?.match(/filename="(.+)"/)?.[1] ?? 'attendance.csv';
      const href = URL.createObjectURL(await res.blob());
      const link = Object.assign(document.createElement('a'), { href, download: name });
      link.click();
      URL.revokeObjectURL(href);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  const columns: Column<AttendanceReport['rows'][number]>[] = [
    {
      key: 'name',
      header: 'Student',
      sort: (x) => x.name,
      cell: (x) => (
        <Link to={`/students/${x.studentId}`} className="flex items-center gap-3">
          <Avatar name={x.name} size="sm" />
          <div>
            <p className="font-medium text-slate-900 hover:text-brand-700">{x.name}</p>
            <p className="text-xs text-slate-500">{x.admissionNo}</p>
          </div>
        </Link>
      ),
    },
    {
      key: 'present',
      header: 'Present',
      align: 'right',
      sort: (x) => x.present,
      cell: (x) => x.present,
    },
    { key: 'late', header: 'Late', align: 'right', sort: (x) => x.late, cell: (x) => x.late },
    {
      key: 'absent',
      header: 'Absent',
      align: 'right',
      sort: (x) => x.absent,
      cell: (x) => x.absent,
    },
    {
      key: 'excused',
      header: ATTENDANCE_LABELS.excused,
      align: 'right',
      sort: (x) => x.excused,
      cell: (x) => x.excused,
    },
    {
      key: 'percent',
      header: 'Attendance',
      sort: (x) => x.percent ?? -1,
      cell: (x) => (
        <div className="flex min-w-40 items-center gap-3">
          <ProgressBar
            className="flex-1"
            value={x.percent ?? 0}
            tone={percentTone(x.percent, r?.lowPercent)}
          />
          <PercentPill value={x.percent} low={r?.lowPercent} />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <Card>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <Select
            label="Batch"
            value={batch}
            onChange={(e) => setBatchId(e.target.value)}
            options={toOptions(lookups.data?.batches)}
            className="lg:col-span-2"
          />
          <Select
            label="Subject"
            value={subjectId}
            onChange={(e) => setSubjectId(e.target.value)}
            options={toOptions(lookups.data?.subjects)}
            placeholder="All subjects"
          />
          <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input
            label="To"
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            error={from > to ? 'Pick a date after "From"' : undefined}
          />
        </div>
      </Card>
      <Alert>{q.error ? errorMessage(q.error) : null}</Alert>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Classes marked" value={r ? r.sessions : '–'} icon={CalendarCheck} />
        <StatCard
          label="Average attendance"
          value={r?.average != null ? `${r.average}%` : '–'}
          icon={Percent}
          tone="info"
        />
        <StatCard
          label="Students"
          value={r ? r.rows.length : '–'}
          icon={UsersRound}
          tone="violet"
        />
        <StatCard
          label={`Below ${r?.lowPercent ?? 75}%`}
          value={r ? low : '–'}
          icon={TriangleAlert}
          tone={low ? 'danger' : 'success'}
          hint={low ? 'Worth a call to parents' : undefined}
        />
      </div>

      <Card
        title={r ? `${r.batchName}` : 'Students'}
        description={r ? `${formatDate(r.from)} to ${formatDate(r.to)}, lowest first` : undefined}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={Download}
            loading={downloading}
            disabled={!r}
            onClick={() => void download()}
          >
            Download CSV
          </Button>
        }
        padded={false}
      >
        <DataTable
          columns={columns}
          rows={r?.rows}
          rowKey={(x) => x.studentId}
          loading={q.isPending && Boolean(batch)}
          empty={
            <EmptyState
              icon={UsersRound}
              title="No students in this batch"
              description="Students appear once they are admitted to the batch."
            />
          }
        />
      </Card>
    </div>
  );
}

// ---------------- One class ----------------

export function MarkAttendancePage() {
  const { sessionId } = useParams();
  const q = useQuery({
    queryKey: [...attendanceKey, 'session', Number(sessionId)],
    queryFn: () => api.get<SessionAttendance>(`/attendance/sessions/${sessionId}`),
  });
  if (q.error) {
    return (
      <>
        <BackLink />
        <Alert>{errorMessage(q.error)}</Alert>
      </>
    );
  }
  if (!q.data) return <Skeleton className="h-96" />;
  // Re-mounting on save resets the sheet to what the server now holds.
  return <Sheet key={`${q.data.session.id}:${q.dataUpdatedAt}`} data={q.data} />;
}

function BackLink() {
  return (
    <Link
      to="/attendance"
      className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800"
    >
      <ArrowLeft className="size-4" /> Attendance
    </Link>
  );
}

type Marks = Record<number, { status: AttendanceStatus | null; note: string }>;

function Sheet({ data }: { data: SessionAttendance }) {
  const s = data.session;
  const [marks, setMarks] = useState<Marks>(() =>
    Object.fromEntries(
      data.students.map((st) => [st.studentId, { status: st.status, note: st.note ?? '' }]),
    ),
  );
  const [search, setSearch] = useState('');
  const [noteFor, setNoteFor] = useState<number | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const qc = useQueryClient();
  const editable = data.editable;

  const counts = useMemo(() => {
    const c = { present: 0, absent: 0, late: 0, excused: 0, unmarked: 0 };
    for (const m of Object.values(marks)) c[m.status ?? 'unmarked']++;
    return c;
  }, [marks]);
  const dirty = data.students.some((st) => {
    const m = marks[st.studentId];
    return m?.status !== st.status || (m?.note ?? '') !== (st.note ?? '');
  });

  const set = (id: number, patch: Partial<Marks[number]>) =>
    setMarks((prev) => ({ ...prev, [id]: { ...prev[id]!, ...patch } }));
  const markAll = (status: AttendanceStatus) =>
    setMarks((prev) =>
      Object.fromEntries(
        Object.entries(prev).map(([id, m]) => [id, { ...m, status: m.status ?? status }]),
      ),
    );

  const save = useSave({
    fn: () =>
      api.put<{ alerted: number }>(`/attendance/sessions/${s.id}`, {
        entries: Object.entries(marks)
          .filter(([, m]) => m.status)
          .map(([id, m]) => ({
            studentId: Number(id),
            status: m.status,
            note: m.note || undefined,
          })),
      }),
    success: (r) =>
      r.alerted
        ? `Attendance saved. ${r.alerted} ${r.alerted === 1 ? 'family was' : 'families were'} told about the absence.`
        : 'Attendance saved.',
    invalidate: [attendanceKey],
  });

  const shown = data.students.filter(
    (st) =>
      !search ||
      st.name.toLowerCase().includes(search.toLowerCase()) ||
      st.admissionNo.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="pb-24">
      <QrAttendanceModal
        sessionId={s.id}
        title={`${s.subjectName} · ${s.batchName}`}
        open={qrOpen}
        onClose={() => {
          setQrOpen(false);
          void qc.invalidateQueries({ queryKey: attendanceKey });
        }}
      />
      <BackLink />
      <PageHeader
        eyebrow={`${s.batchName} · ${formatDate(s.date)}`}
        title={`${s.subjectName} attendance`}
        description={
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-4" /> {formatTime(s.startTime)} to {formatTime(s.endTime)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <User className="size-4" /> {s.teacherName}
            </span>
            {s.roomName ? (
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="size-4" /> {s.roomName}
              </span>
            ) : null}
          </span>
        }
        actions={
          editable ? (
            <div className="flex flex-wrap gap-2">
              {s.date === todayIst() ? (
                <Button icon={QrCode} onClick={() => setQrOpen(true)}>
                  Show QR code
                </Button>
              ) : null}
              <Button variant="secondary" icon={CheckCheck} onClick={() => markAll('present')}>
                Everyone else present
              </Button>
            </div>
          ) : null
        }
      />

      {s.status === 'cancelled' ? (
        <Alert tone="warning" title="This class was cancelled">
          {s.cancelReason}
        </Alert>
      ) : !editable && s.date > todayIst() ? (
        <Alert tone="info">Attendance opens on the day of the class.</Alert>
      ) : !editable ? (
        <Alert tone="info">
          Attendance for this class can no longer be changed by teachers. Ask the owner if a
          correction is needed.
        </Alert>
      ) : null}
      <Alert>{save.error ? errorMessage(save.error) : null}</Alert>

      <div className="mb-4 mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {(['present', 'late', 'absent', 'excused'] as const).map((st) => (
          <div key={st} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
            <p className="text-xs text-slate-500">{ATTENDANCE_LABELS[st]}</p>
            <p className="text-xl font-semibold text-slate-900 tabular-nums">{counts[st]}</p>
          </div>
        ))}
        <div className="rounded-xl border border-dashed border-slate-300 px-4 py-3">
          <p className="text-xs text-slate-500">Not marked</p>
          <p className="text-xl font-semibold text-slate-900 tabular-nums">{counts.unmarked}</p>
        </div>
      </div>

      <Card padded={false}>
        <div className="border-b border-slate-100 px-4 py-3">
          <SearchInput value={search} onChange={setSearch} placeholder="Find a student" />
        </div>
        {!data.students.length ? (
          <EmptyState
            icon={UsersRound}
            title="No students in this batch on this day"
            description="Students admitted to the batch show up here."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {shown.map((st) => {
              const m = marks[st.studentId]!;
              return (
                <li key={st.studentId} className="px-4 py-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar name={st.name} />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-900">{st.name}</p>
                        <p className="flex items-center gap-2 text-xs text-slate-500">
                          {st.admissionNo}
                          {st.percent30 !== null ? (
                            <span title="Last 30 days">
                              · <PercentPill value={st.percent30} />
                            </span>
                          ) : null}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div
                        role="radiogroup"
                        aria-label={`Attendance for ${st.name}`}
                        className="inline-flex rounded-xl bg-slate-100 p-1"
                      >
                        {ATTENDANCE_STATUSES.map((status) => {
                          const on = m.status === status;
                          return (
                            <button
                              key={status}
                              type="button"
                              role="radio"
                              aria-checked={on}
                              title={ATTENDANCE_LABELS[status]}
                              disabled={!editable}
                              onClick={() => set(st.studentId, { status })}
                              className={cn(
                                'min-w-10 rounded-lg px-2.5 py-1.5 text-sm font-semibold transition',
                                'disabled:cursor-not-allowed',
                                !on && 'text-slate-500 hover:bg-white hover:text-slate-800',
                                on && status === 'present' && 'bg-emerald-500 text-white shadow-sm',
                                on && status === 'absent' && 'bg-red-500 text-white shadow-sm',
                                on && status === 'late' && 'bg-amber-500 text-white shadow-sm',
                                on && status === 'excused' && 'bg-sky-500 text-white shadow-sm',
                              )}
                            >
                              {STATUS_SHORT[status]}
                            </button>
                          );
                        })}
                      </div>
                      <button
                        type="button"
                        aria-label={`Note for ${st.name}`}
                        disabled={!editable && !m.note}
                        onClick={() => setNoteFor(noteFor === st.studentId ? null : st.studentId)}
                        className={cn(
                          'rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700',
                          m.note && 'text-brand-600',
                        )}
                      >
                        <MessageSquareText className="size-4" />
                      </button>
                    </div>
                  </div>
                  {noteFor === st.studentId || (m.note && !editable) ? (
                    <Input
                      className="mt-3"
                      placeholder="Note, for example: Left early for a doctor's visit"
                      value={m.note}
                      maxLength={200}
                      disabled={!editable}
                      onChange={(e) => set(st.studentId, { note: e.target.value })}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {data.demos.length ? (
        <Card className="mt-6" title="Demo students in this class">
          <ul className="flex flex-wrap gap-2">
            {data.demos.map((d) => (
              <li key={d.id}>
                <Badge tone="info">{d.name}</Badge>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/90 backdrop-blur lg:left-64">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-6 py-3">
          <p className="text-sm text-slate-500">
            {data.markedAt
              ? `Saved by ${data.markedByName ?? 'staff'} on ${formatDateTime(data.markedAt)}`
              : 'Not saved yet'}
            {dirty ? (
              <span className="ml-2 font-medium text-amber-600">· Unsaved changes</span>
            ) : null}
          </p>
          <div className="flex items-center gap-3">
            <div className="hidden gap-1.5 sm:flex">
              {(['present', 'absent'] as const).map((st) => (
                <Badge key={st} tone={STATUS_TONE[st]} dot>
                  {counts[st]} {ATTENDANCE_LABELS[st].toLowerCase()}
                </Badge>
              ))}
            </div>
            {editable ? (
              <Button
                icon={Save}
                loading={save.isPending}
                disabled={counts.unmarked === data.students.length || (!dirty && !!data.markedAt)}
                onClick={() => {
                  if (counts.unmarked) {
                    toast.warning(
                      `${counts.unmarked} not marked yet. Mark them or tap "Everyone else present".`,
                    );
                    return;
                  }
                  save.mutate(undefined);
                }}
              >
                Save attendance
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
