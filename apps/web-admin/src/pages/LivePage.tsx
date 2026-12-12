import {
  addDays,
  LIVE_PROVIDER_LABELS,
  WEEKDAY_LABELS,
  type LiveClassDetail,
  type LiveClassRow,
  type LiveLink,
  type LiveLinkBody,
  type LiveProvider,
  type TimetableSlot,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Copy,
  ExternalLink,
  Link2,
  Plus,
  Trash2,
  UsersRound,
  Video,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Drawer,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  Select,
  Skeleton,
  StatCard,
  Toggle,
  Toolbar,
  cn,
  type Column,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';

const liveKey = ['live'] as const;

const PROVIDER_TONE: Record<LiveProvider, Tone> = {
  zoom: 'info',
  meet: 'success',
  youtube: 'danger',
  teams: 'brand',
  other: 'neutral',
};

function mondayOf(day: string) {
  const wd = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((wd + 6) % 7));
}

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });
}

// ---------------- The link form ----------------

function LinkModal({
  title,
  description,
  initial,
  onClose,
  save,
}: {
  title: string;
  description: string;
  initial: LiveLink | null;
  onClose: () => void;
  save: (body: LiveLinkBody) => Promise<unknown>;
}) {
  const [url, setUrl] = useState(initial?.url ?? '');
  const [passcode, setPasscode] = useState(initial?.passcode ?? '');
  const [auto, setAuto] = useState(initial?.autoAttendance ?? true);
  const mutation = useSave({
    fn: () => save({ url: url.trim(), passcode: passcode.trim() || null, autoAttendance: auto }),
    success: 'Meeting link saved',
    invalidate: [liveKey, ['sessions']],
    onDone: onClose,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate(undefined);
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="live-link" loading={mutation.isPending} disabled={!url}>
            Save link
          </Button>
        </>
      }
    >
      <form id="live-link" onSubmit={submit} className="space-y-4">
        {mutation.error ? <Alert tone="danger">{errorMessage(mutation.error)}</Alert> : null}
        <Input
          label="Meeting link"
          placeholder="https://us06web.zoom.us/j/… or https://meet.google.com/…"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          hint="Zoom, Google Meet, YouTube Live or Teams. Students get it from the app when the class is about to start."
          required
          autoFocus
        />
        <Input
          label="Passcode (if any)"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
          maxLength={50}
        />
        <Toggle
          checked={auto}
          onChange={setAuto}
          label="Mark attendance from who joined"
          description="Once the class ends, students who tapped Join are marked present (or late), the rest absent. If the teacher marks attendance first, theirs stays."
        />
      </form>
    </Modal>
  );
}

// ---------------- Weekly links from the timetable ----------------

function SlotPicker({ onClose }: { onClose: () => void }) {
  const lookups = useLookups();
  const [batchId, setBatchId] = useState('');
  const [slot, setSlot] = useState<TimetableSlot | null>(null);
  const slots = useQuery({
    queryKey: ['timetable-slots', batchId],
    queryFn: () =>
      api.get<{ items: TimetableSlot[] }>('/timetable/slots', {
        batchId: batchId || undefined,
        activeOn: todayIst(),
      }),
  });
  const existing = useQuery({
    queryKey: [...liveKey, 'slot', slot?.id],
    queryFn: () => api.get<{ link: LiveLink | null }>(`/timetable/slots/${slot!.id}/live`),
    enabled: !!slot,
  });

  if (slot && existing.isSuccess) {
    return (
      <LinkModal
        title={`${slot.subjectName} · ${slot.batchName}`}
        description={`Every ${WEEKDAY_LABELS[slot.weekday as keyof typeof WEEKDAY_LABELS]} at ${slot.startTime}, with ${slot.teacherName}. Use a recurring meeting so the link stays the same.`}
        initial={existing.data.link}
        onClose={onClose}
        save={(body) => api.put(`/timetable/slots/${slot.id}/live`, body)}
      />
    );
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Hold a weekly class online"
      description="Pick the class from the timetable. Its link is used every week until you remove it."
      size="lg"
    >
      <div className="space-y-4">
        <Select
          label="Batch"
          value={batchId}
          placeholder="All batches"
          onChange={(e) => setBatchId(e.target.value)}
          options={toOptions(lookups.data?.batches)}
        />
        {slots.isPending ? (
          <Skeleton className="h-40" />
        ) : slots.data?.items.length ? (
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
            {slots.data.items.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => setSlot(s)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50"
                >
                  <span
                    className="inline-block size-2.5 rounded-full"
                    style={{ background: s.subjectColor ?? '#94a3b8' }}
                  />
                  <span className="w-24 shrink-0 text-sm text-slate-500">
                    {WEEKDAY_LABELS[s.weekday as keyof typeof WEEKDAY_LABELS]} {s.startTime}
                  </span>
                  <span className="flex-1 text-sm font-medium text-slate-800">
                    {s.subjectName} · {s.batchName}
                  </span>
                  <span className="text-xs text-slate-500">{s.teacherName}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-500">
            No weekly classes in the timetable for this batch.
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------------- One class ----------------

function LiveDrawer({ row, onClose }: { row: LiveClassRow; onClose: () => void }) {
  const [editing, setEditing] = useState<'class' | 'weekly' | null>(null);
  const [removing, setRemoving] = useState(false);
  const [recording, setRecording] = useState('');
  const detail = useQuery({
    queryKey: [...liveKey, 'detail', row.sessionId],
    queryFn: () => api.get<LiveClassDetail>(`/sessions/${row.sessionId}/live`),
  });
  const d = detail.data;
  const remove = useSave({
    fn: () =>
      d?.link?.scope === 'weekly' && row.slotId
        ? api.del(`/timetable/slots/${row.slotId}/live`)
        : api.del(`/sessions/${row.sessionId}/live`),
    success: 'Link removed',
    invalidate: [liveKey],
    onDone: onClose,
  });
  const share = useSave({
    fn: () => api.post(`/sessions/${row.sessionId}/live/recording`, { url: recording.trim() }),
    success: 'Recording shared in Study material',
    invalidate: [liveKey, ['materials']],
    onDone: () => setRecording(''),
  });
  const over =
    `${row.date} ${row.endTime}` < `${todayIst()} ${new Date().toTimeString().slice(0, 5)}`;

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={`${row.subjectName} · ${row.batchName}`}
      description={`${formatDate(row.date)}, ${row.startTime} to ${row.endTime} · ${row.teacherName}`}
    >
      {detail.isError ? <Alert tone="danger">{errorMessage(detail.error)}</Alert> : null}
      {!d ? (
        <Skeleton className="h-64" />
      ) : (
        <div className="space-y-6">
          {d.link ? (
            <Card
              title={
                <span className="inline-flex items-center gap-2">
                  <Link2 className="size-4 text-brand-600" />
                  {LIVE_PROVIDER_LABELS[d.link.provider]}
                </span>
              }
              description={
                d.link.scope === 'weekly'
                  ? 'The weekly link from the timetable'
                  : 'A link for this class only'
              }
            >
              <p className="truncate rounded-lg bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700">
                {d.link.url}
              </p>
              {d.link.passcode ? (
                <p className="mt-2 text-sm text-slate-600">
                  Passcode <span className="font-mono font-medium">{d.link.passcode}</span>
                </p>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                <Button
                  size="sm"
                  icon={ExternalLink}
                  onClick={() => window.open(d.link!.url, '_blank', 'noopener')}
                >
                  Start class
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Copy}
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(d.link!.url)
                      .then(() => toast.success('Link copied'))
                  }
                >
                  Copy
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setEditing('class')}>
                  {d.link.scope === 'class' ? 'Change link' : 'Different link today'}
                </Button>
                {row.slotId ? (
                  <Button size="sm" variant="secondary" onClick={() => setEditing('weekly')}>
                    Weekly link
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setRemoving(true)}>
                  Remove
                </Button>
              </div>
            </Card>
          ) : null}

          <Card
            title={
              <span className="inline-flex items-center gap-2">
                <UsersRound className="size-4 text-brand-600" /> Who joined
              </span>
            }
            description={
              d.autoMarkedAt
                ? `Attendance was filled from joins at ${formatDateTime(d.autoMarkedAt)}.`
                : row.attendanceMarked
                  ? 'The teacher marked attendance for this class.'
                  : d.link?.autoAttendance
                    ? 'Attendance fills from joins after the class ends.'
                    : 'Attendance is marked by the teacher.'
            }
          >
            <div className="mb-4 flex items-center gap-3">
              <ProgressBar
                value={d.roster ? (d.joined / d.roster) * 100 : 0}
                tone={d.roster && d.joined / d.roster >= 0.75 ? 'success' : 'warning'}
              />
              <span className="shrink-0 text-sm font-medium text-slate-700">
                {d.joined} of {d.roster}
              </span>
            </div>
            <ul className="divide-y divide-slate-100">
              {d.attendees.map((a) => (
                <li key={a.studentId} className="flex items-center gap-3 py-2">
                  <span
                    className={cn(
                      'size-2 rounded-full',
                      !a.firstJoinAt ? 'bg-slate-300' : a.late ? 'bg-amber-500' : 'bg-emerald-500',
                    )}
                  />
                  <span className="flex-1 text-sm text-slate-800">
                    {a.name}
                    <span className="ml-2 text-xs text-slate-400">{a.admissionNo}</span>
                  </span>
                  {a.firstJoinAt ? (
                    <span className="text-xs text-slate-500">
                      {clock(a.firstJoinAt)}
                      {a.joins > 1 ? ` · ${a.joins} times` : ''}
                      {a.late ? (
                        <Badge tone="warning" className="ml-2">
                          Late
                        </Badge>
                      ) : null}
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">Did not join</span>
                  )}
                </li>
              ))}
            </ul>
          </Card>

          <Card
            title={
              <span className="inline-flex items-center gap-2">
                <Clapperboard className="size-4 text-brand-600" /> Recording
              </span>
            }
            description="Paste the YouTube link (unlisted) and it goes to this batch in Study material."
          >
            {d.recordingMaterialId ? (
              <p className="mb-3 inline-flex items-center gap-2 text-sm text-emerald-700">
                <CheckCircle2 className="size-4" /> Shared with the batch. A new link replaces it.
              </p>
            ) : null}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                share.mutate(undefined);
              }}
            >
              <Input
                className="flex-1"
                placeholder="https://youtu.be/…"
                value={recording}
                onChange={(e) => setRecording(e.target.value)}
                error={share.error ? errorMessage(share.error) : null}
              />
              <Button type="submit" loading={share.isPending} disabled={!recording || !over}>
                Share
              </Button>
            </form>
          </Card>
        </div>
      )}
      {editing === 'class' ? (
        <LinkModal
          title="Link for this class"
          description={`${formatDate(row.date)} only. The weekly link stays for other weeks.`}
          initial={d?.link?.scope === 'class' ? d.link : null}
          onClose={() => setEditing(null)}
          save={(body) => api.put(`/sessions/${row.sessionId}/live`, body)}
        />
      ) : null}
      {editing === 'weekly' && row.slotId ? (
        <LinkModal
          title="Weekly link"
          description="Used for every class of this slot in the timetable."
          initial={d?.link?.scope === 'weekly' ? d.link : null}
          onClose={() => setEditing(null)}
          save={(body) => api.put(`/timetable/slots/${row.slotId}/live`, body)}
        />
      ) : null}
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        danger
        title="Remove the meeting link?"
        description={
          d?.link?.scope === 'weekly'
            ? 'Every class of this weekly slot goes back to being held in the room.'
            : 'This class goes back to the weekly link, or to the room if there is none.'
        }
        confirmLabel="Remove link"
      />
    </Drawer>
  );
}

// ---------------- The page ----------------

export function LivePage() {
  const lookups = useLookups();
  const [week, setWeek] = useState(() => mondayOf(todayIst()));
  const [batchId, setBatchId] = useState('');
  const [open, setOpen] = useState<LiveClassRow | null>(null);
  const [adding, setAdding] = useState(false);
  const to = addDays(week, 6);
  const list = useQuery({
    queryKey: [...liveKey, 'list', week, batchId],
    queryFn: () =>
      api.get<{ items: LiveClassRow[] }>('/live', {
        from: week,
        to,
        batchId: batchId || undefined,
      }),
  });
  const rows = list.data?.items ?? [];
  const held = rows.filter((r) => r.status !== 'cancelled' && r.date <= todayIst());
  const rate = held.length
    ? Math.round(
        (held.reduce((n, r) => n + (r.roster ? r.joined / r.roster : 0), 0) / held.length) * 100,
      )
    : null;

  const columns: Column<LiveClassRow>[] = [
    {
      key: 'date',
      header: 'Class',
      sort: (r) => `${r.date} ${r.startTime}`,
      cell: (r) => (
        <div>
          <p className="font-medium text-slate-900">
            {formatDate(r.date, true)}, {r.startTime}
          </p>
          <p className="text-xs text-slate-500">to {r.endTime}</p>
        </div>
      ),
    },
    {
      key: 'subject',
      header: 'Subject and batch',
      sort: (r) => r.subjectName,
      cell: (r) => (
        <div className="flex items-center gap-2">
          <span
            className="inline-block size-2.5 rounded-full"
            style={{ background: r.subjectColor ?? '#94a3b8' }}
          />
          <div>
            <p className="font-medium text-slate-800">{r.subjectName}</p>
            <p className="text-xs text-slate-500">
              {r.batchName} · {r.teacherName}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'provider',
      header: 'Where',
      cell: (r) => (
        <Badge tone={PROVIDER_TONE[r.live.provider]}>
          {LIVE_PROVIDER_LABELS[r.live.provider]}
          {r.live.scope === 'weekly' ? ' · weekly' : ''}
        </Badge>
      ),
    },
    {
      key: 'joined',
      header: 'Joined',
      sort: (r) => (r.roster ? r.joined / r.roster : 0),
      cell: (r) =>
        r.status === 'cancelled' ? (
          <Badge tone="danger">Cancelled</Badge>
        ) : (
          <div className="flex w-36 items-center gap-2">
            <ProgressBar
              value={r.roster ? (r.joined / r.roster) * 100 : 0}
              tone={r.roster && r.joined / r.roster >= 0.75 ? 'success' : 'warning'}
            />
            <span className="text-xs text-slate-600">
              {r.joined}/{r.roster}
            </span>
          </div>
        ),
    },
    {
      key: 'attendance',
      header: 'Attendance',
      cell: (r) =>
        r.attendanceMarked ? (
          <Badge tone="success">Marked</Badge>
        ) : r.date > todayIst() ? (
          <span className="text-xs text-slate-400">Upcoming</span>
        ) : r.live.autoAttendance ? (
          <Badge tone="info">From joins</Badge>
        ) : (
          <Badge tone="warning">To mark</Badge>
        ),
    },
    {
      key: 'recording',
      header: 'Recording',
      cell: (r) =>
        r.recordingMaterialId ? (
          <Badge tone="success">Shared</Badge>
        ) : (
          <span className="text-xs text-slate-400">—</span>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Live classes"
        description="Classes held on Zoom, Google Meet or YouTube Live. Students join from the app, and attendance can fill itself from who joined."
        actions={
          <Button icon={Plus} onClick={() => setAdding(true)}>
            Add a meeting link
          </Button>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Online classes this week" value={rows.length} icon={Video} tone="brand" />
        <StatCard
          label="Average joined"
          value={rate === null ? '—' : `${rate}%`}
          icon={UsersRound}
          tone={rate === null || rate >= 75 ? 'success' : 'warning'}
          hint="Classes held so far this week"
        />
        <StatCard
          label="Recordings shared"
          value={rows.filter((r) => r.recordingMaterialId).length}
          icon={Clapperboard}
          tone="violet"
        />
      </div>
      <Toolbar>
        <div className="flex items-center gap-1">
          <Button
            variant="secondary"
            size="sm"
            icon={ChevronLeft}
            aria-label="Previous week"
            onClick={() => setWeek(addDays(week, -7))}
          />
          <span className="min-w-44 text-center text-sm font-medium text-slate-700">
            {formatDate(week, true)} to {formatDate(to, true)}
          </span>
          <Button
            variant="secondary"
            size="sm"
            icon={ChevronRight}
            aria-label="Next week"
            onClick={() => setWeek(addDays(week, 7))}
          />
          {week !== mondayOf(todayIst()) ? (
            <Button variant="ghost" size="sm" onClick={() => setWeek(mondayOf(todayIst()))}>
              This week
            </Button>
          ) : null}
        </div>
        <div className="ml-auto">
          <Select
            aria-label="Batch"
            value={batchId}
            placeholder="All batches"
            onChange={(e) => setBatchId(e.target.value)}
            options={toOptions(lookups.data?.batches)}
          />
        </div>
      </Toolbar>
      {list.isError ? <Alert tone="danger">{errorMessage(list.error)}</Alert> : null}
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(r) => r.sessionId}
          loading={list.isPending}
          onRowClick={setOpen}
          initialSort={{ key: 'date', dir: 'asc' }}
          empty={
            <EmptyState
              icon={CalendarClock}
              title="No online classes this week"
              description="Add a meeting link to a class in the timetable. Students see a Join button in the app a few minutes before it starts."
              action={
                <Button icon={Plus} onClick={() => setAdding(true)}>
                  Add a meeting link
                </Button>
              }
            />
          }
        />
      </Card>
      {open ? <LiveDrawer row={open} onClose={() => setOpen(null)} /> : null}
      {adding ? <SlotPicker onClose={() => setAdding(false)} /> : null}
    </>
  );
}
