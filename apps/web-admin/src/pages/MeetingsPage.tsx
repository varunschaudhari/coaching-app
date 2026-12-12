import {
  PTM_MODE_LABELS,
  PTM_MODES,
  ptmSlotTimes,
  type PtmEvent,
  type PtmEventBody,
  type PtmEventDetail,
  type PtmMode,
  type PtmSlot,
  type PtmStatus,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  Ban,
  CalendarHeart,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Lock,
  MapPin,
  Megaphone,
  Pencil,
  Unlock,
  UserRoundCheck,
  UsersRound,
  Video,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  Alert,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  Drawer,
  EmptyState,
  FormGrid,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
  cn,
  type Column,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatTime, todayIst } from '../lib/format';
import { useLookups, useSave } from '../lib/hooks';

const ptmKey = ['ptm'] as const;

const STATUS: Record<PtmStatus, { label: string; tone: Tone }> = {
  draft: { label: 'Draft', tone: 'neutral' },
  published: { label: 'Booking open', tone: 'success' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
};

// ---------------- Set up or change a meeting ----------------

function MeetingModal({
  initial,
  onClose,
}: {
  initial: PtmEventDetail | null;
  onClose: () => void;
}) {
  const lookups = useLookups();
  const [title, setTitle] = useState(initial?.title ?? 'Parent-teacher meeting');
  const [date, setDate] = useState(initial?.date ?? todayIst());
  const [startTime, setStart] = useState(initial?.startTime ?? '10:00');
  const [endTime, setEnd] = useState(initial?.endTime ?? '13:00');
  const [slotMinutes, setSlot] = useState(String(initial?.slotMinutes ?? 10));
  const [gapMinutes, setGap] = useState(String(initial?.gapMinutes ?? 0));
  const [mode, setMode] = useState<PtmMode>(initial?.mode ?? 'in_person');
  const [location, setLocation] = useState(initial?.location ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [batchIds, setBatchIds] = useState<number[]>(initial?.batches.map((b) => b.id) ?? []);
  const [teacherIds, setTeacherIds] = useState<number[]>(initial?.teachers.map((t) => t.id) ?? []);
  const toggle = (list: number[], id: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

  const slots =
    endTime > startTime
      ? ptmSlotTimes(startTime, endTime, Number(slotMinutes), Number(gapMinutes))
      : [];
  const save = useSave({
    fn: () => {
      const body: PtmEventBody = {
        title,
        date,
        startTime,
        endTime,
        slotMinutes: Number(slotMinutes),
        gapMinutes: Number(gapMinutes),
        mode,
        location: location.trim() || null,
        notes: notes.trim() || null,
        batchIds,
        teacherIds,
      };
      return initial
        ? api.put<PtmEventDetail>(`/ptm/events/${initial.id}`, body)
        : api.post<PtmEventDetail>('/ptm/events', body);
    },
    success: initial ? 'Meeting updated' : 'Meeting saved as a draft',
    invalidate: [ptmKey],
    onDone: onClose,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(undefined);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={initial ? 'Change the meeting' : 'Set up a parent-teacher meeting'}
      description="Each teacher's time is split into slots. Parents book once you open booking."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="ptm-form"
            loading={save.isPending}
            disabled={!batchIds.length || !teacherIds.length || !slots.length}
          >
            {initial ? 'Save changes' : 'Save draft'}
          </Button>
        </>
      }
    >
      <form id="ptm-form" onSubmit={submit} className="space-y-5">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <Input label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <FormGrid cols={3}>
          <Input
            label="Date"
            type="date"
            value={date}
            min={todayIst()}
            onChange={(e) => setDate(e.target.value)}
            required
          />
          <Input
            label="From"
            type="time"
            value={startTime}
            onChange={(e) => setStart(e.target.value)}
            required
          />
          <Input
            label="To"
            type="time"
            value={endTime}
            onChange={(e) => setEnd(e.target.value)}
            required
          />
          <Select
            label="Each meeting"
            value={slotMinutes}
            onChange={(e) => setSlot(e.target.value)}
            options={[5, 10, 15, 20, 30].map((m) => ({ value: String(m), label: `${m} minutes` }))}
          />
          <Select
            label="Break between"
            value={gapMinutes}
            onChange={(e) => setGap(e.target.value)}
            options={[0, 5, 10].map((m) => ({
              value: String(m),
              label: m ? `${m} minutes` : 'No break',
            }))}
          />
          <Select
            label="Where"
            value={mode}
            onChange={(e) => setMode(e.target.value as PtmMode)}
            options={PTM_MODES.map((m) => ({ value: m, label: PTM_MODE_LABELS[m] }))}
          />
        </FormGrid>
        <Input
          label={mode === 'video' ? 'Video call link' : 'Room or place'}
          placeholder={mode === 'video' ? 'https://meet.google.com/…' : 'Room 2, first floor'}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          hint="Parents see this in the app and in the reminder the evening before."
        />
        <div
          className={cn(
            'rounded-xl px-4 py-3 text-sm',
            slots.length ? 'bg-brand-50 text-brand-800' : 'bg-amber-50 text-amber-800',
          )}
        >
          {slots.length
            ? `${slots.length} slots for each teacher, ${formatTime(slots[0]!.startTime)} to ${formatTime(slots.at(-1)!.endTime)}.`
            : 'No slot fits between these times.'}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">For students of</legend>
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
              {(lookups.data?.batches ?? []).map((b) => (
                <Checkbox
                  key={b.id}
                  label={b.name}
                  checked={batchIds.includes(b.id)}
                  onChange={() => setBatchIds((l) => toggle(l, b.id))}
                />
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              Teachers meeting parents
            </legend>
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-slate-200 p-3">
              {(lookups.data?.teachers ?? []).map((t) => (
                <Checkbox
                  key={t.id}
                  label={t.name}
                  checked={teacherIds.includes(t.id)}
                  onChange={() => setTeacherIds((l) => toggle(l, t.id))}
                />
              ))}
            </div>
          </fieldset>
        </div>
        <Textarea
          label="Note for parents (optional)"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Please bring the latest test report."
        />
      </form>
    </Modal>
  );
}

// ---------------- One meeting ----------------

function SlotCell({
  slot,
  editable,
  onRelease,
}: {
  slot: PtmSlot;
  editable: boolean;
  onRelease: (slot: PtmSlot) => void;
}) {
  const block = useSave({
    fn: (blocked: boolean) => api.put(`/ptm/slots/${slot.id}/block`, { blocked }),
    invalidate: [ptmKey],
  });
  const booked = slot.status === 'booked';
  return (
    <div
      className={cn(
        'group rounded-xl border px-3 py-2 text-sm transition',
        booked
          ? 'border-brand-200 bg-brand-50/70'
          : slot.status === 'blocked'
            ? 'border-dashed border-slate-200 bg-slate-50 text-slate-400'
            : 'border-slate-200 bg-white',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium tabular-nums text-slate-700">
          {formatTime(slot.startTime)}
        </span>
        {booked ? (
          slot.attended === null ? (
            <Badge tone="brand">Booked</Badge>
          ) : slot.attended ? (
            <Badge tone="success">Met</Badge>
          ) : (
            <Badge tone="warning">Didn't come</Badge>
          )
        ) : editable ? (
          <button
            type="button"
            title={slot.status === 'blocked' ? 'Open this time' : 'Keep this time free (a break)'}
            onClick={() => block.mutate(slot.status !== 'blocked')}
            className="rounded-md p-1 text-slate-400 opacity-0 transition group-hover:opacity-100 hover:bg-slate-100 hover:text-slate-700"
          >
            {slot.status === 'blocked' ? (
              <Unlock className="size-3.5" />
            ) : (
              <Lock className="size-3.5" />
            )}
          </button>
        ) : null}
      </div>
      {booked ? (
        <div className="mt-1">
          <p className="truncate font-medium text-slate-900">{slot.studentName}</p>
          <p className="truncate text-xs text-slate-500">
            {[slot.batchName, slot.bookedByName].filter(Boolean).join(' · ')}
          </p>
          {slot.note ? (
            <p className="mt-1 line-clamp-2 text-xs text-slate-600">“{slot.note}”</p>
          ) : null}
          {slot.outcome ? (
            <p className="mt-1 line-clamp-3 rounded-md bg-white/70 px-2 py-1 text-xs text-slate-700">
              {slot.outcome}
            </p>
          ) : null}
          {editable ? (
            <button
              type="button"
              onClick={() => onRelease(slot)}
              className="mt-1 text-xs font-medium text-red-600 opacity-0 transition group-hover:opacity-100 hover:underline"
            >
              Cancel booking
            </button>
          ) : null}
        </div>
      ) : (
        <p className="mt-1 text-xs">{slot.status === 'blocked' ? 'Break' : 'Free'}</p>
      )}
    </div>
  );
}

function MeetingDrawer({ id, onClose }: { id: number; onClose: () => void }) {
  const q = useQuery({
    queryKey: [...ptmKey, id],
    queryFn: () => api.get<PtmEventDetail>(`/ptm/events/${id}`),
  });
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'publish' | 'cancel' | null>(null);
  const [release, setRelease] = useState<PtmSlot | null>(null);
  const [reason, setReason] = useState('');
  const publish = useSave({
    fn: () => api.post<{ notified: number }>(`/ptm/events/${id}/publish`),
    success: (r) => `Booking is open. ${r.notified} students and parents were told.`,
    invalidate: [ptmKey],
    onDone: () => setConfirm(null),
  });
  const cancel = useSave({
    fn: () => api.post(`/ptm/events/${id}/cancel`, { reason: reason.trim() || null }),
    success: 'Meeting cancelled',
    invalidate: [ptmKey],
    onDone: () => setConfirm(null),
  });
  const free = useSave({
    fn: (slot: PtmSlot) => api.post(`/ptm/slots/${slot.id}/release`),
    success: 'The time is free again',
    invalidate: [ptmKey],
    onDone: () => setRelease(null),
  });

  const e = q.data;
  const past = e ? e.date < todayIst() : false;
  const editable = !!e && e.status !== 'cancelled' && !past;
  const teachers = e?.teachers.map((t) => ({
    ...t,
    slots: e.slots.filter((s) => s.teacherId === t.id),
  }));

  return (
    <Drawer
      open
      onClose={onClose}
      width="xl"
      title={e?.title ?? 'Meeting'}
      description={
        e
          ? `${formatDate(e.date)} · ${formatTime(e.startTime)} to ${formatTime(e.endTime)} · ${e.slotMinutes} minutes each`
          : undefined
      }
      footer={
        editable ? (
          <div className="flex w-full flex-wrap justify-between gap-2">
            <Button variant="ghost" icon={Ban} onClick={() => setConfirm('cancel')}>
              Cancel meeting
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
              {e.status === 'draft' ? (
                <Button icon={Megaphone} onClick={() => setConfirm('publish')}>
                  Open booking
                </Button>
              ) : null}
            </div>
          </div>
        ) : undefined
      }
    >
      {!e ? (
        <Skeleton className="h-80" />
      ) : (
        <div className="space-y-6">
          {e.status === 'cancelled' ? (
            <Alert tone="danger">
              Cancelled{e.cancelReason ? `: ${e.cancelReason}` : '.'} Families with a booked time
              were told.
            </Alert>
          ) : e.status === 'draft' ? (
            <Alert tone="info">
              Parents can't see this yet. Check the teachers and times, then open booking to tell
              every family in {e.batches.map((b) => b.name).join(', ')}.
            </Alert>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-3">
            <StatCard label="Booked" value={e.bookedCount} icon={UserRoundCheck} tone="success" />
            <StatCard
              label="Free times"
              value={e.slots.filter((s) => s.status === 'open').length}
              icon={Clock}
              tone="brand"
            />
            <StatCard
              label="Met so far"
              value={e.slots.filter((s) => s.attended).length}
              icon={CheckCircle2}
              tone="violet"
            />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              {e.mode === 'video' ? <Video className="size-4" /> : <MapPin className="size-4" />}
              {e.location ?? PTM_MODE_LABELS[e.mode]}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <UsersRound className="size-4" />
              {e.batches.map((b) => b.name).join(', ')}
            </span>
          </div>
          {e.notes ? <p className="text-sm text-slate-600">{e.notes}</p> : null}

          {teachers!.map((t) => {
            const booked = t.slots.filter((s) => s.status === 'booked').length;
            return (
              <Card key={t.id}>
                <div className="mb-3 flex items-center justify-between gap-3">
                  <h3 className="font-semibold text-slate-900">{t.name}</h3>
                  <span className="text-sm text-slate-500">
                    {booked} of {t.slots.length} booked
                  </span>
                </div>
                <ProgressBar value={t.slots.length ? (booked / t.slots.length) * 100 : 0} />
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {t.slots.map((s) => (
                    <SlotCell key={s.id} slot={s} editable={editable} onRelease={setRelease} />
                  ))}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {editing && e ? <MeetingModal initial={e} onClose={() => setEditing(false)} /> : null}
      <ConfirmDialog
        open={confirm === 'publish'}
        onClose={() => setConfirm(null)}
        onConfirm={() => publish.mutate(undefined)}
        loading={publish.isPending}
        title="Open booking?"
        description="Every student and parent in the chosen batches gets a message to book a time in the app."
        confirmLabel="Open booking"
      />
      <Modal
        open={confirm === 'cancel'}
        onClose={() => setConfirm(null)}
        title="Cancel this meeting?"
        description="Families who booked a time and their teachers are told. This can't be undone."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirm(null)}>
              Keep it
            </Button>
            <Button
              variant="danger"
              loading={cancel.isPending}
              onClick={() => cancel.mutate(undefined)}
            >
              Cancel meeting
            </Button>
          </>
        }
      >
        <Input
          label="Reason (sent to families)"
          value={reason}
          onChange={(ev) => setReason(ev.target.value)}
          placeholder="The centre is closed for a local holiday"
          maxLength={300}
        />
      </Modal>
      <ConfirmDialog
        open={!!release}
        onClose={() => setRelease(null)}
        onConfirm={() => free.mutate(release!)}
        loading={free.isPending}
        danger
        title="Cancel this booking?"
        description={
          release
            ? `${release.studentName}'s time with ${release.teacherName} at ${formatTime(release.startTime)} becomes free for others. Tell the family yourself.`
            : undefined
        }
        confirmLabel="Cancel booking"
      />
    </Drawer>
  );
}

// ---------------- The list ----------------

export function MeetingsPage() {
  const [scope, setScope] = useState<'upcoming' | 'past'>('upcoming');
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const q = useQuery({
    queryKey: [...ptmKey, 'list', scope],
    queryFn: () => api.get<PtmEvent[]>('/ptm/events', { scope }),
  });

  const columns: Column<PtmEvent>[] = [
    {
      key: 'date',
      header: 'Date',
      cell: (e) => (
        <div>
          <p className="font-medium text-slate-900">{formatDate(e.date)}</p>
          <p className="text-xs text-slate-500">
            {formatTime(e.startTime)} to {formatTime(e.endTime)}
          </p>
        </div>
      ),
      sort: (e) => e.date,
    },
    {
      key: 'title',
      header: 'Meeting',
      cell: (e) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-slate-900">{e.title}</p>
          <p className="truncate text-xs text-slate-500">
            {e.batches.map((b) => b.name).join(', ')}
          </p>
        </div>
      ),
    },
    {
      key: 'teachers',
      header: 'Teachers',
      cell: (e) => <span className="text-sm text-slate-600">{e.teachers.length}</span>,
      align: 'center',
    },
    {
      key: 'booked',
      header: 'Booked',
      cell: (e) => (
        <div className="w-36">
          <div className="mb-1 flex justify-between text-xs text-slate-500">
            <span>
              {e.bookedCount} of {e.slotCount}
            </span>
          </div>
          <ProgressBar value={e.slotCount ? (e.bookedCount / e.slotCount) * 100 : 0} />
        </div>
      ),
      sort: (e) => e.bookedCount,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (e) => <Badge tone={STATUS[e.status].tone}>{STATUS[e.status].label}</Badge>,
    },
  ];

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Parent meetings"
        description="Set up meeting days, let parents book a time with each teacher, and see who's coming."
        actions={
          <Button icon={CalendarPlus} onClick={() => setCreating(true)}>
            New meeting
          </Button>
        }
      />
      <Tabs
        className="mb-4"
        value={scope}
        onChange={setScope}
        tabs={[
          { value: 'upcoming', label: 'Upcoming' },
          { value: 'past', label: 'Past' },
        ]}
      />
      {q.error ? <Alert tone="danger">{errorMessage(q.error)}</Alert> : null}
      <Card padded={false} className="overflow-hidden">
        <DataTable
          columns={columns}
          rows={q.data}
          rowKey={(e) => e.id}
          loading={q.isPending}
          onRowClick={(e) => setOpenId(e.id)}
          empty={
            <EmptyState
              icon={CalendarHeart}
              title={scope === 'upcoming' ? 'No meetings coming up' : 'No past meetings'}
              description="Set up a meeting day and parents book a short time with each teacher from the parent app."
              action={
                scope === 'upcoming' ? (
                  <Button icon={CalendarPlus} onClick={() => setCreating(true)}>
                    New meeting
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </Card>
      {creating ? <MeetingModal initial={null} onClose={() => setCreating(false)} /> : null}
      {openId ? <MeetingDrawer id={openId} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}
