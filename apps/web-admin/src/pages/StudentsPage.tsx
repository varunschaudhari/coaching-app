import { StudentAttendanceCard } from '../components/attendance';
import { StudentChaptersCard } from '../components/StudentChaptersCard';
import { StudentTestsCard } from '../components/StudentTestsCard';
import { StudentFeesCard } from '../components/fees';
import {
  GENDERS,
  GUARDIAN_RELATIONS,
  STUDENT_STATUS_LABELS,
  STUDENT_STATUSES,
  type Batch,
  type GuardianInput,
  type GuardianRelation,
  type NewLogin,
  type Page,
  type Student,
  type StudentListItem,
  type StudentStatus,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  GraduationCap,
  HeartPulse,
  Layers,
  MapPin,
  Pencil,
  Phone,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DescriptionList,
  Drawer,
  EmptyState,
  FormGrid,
  Input,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Textarea,
  Toolbar,
  type Column,
  type Tone,
} from '../components/ui';
import { NewLoginsDialog } from '../components/NewLogins';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan, useCanAdmit } from '../lib/session';
import { useCentre } from '../lib/centre';

export const STUDENT_TONE: Record<StudentStatus, Tone> = {
  active: 'success',
  on_hold: 'warning',
  left: 'neutral',
  alumni: 'info',
};
const RELATION_LABEL: Record<GuardianRelation, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
};

const studentsKey = ['students'] as const;

export function StudentsPage() {
  const navigate = useNavigate();
  const canAdmit = useCanAdmit();
  const lookups = useLookups();
  const [filters, setFilters] = useState({
    q: '',
    batchId: '',
    status: 'active' as StudentStatus | '',
  });
  const [page, setPage] = useState(1);
  const { q, batchId, status } = filters;
  const setFilter =
    <K extends keyof typeof filters>(k: K) =>
    (v: (typeof filters)[K]) => {
      setFilters((f) => ({ ...f, [k]: v }));
      setPage(1);
    };
  const setQ = setFilter('q');
  const setBatchId = setFilter('batchId');
  const setStatus = setFilter('status');
  const centre = useCentre();
  const params = [
    centre.query,
    q.trim() ? `q=${encodeURIComponent(q.trim())}` : '',
    batchId ? `batchId=${batchId}` : '',
    status ? `status=${status}` : '',
    `page=${page}`,
  ]
    .filter(Boolean)
    .join('&');
  const list = useQuery({
    queryKey: [...studentsKey, params],
    queryFn: () => api.get<Page<StudentListItem>>(`/students?${params}`),
    placeholderData: (prev) => prev,
  });

  const columns: Column<StudentListItem>[] = [
    {
      key: 'name',
      header: 'Student',
      sort: (s) => s.name,
      cell: (s) => (
        <div className="flex items-center gap-3">
          <Avatar name={s.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{s.name}</p>
            <p className="text-xs text-slate-500 tabular">{s.admissionNo}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'batches',
      header: 'Batches',
      cell: (s) =>
        s.batches.length ? (
          <div className="flex flex-wrap gap-1">
            {s.batches.map((b) => (
              <Badge key={b.id}>{b.name}</Badge>
            ))}
          </div>
        ) : (
          <span className="text-slate-400">None</span>
        ),
    },
    {
      key: 'parent',
      header: 'Main contact',
      cell: (s) =>
        s.primaryGuardian ? (
          <div>
            <p className="text-slate-700">{s.primaryGuardian.name}</p>
            <p className="text-xs text-slate-500">{s.primaryGuardian.phone}</p>
          </div>
        ) : (
          '—'
        ),
    },
    { key: 'class', header: 'Class', cell: (s) => s.classLevel ?? '—' },
    {
      key: 'joined',
      header: 'Joined',
      sort: (s) => s.joinedOn,
      cell: (s) => <span className="text-slate-600">{formatDate(s.joinedOn)}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (s) => <Badge tone={STUDENT_TONE[s.status]}>{STUDENT_STATUS_LABELS[s.status]}</Badge>,
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Front desk"
        title="Students"
        description="Profiles, parents and batches for everyone enrolled."
        actions={
          canAdmit ? (
            <Button icon={UserPlus} onClick={() => navigate('/admissions/new')}>
              New admission
            </Button>
          ) : undefined
        }
      />
      <Card padded={false}>
        <div className="border-b border-slate-100 px-5 py-4 sm:px-6">
          <Toolbar>
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Name, admission no. or mobile"
              className="w-full sm:w-80"
            />
            <Select
              aria-label="Batch"
              value={batchId}
              onChange={(e) => setBatchId(e.target.value)}
              placeholder="All batches"
              options={toOptions(lookups.data?.batches)}
              className="w-52"
            />
            <Select
              aria-label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value as StudentStatus | '')}
              placeholder="Any status"
              options={STUDENT_STATUSES.map((s) => ({ value: s, label: STUDENT_STATUS_LABELS[s] }))}
              className="w-40"
            />
            {list.data ? (
              <span className="ml-auto text-sm text-slate-500 tabular">
                {list.data.total} students
              </span>
            ) : null}
          </Toolbar>
        </div>
        <DataTable
          columns={columns}
          rows={list.data?.items}
          rowKey={(s) => s.id}
          loading={list.isLoading}
          onRowClick={(s) => navigate(`/students/${s.id}`)}
          empty={
            <EmptyState
              icon={GraduationCap}
              title={q || batchId ? 'No students match' : 'No students yet'}
              description={
                q || batchId ? 'Try another search.' : 'Admit your first student to see them here.'
              }
              action={
                canAdmit && !q && !batchId ? (
                  <Button icon={UserPlus} onClick={() => navigate('/admissions/new')}>
                    New admission
                  </Button>
                ) : undefined
              }
            />
          }
        />
        {list.data ? (
          <Pagination
            page={list.data.page}
            pageSize={list.data.pageSize}
            total={list.data.total}
            onPage={setPage}
          />
        ) : null}
      </Card>
    </>
  );
}

// ---------------- Profile ----------------

export function StudentPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const canEdit = useCan('admissions.manage');
  const canMakeLogins = useCan('users.manage');
  const canAddParent = canEdit && canMakeLogins;
  const canSeeFees = useCan('fees.collect');
  const student = useQuery({
    queryKey: [...studentsKey, 'detail', Number(id)],
    queryFn: () => api.get<Student>(`/students/${id}`),
  });
  const [editing, setEditing] = useState(false);
  const [addingGuardian, setAddingGuardian] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const s = student.data;

  if (student.isError) {
    return <Alert tone="danger">{errorMessage(student.error)}</Alert>;
  }
  if (!s) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  }

  return (
    <>
      <Link
        to="/students"
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="size-4" /> Students
      </Link>
      {params.get('welcome') ? (
        <div className="mb-6">
          <Alert tone="success" title={`${s.name} is admitted`}>
            Admission number {s.admissionNo}. Parents can now sign in to the parent app with their
            mobile numbers.{' '}
            <button className="underline" onClick={() => setParams({})}>
              Dismiss
            </button>
          </Alert>
        </div>
      ) : null}

      <div className="mb-6 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200/80 bg-gradient-to-br from-white to-brand-50/40 p-5 shadow-card sm:p-6">
        <Avatar name={s.name} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{s.name}</h1>
            <Badge tone={STUDENT_TONE[s.status]}>{STUDENT_STATUS_LABELS[s.status]}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            <span className="tabular">{s.admissionNo}</span>
            {s.classLevel ? ` · Class ${s.classLevel}` : ''}
            {s.school ? ` · ${s.school}` : ''} · Joined {formatDate(s.joinedOn)}
          </p>
        </div>
        {canEdit ? (
          <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
            Edit profile
          </Button>
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card
            title="Batches"
            actions={
              canEdit && s.status === 'active' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={Plus}
                  onClick={() => setEnrolling(true)}
                >
                  Add to batch
                </Button>
              ) : undefined
            }
          >
            {s.enrollments.length === 0 ? (
              <EmptyState icon={Layers} title="Not in any batch" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {s.enrollments.map((e) => (
                  <EnrollmentRow key={e.id} enrollment={e} canEdit={canEdit} />
                ))}
              </ul>
            )}
          </Card>

          {canSeeFees ? (
            <StudentFeesCard studentId={s.id} studentName={s.name} active={s.status === 'active'} />
          ) : null}

          <StudentAttendanceCard studentId={s.id} />
          <StudentTestsCard studentId={s.id} />

          <Card title="Details">
            <DescriptionList
              cols={2}
              items={[
                { label: 'Date of birth', value: s.dob ? formatDate(s.dob) : '—' },
                {
                  label: 'Gender',
                  value: s.gender
                    ? { male: 'Male', female: 'Female', other: 'Other' }[s.gender]
                    : '—',
                },
                { label: 'Board', value: s.board ?? '—' },
                { label: "Student's mobile", value: s.phone ?? "Uses a parent's phone" },
                {
                  label: 'Address',
                  value: [s.address, s.city, s.pincode].filter(Boolean).join(', ') || '—',
                },
                { label: 'Blood group', value: s.bloodGroup ?? '—' },
              ]}
            />
            {s.medicalNotes ? (
              <div className="mt-5 flex gap-2 rounded-xl bg-red-50 p-3 text-sm text-red-800">
                <HeartPulse className="size-4 shrink-0" />
                {s.medicalNotes}
              </div>
            ) : null}
          </Card>
        </div>

        <div className="space-y-6">
          <Card
            title="Parents"
            actions={
              canAddParent && s.guardians.length < 3 ? (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Plus}
                  onClick={() => setAddingGuardian(true)}
                >
                  Add
                </Button>
              ) : undefined
            }
          >
            <ul className="space-y-4">
              {s.guardians.map((g) => (
                <GuardianRow
                  key={g.id}
                  studentId={s.id}
                  guardian={g}
                  canRemove={canEdit && s.guardians.length > 1}
                />
              ))}
            </ul>
          </Card>
          <Card title="Consent">
            <ul className="space-y-2 text-sm">
              <ConsentRow on={s.consents.dataProcessing} label="Data use to run classes" />
              <ConsentRow on={s.consents.whatsapp} label="WhatsApp messages" />
              <ConsentRow on={s.consents.photo} label="Photos in publicity" />
            </ul>
            {s.consents.recordedAt ? (
              <p className="mt-3 text-xs text-slate-500">
                Recorded {formatDate(s.consents.recordedAt)}
              </p>
            ) : null}
          </Card>
          <StudentChaptersCard studentId={s.id} name={s.name.split(' ')[0]!} />
        </div>
      </div>

      {editing ? <EditStudentDrawer student={s} onClose={() => setEditing(false)} /> : null}
      {addingGuardian ? (
        <GuardianModal studentId={s.id} onClose={() => setAddingGuardian(false)} />
      ) : null}
      {enrolling ? <EnrollModal student={s} onClose={() => setEnrolling(false)} /> : null}
    </>
  );
}

function ConsentRow({ on, label }: { on: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2">
      <ShieldCheck className={on ? 'size-4 text-emerald-600' : 'size-4 text-slate-300'} />
      <span className={on ? 'text-slate-800' : 'text-slate-400 line-through'}>{label}</span>
    </li>
  );
}

function EnrollmentRow({
  enrollment: e,
  canEdit,
}: {
  enrollment: Student['enrollments'][number];
  canEdit: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const save = useSave({
    fn: (status: 'active' | 'dropped' | 'completed') => api.put(`/enrollments/${e.id}`, { status }),
    success: 'Batch updated',
    invalidate: [studentsKey, ['batches']],
    onDone: () => setConfirm(false),
  });
  const tone: Record<string, Tone> = { active: 'success', dropped: 'neutral', completed: 'info' };
  return (
    <li className="flex flex-wrap items-center gap-3 py-3 first:pt-0 last:pb-0">
      <span className="flex size-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
        <Layers className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-slate-900">{e.batchName}</p>
        <p className="text-xs text-slate-500">
          {e.courseName} · from {formatDate(e.startsOn)}
          {e.endsOn ? ` to ${formatDate(e.endsOn)}` : ''}
        </p>
      </div>
      <Badge tone={tone[e.status]}>
        {e.status === 'active' ? 'Active' : e.status === 'dropped' ? 'Left batch' : 'Completed'}
      </Badge>
      {canEdit && e.status === 'active' ? (
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
          Remove
        </Button>
      ) : null}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => save.mutate('dropped')}
        loading={save.isPending}
        title={`Remove from ${e.batchName}?`}
        description="They stop getting this batch's classes from today. Past attendance and marks stay."
        confirmLabel="Remove"
        danger
      />
    </li>
  );
}

function GuardianRow({
  studentId,
  guardian: g,
  canRemove,
}: {
  studentId: number;
  guardian: Student['guardians'][number];
  canRemove: boolean;
}) {
  const [confirm, setConfirm] = useState(false);
  const remove = useSave({
    fn: () => api.del(`/students/${studentId}/guardians/${g.id}`),
    success: `${g.name} unlinked`,
    invalidate: [studentsKey],
    onDone: () => setConfirm(false),
  });
  return (
    <li className="flex items-start gap-3">
      <Avatar name={g.name} size="sm" />
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 font-medium text-slate-900">
          {g.name}
          {g.isPrimary ? (
            <Star className="size-3.5 fill-amber-400 text-amber-400" aria-label="Main contact" />
          ) : null}
        </p>
        <p className="text-xs text-slate-500">
          {RELATION_LABEL[g.relation]}
          {g.occupation ? ` · ${g.occupation}` : ''}
        </p>
        <a
          href={`tel:${g.phone}`}
          className="mt-0.5 inline-flex items-center gap-1 text-xs text-brand-700"
        >
          <Phone className="size-3" /> {g.phone}
        </a>
      </div>
      {canRemove ? (
        <button
          type="button"
          aria-label={`Unlink ${g.name}`}
          onClick={() => setConfirm(true)}
          className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 className="size-4" />
        </button>
      ) : null}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        title={`Unlink ${g.name}?`}
        description="They will no longer see this student in the parent app. Their account stays for other children."
        confirmLabel="Unlink"
        danger
      />
    </li>
  );
}

function GuardianModal({ studentId, onClose }: { studentId: number; onClose: () => void }) {
  const [g, setG] = useState({
    name: '',
    phone: '',
    relation: 'mother' as GuardianRelation,
    email: '',
    occupation: '',
    isPrimary: false,
  });
  const [login, setLogin] = useState<NewLogin | null>(null);
  const save = useSave({
    fn: (body: GuardianInput) =>
      api.post<{ logins: NewLogin[] }>(`/students/${studentId}/guardians`, body),
    success: 'Parent added',
    invalidate: [studentsKey, ['users']],
    // A parent new to the institute gets a login; show its one-time password once.
    onDone: (r) => (r.logins[0] ? setLogin(r.logins[0]) : onClose()),
  });
  if (login) {
    return (
      <NewLoginsDialog title={`${login.name} can now sign in`} logins={[login]} onClose={onClose} />
    );
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Add a parent or guardian"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="guardian-form" loading={save.isPending}>
            Add
          </Button>
        </>
      }
    >
      <form
        id="guardian-form"
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate(g);
        }}
      >
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <FormGrid>
          <Input
            label="Name"
            required
            value={g.name}
            onChange={(e) => setG({ ...g, name: e.target.value })}
          />
          <Input
            label="Mobile"
            required
            prefix="+91"
            inputMode="numeric"
            value={g.phone}
            onChange={(e) => setG({ ...g, phone: e.target.value })}
          />
          <Select
            label="Relation"
            value={g.relation}
            onChange={(e) => setG({ ...g, relation: e.target.value as GuardianRelation })}
            options={GUARDIAN_RELATIONS.map((r) => ({ value: r, label: RELATION_LABEL[r] }))}
          />
          <Input
            label="Occupation"
            value={g.occupation}
            onChange={(e) => setG({ ...g, occupation: e.target.value })}
          />
        </FormGrid>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            className="size-4 accent-brand-600"
            checked={g.isPrimary}
            onChange={(e) => setG({ ...g, isPrimary: e.target.checked })}
          />
          Make this the main contact
        </label>
      </form>
    </Modal>
  );
}

function EnrollModal({ student, onClose }: { student: Student; onClose: () => void }) {
  const batches = useQuery({
    queryKey: ['batches'],
    queryFn: () => api.get<{ items: Batch[] }>('/batches'),
  });
  const active = new Set(
    student.enrollments.filter((e) => e.status === 'active').map((e) => e.batchId),
  );
  const options = (batches.data?.items ?? [])
    .filter((b) => b.isActive && !active.has(b.id))
    .map((b) => ({ value: b.id, label: `${b.name} · ${b.studentCount}/${b.capacity}` }));
  const [batchId, setBatchId] = useState('');
  const [startsOn, setStartsOn] = useState(todayIst());
  const [over, setOver] = useState(false);
  const picked = batches.data?.items.find((b) => b.id === Number(batchId));
  const isFull = !!picked && picked.studentCount >= picked.capacity;
  const save = useSave({
    fn: () =>
      api.post(`/students/${student.id}/enrollments`, {
        batchId: Number(batchId),
        startsOn,
        allowOverCapacity: over,
      }),
    success: 'Added to batch',
    invalidate: [studentsKey, ['batches']],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`Add ${student.name} to a batch`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!batchId || (isFull && !over)}
            loading={save.isPending}
            onClick={() => save.mutate(undefined)}
          >
            Add to batch
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <Select
          label="Batch"
          value={batchId}
          onChange={(e) => setBatchId(e.target.value)}
          placeholder="Choose"
          options={options}
        />
        <Input
          label="From"
          type="date"
          value={startsOn}
          onChange={(e) => setStartsOn(e.target.value)}
        />
        {isFull ? (
          <Alert tone="warning" title="This batch is full">
            <label className="mt-1 flex items-center gap-2">
              <input
                type="checkbox"
                className="accent-brand-600"
                checked={over}
                onChange={(e) => setOver(e.target.checked)}
              />
              Add anyway
            </label>
          </Alert>
        ) : null}
      </div>
    </Modal>
  );
}

function EditStudentDrawer({ student: s, onClose }: { student: Student; onClose: () => void }) {
  const lookups = useLookups();
  const [f, setF] = useState({
    name: s.name,
    dob: s.dob ?? '',
    gender: s.gender ?? '',
    classLevel: s.classLevel ?? '',
    school: s.school ?? '',
    board: s.board ?? '',
    address: s.address ?? '',
    city: s.city ?? '',
    pincode: s.pincode ?? '',
    bloodGroup: s.bloodGroup ?? '',
    medicalNotes: s.medicalNotes ?? '',
    centreId: s.centreId ? String(s.centreId) : '',
    status: s.status,
    leftOn: s.leftOn ?? '',
    whatsapp: s.consents.whatsapp,
    photo: s.consents.photo,
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF((p) => ({ ...p, [k]: e.target.value }));
  const leaving = f.status === 'left' || f.status === 'alumni';
  const save = useSave({
    fn: () =>
      api.put<Student>(`/students/${s.id}`, {
        name: f.name,
        phone: s.phone,
        dob: f.dob || null,
        gender: (f.gender || null) as (typeof GENDERS)[number] | null,
        classLevel: f.classLevel,
        school: f.school,
        board: f.board,
        address: f.address,
        city: f.city,
        pincode: f.pincode,
        bloodGroup: f.bloodGroup,
        medicalNotes: f.medicalNotes,
        centreId: f.centreId ? Number(f.centreId) : null,
        status: f.status,
        leftOn: leaving ? f.leftOn || null : null,
        consents: { whatsapp: f.whatsapp, photo: f.photo },
      }),
    success: 'Profile saved',
    invalidate: [studentsKey, ['batches']],
    onDone: onClose,
  });
  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={`Edit ${s.name}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="student-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="student-form"
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <FormGrid>
          <Input label="Full name" required value={f.name} onChange={set('name')} />
          <Select
            label="Status"
            value={f.status}
            onChange={set('status')}
            options={STUDENT_STATUSES.map((x) => ({ value: x, label: STUDENT_STATUS_LABELS[x] }))}
          />
          {leaving ? (
            <Input
              label="Left on"
              type="date"
              value={f.leftOn}
              onChange={set('leftOn')}
              hint="Defaults to today"
            />
          ) : null}
          <Input label="Date of birth" type="date" value={f.dob} onChange={set('dob')} />
          <Select
            label="Gender"
            value={f.gender}
            onChange={set('gender')}
            placeholder="Prefer not to say"
            options={GENDERS.map((g) => ({
              value: g,
              label: { male: 'Male', female: 'Female', other: 'Other' }[g],
            }))}
          />
          <Input label="Class" value={f.classLevel} onChange={set('classLevel')} />
          <Input label="Board" value={f.board} onChange={set('board')} />
          <Input label="School" value={f.school} onChange={set('school')} />
          <Select
            label="Centre"
            value={f.centreId}
            onChange={set('centreId')}
            placeholder="—"
            options={toOptions(lookups.data?.centres)}
          />
          <Input label="Address" value={f.address} onChange={set('address')} />
          <Input label="City" value={f.city} onChange={set('city')} />
          <Input label="PIN code" value={f.pincode} onChange={set('pincode')} />
          <Input label="Blood group" value={f.bloodGroup} onChange={set('bloodGroup')} />
        </FormGrid>
        <Textarea
          label="Medical notes"
          rows={2}
          value={f.medicalNotes}
          onChange={set('medicalNotes')}
        />
        {leaving && s.enrollments.some((e) => e.status === 'active') ? (
          <Alert tone="warning">Saving ends their active batches.</Alert>
        ) : null}
        <div className="space-y-2 rounded-xl bg-slate-50 p-4">
          <p className="text-sm font-medium text-slate-800">Consent</p>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="accent-brand-600"
              checked={f.whatsapp}
              onChange={(e) => setF({ ...f, whatsapp: e.target.checked })}
            />
            WhatsApp messages
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="accent-brand-600"
              checked={f.photo}
              onChange={(e) => setF({ ...f, photo: e.target.checked })}
            />
            Photos in publicity
          </label>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <MapPin className="size-3.5" /> To change the student's mobile number, use Users &amp;
          staff.
        </p>
      </form>
    </Drawer>
  );
}
