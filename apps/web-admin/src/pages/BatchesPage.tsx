import { BATCH_MODES, type Batch, type BatchBody, type BatchMode } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Layers, MapPin, Plus, Search, Users } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Drawer,
  EmptyState,
  FormGrid,
  Input,
  PageHeader,
  ProgressBar,
  SearchInput,
  Select,
  Skeleton,
  Tabs,
  Toggle,
  Toolbar,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import { lookupsKey, toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';
import { useCentre } from '../lib/centre';

const MODE_LABEL: Record<BatchMode, string> = {
  offline: 'In centre',
  online: 'Online',
  hybrid: 'Hybrid',
};
const MODE_TONE: Record<BatchMode, Tone> = { offline: 'neutral', online: 'info', hybrid: 'brand' };

export function BatchesPage() {
  const canManage = useCan('batches.manage');
  const centre = useCentre();
  const batches = useQuery({
    queryKey: ['batches', centre.centreId],
    queryFn: () => api.get<{ items: Batch[] }>(`/batches?${centre.query}`),
  });
  const lookups = useLookups();
  const [q, setQ] = useState('');
  const [course, setCourse] = useState('');
  const [status, setStatus] = useState<'active' | 'all'>('active');
  const [editing, setEditing] = useState<Batch | 'new' | null>(null);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return batches.data?.items.filter(
      (b) =>
        (status === 'all' || b.isActive) &&
        (!course || b.courseId === Number(course)) &&
        (!needle ||
          b.name.toLowerCase().includes(needle) ||
          b.code.toLowerCase().includes(needle) ||
          b.teachers.some((t) => t.teacherName.toLowerCase().includes(needle))),
    );
  }, [batches.data, q, course, status]);

  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Batches"
        description="Groups of students who learn together, with their teachers and seats."
        actions={
          canManage ? (
            <Button icon={Plus} onClick={() => setEditing('new')}>
              New batch
            </Button>
          ) : null
        }
      />
      <Toolbar>
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            {
              value: 'active',
              label: 'Running',
              count: batches.data?.items.filter((b) => b.isActive).length,
            },
            { value: 'all', label: 'All', count: batches.data?.items.length },
          ]}
        />
        <Select
          aria-label="Course"
          className="w-full sm:w-56"
          value={course}
          onChange={(e) => setCourse(e.target.value)}
          placeholder="All courses"
          options={toOptions(lookups.data?.courses)}
        />
        <SearchInput
          value={q}
          onChange={setQ}
          placeholder="Search batch or teacher"
          className="ml-auto w-full sm:w-72"
        />
      </Toolbar>
      <Alert>{batches.error ? errorMessage(batches.error) : null}</Alert>
      {batches.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-56 rounded-2xl" />
          ))}
        </div>
      ) : rows?.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {rows.map((b) => (
            <BatchCard key={b.id} batch={b} onEdit={canManage ? () => setEditing(b) : undefined} />
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={q || course ? Search : Layers}
            title={q || course ? 'No batches match' : 'No batches yet'}
            description={
              q || course
                ? 'Try another search or course.'
                : 'Create a course and a centre first, then add a batch.'
            }
          />
        </Card>
      )}
      {editing ? <BatchDrawer batch={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function BatchCard({ batch: b, onEdit }: { batch: Batch; onEdit?: () => void }) {
  const fill = b.capacity ? Math.round((b.studentCount / b.capacity) * 100) : 0;
  return (
    <div className="group flex flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition hover:shadow-pop">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-brand-600 uppercase">{b.code}</p>
          <h3 className="mt-1 truncate text-base font-semibold text-slate-900">{b.name}</h3>
          <p className="truncate text-sm text-slate-500">{b.courseName}</p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <Badge tone={MODE_TONE[b.mode]}>{MODE_LABEL[b.mode]}</Badge>
          {b.isActive ? null : <Badge tone="warning">Closed</Badge>}
        </div>
      </div>
      <div className="mt-4 space-y-1.5 text-sm text-slate-600">
        <p className="flex items-center gap-2">
          <MapPin className="size-4 text-slate-400" /> {b.centreName}
        </p>
        <p className="flex items-center gap-2">
          <CalendarDays className="size-4 text-slate-400" /> {formatDate(b.startsOn, true)} –{' '}
          {formatDate(b.endsOn, true)} · {b.academicYearName}
        </p>
      </div>
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 text-slate-500">
            <Users className="size-3.5" /> Seats filled
          </span>
          <span className="tabular font-medium text-slate-700">
            {b.studentCount} / {b.capacity}
          </span>
        </div>
        <ProgressBar
          value={fill}
          tone={fill >= 100 ? 'danger' : fill >= 85 ? 'warning' : 'brand'}
        />
      </div>
      <div className="mt-4 flex items-center gap-2">
        <div className="flex -space-x-2">
          {b.teachers.slice(0, 4).map((t) => (
            <span
              key={t.subjectId}
              title={`${t.teacherName} · ${t.subjectName}`}
              className="rounded-full ring-2 ring-white"
            >
              <Avatar name={t.teacherName} size="sm" />
            </span>
          ))}
        </div>
        <span className="truncate text-xs text-slate-500">
          {b.teachers.length
            ? b.teachers.map((t) => t.subjectName).join(', ')
            : 'No teachers assigned'}
        </span>
      </div>
      <div className="mt-5 flex gap-2 border-t border-slate-100 pt-4">
        <Link
          to={`/timetable?batchId=${b.id}`}
          className="inline-flex h-8 flex-1 items-center justify-center rounded-lg bg-slate-50 px-3 text-xs font-medium text-slate-700 ring-1 ring-slate-200 transition ring-inset hover:bg-slate-100"
        >
          Timetable
        </Link>
        {onEdit ? (
          <Button size="sm" variant="secondary" className="flex-1" onClick={onEdit}>
            Edit
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function BatchDrawer({ batch, onClose }: { batch: Batch | 'new'; onClose: () => void }) {
  const isNew = batch === 'new';
  const lookups = useLookups();
  const courses = useQuery({
    queryKey: ['courses'],
    queryFn: () =>
      api.get<{ items: Array<{ id: number; subjects: Array<{ id: number; name: string }> }> }>(
        '/courses',
      ),
  });
  const currentYear = lookups.data?.years.find((y) => y.isCurrent);
  const [form, setForm] = useState({
    name: isNew ? '' : batch.name,
    code: isNew ? '' : batch.code,
    courseId: isNew ? '' : String(batch.courseId),
    centreId: isNew ? '' : String(batch.centreId),
    academicYearId: isNew ? '' : String(batch.academicYearId),
    defaultRoomId: isNew ? '' : String(batch.defaultRoomId ?? ''),
    mode: (isNew ? 'offline' : batch.mode) as BatchMode,
    startsOn: isNew ? '' : batch.startsOn,
    endsOn: isNew ? '' : batch.endsOn,
    capacity: isNew ? '40' : String(batch.capacity),
    isActive: isNew ? true : batch.isActive,
    teachers: Object.fromEntries(
      (isNew ? [] : batch.teachers).map((t) => [t.subjectId, String(t.teacherId)]),
    ) as Record<number, string>,
  });
  const yearId = form.academicYearId || (currentYear ? String(currentYear.id) : '');
  const centreId =
    form.centreId ||
    (lookups.data?.centres.length === 1 ? String(lookups.data.centres[0]!.id) : '');
  const courseSubjects =
    courses.data?.items.find((c) => c.id === Number(form.courseId))?.subjects ?? [];

  const save = useSave({
    fn: (body: BatchBody) =>
      isNew ? api.post<Batch>('/batches', body) : api.put<Batch>(`/batches/${batch.id}`, body),
    success: (b: Batch) => `${b.name} saved`,
    invalidate: [['batches'], ['courses'], lookupsKey],
    onDone: onClose,
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate({
      name: form.name,
      code: form.code,
      courseId: Number(form.courseId),
      centreId: Number(centreId),
      academicYearId: Number(yearId),
      defaultRoomId: form.defaultRoomId ? Number(form.defaultRoomId) : null,
      mode: form.mode,
      startsOn: form.startsOn,
      endsOn: form.endsOn,
      capacity: Number(form.capacity),
      isActive: form.isActive,
      teachers: courseSubjects
        .filter((s) => form.teachers[s.id])
        .map((s) => ({ subjectId: s.id, teacherId: Number(form.teachers[s.id]) })),
    });
  }

  const roomOptions = (lookups.data?.rooms ?? [])
    .filter((r) => r.centreId === Number(centreId) && r.isActive)
    .map((r) => ({ value: r.id, label: `${r.name} · ${r.capacity} seats` }));

  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={isNew ? 'New batch' : `Edit ${batch.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="batch-form" loading={save.isPending}>
            Save batch
          </Button>
        </>
      }
    >
      <form id="batch-form" className="space-y-5" onSubmit={submit}>
        <FormGrid>
          <Input
            label="Batch name"
            placeholder="JEE 2028 Morning"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <Input
            label="Code"
            placeholder="JEE28-M"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            required
          />
        </FormGrid>
        <FormGrid>
          <Select
            label="Course"
            required
            value={form.courseId}
            onChange={(e) => setForm({ ...form, courseId: e.target.value })}
            placeholder="Pick a course"
            options={toOptions(lookups.data?.courses)}
          />
          <Select
            label="Academic year"
            required
            value={yearId}
            onChange={(e) => setForm({ ...form, academicYearId: e.target.value })}
            placeholder="Pick a year"
            options={toOptions(lookups.data?.years)}
          />
        </FormGrid>
        <FormGrid>
          <Select
            label="Centre"
            required
            value={centreId}
            onChange={(e) => setForm({ ...form, centreId: e.target.value, defaultRoomId: '' })}
            placeholder="Pick a centre"
            options={toOptions(lookups.data?.centres)}
          />
          <Select
            label="Usual room"
            value={form.defaultRoomId}
            onChange={(e) => setForm({ ...form, defaultRoomId: e.target.value })}
            placeholder="None"
            options={roomOptions}
          />
        </FormGrid>
        <FormGrid cols={3}>
          <Input
            label="Starts"
            type="date"
            value={form.startsOn}
            onChange={(e) => setForm({ ...form, startsOn: e.target.value })}
            required
          />
          <Input
            label="Ends"
            type="date"
            value={form.endsOn}
            onChange={(e) => setForm({ ...form, endsOn: e.target.value })}
            required
          />
          <Input
            label="Seats"
            type="number"
            min={1}
            value={form.capacity}
            onChange={(e) => setForm({ ...form, capacity: e.target.value })}
            required
          />
        </FormGrid>
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">How it runs</p>
          <div className="grid grid-cols-3 gap-2">
            {BATCH_MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setForm({ ...form, mode: m })}
                className={
                  form.mode === m
                    ? 'rounded-xl border-2 border-brand-500 bg-brand-50 px-3 py-2.5 text-sm font-medium text-brand-700'
                    : 'rounded-xl border border-slate-200 px-3 py-2.5 text-sm text-slate-600 hover:bg-slate-50'
                }
              >
                {MODE_LABEL[m]}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 p-4">
          <p className="text-sm font-medium text-slate-800">Teachers</p>
          <p className="mb-3 text-xs text-slate-500">
            One teacher per subject. Teachers see only their own batches.
          </p>
          {courseSubjects.length ? (
            <div className="space-y-3">
              {courseSubjects.map((s) => (
                <div key={s.id} className="grid grid-cols-[120px_1fr] items-center gap-3">
                  <span className="text-sm text-slate-700">{s.name}</span>
                  <Select
                    aria-label={`Teacher for ${s.name}`}
                    value={form.teachers[s.id] ?? ''}
                    onChange={(e) =>
                      setForm({ ...form, teachers: { ...form.teachers, [s.id]: e.target.value } })
                    }
                    placeholder="Not assigned"
                    options={toOptions(lookups.data?.teachers)}
                  />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              Pick a course with subjects to assign teachers.
            </p>
          )}
        </div>
        <Toggle
          checked={form.isActive}
          onChange={(v) => setForm({ ...form, isActive: v })}
          label="Batch is running"
          description="Closed batches stop generating classes."
        />
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Drawer>
  );
}
