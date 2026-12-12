import {
  addDays,
  GRADES,
  SUBMISSION_STATUS_LABELS,
  type FileRef,
  type Grade,
  type Homework,
  type HomeworkBody,
  type HomeworkDetail,
  type Submission,
  type SubmissionStatus,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  BookOpenCheck,
  CalendarClock,
  CheckCheck,
  ClipboardCheck,
  Inbox,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AttachmentCount, FileList, FileUpload } from '../components/files';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FormGrid,
  IconButton,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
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

export const homeworkKey = ['homework'] as const;

const STATUS_TONE: Record<SubmissionStatus, Tone> = {
  pending: 'neutral',
  submitted: 'info',
  late: 'warning',
  checked: 'success',
  returned: 'danger',
};

function SubjectDot({ color }: { color: string | null }) {
  return (
    <span
      className="inline-block size-2.5 shrink-0 rounded-full"
      style={{ background: color ?? '#94a3b8' }}
    />
  );
}

function dueLabel(due: string, today: string) {
  if (due === today) return { text: 'Due today', tone: 'warning' as Tone };
  if (due === addDays(today, 1)) return { text: 'Due tomorrow', tone: 'info' as Tone };
  if (due < today) return { text: `Was due ${formatDate(due, true)}`, tone: 'neutral' as Tone };
  return { text: `Due ${formatDate(due, true)}`, tone: 'brand' as Tone };
}

// ---------------- Create and edit ----------------

export function HomeworkModal({
  open,
  onClose,
  homework,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  homework?: HomeworkDetail;
  onSaved?: (h: HomeworkDetail) => void;
}) {
  const lookups = useLookups();
  const today = todayIst();
  // The modal is mounted when it opens, so the form starts fresh each time.
  const [batchIds, setBatchIds] = useState<number[]>(homework?.batches.map((b) => b.id) ?? []);
  const [subjectId, setSubjectId] = useState(homework ? String(homework.subjectId) : '');
  const [title, setTitle] = useState(homework?.title ?? '');
  const [description, setDescription] = useState(homework?.description ?? '');
  const [dueDate, setDueDate] = useState(homework?.dueDate ?? addDays(today, 2));
  const [marked, setMarked] = useState(homework ? homework.maxMarks !== null : false);
  const [maxMarks, setMaxMarks] = useState(String(homework?.maxMarks ?? 10));
  const [allowLate, setAllowLate] = useState(homework?.allowLate ?? true);
  const [notify, setNotify] = useState(!homework);
  const [files, setFiles] = useState<FileRef[]>(homework?.files ?? []);

  const save = useSave({
    fn: (body: HomeworkBody) =>
      homework
        ? api.put<HomeworkDetail>(`/homework/${homework.id}`, body)
        : api.post<HomeworkDetail>('/homework', body),
    success: homework ? 'Homework updated' : 'Homework given',
    invalidate: [homeworkKey],
    onDone: (h) => {
      onSaved?.(h);
      onClose();
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      batchIds,
      subjectId: Number(subjectId),
      title,
      description: description || null,
      dueDate,
      maxMarks: marked ? Number(maxMarks) : null,
      allowLate,
      fileIds: files.map((f) => f.id),
      notify,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={homework ? 'Change homework' : 'Give homework'}
      description="Students see it in their app with any worksheets you attach."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="homework-form"
            loading={save.isPending}
            disabled={!batchIds.length || !subjectId || !title.trim()}
          >
            {homework ? 'Save changes' : 'Give homework'}
          </Button>
        </>
      }
    >
      <form id="homework-form" onSubmit={submit} className="space-y-5">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Batches</p>
          <div className="flex flex-wrap gap-2">
            {lookups.data?.batches.map((b) => {
              const on = batchIds.includes(b.id);
              return (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setBatchIds((ids) => (on ? ids.filter((x) => x !== b.id) : [...ids, b.id]))
                  }
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-sm transition',
                    on
                      ? 'border-brand-500 bg-brand-600 text-white'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300',
                  )}
                >
                  {b.name}
                </button>
              );
            })}
          </div>
        </div>
        <FormGrid>
          <Select
            label="Subject"
            required
            value={subjectId}
            placeholder="Pick a subject"
            onChange={(e) => setSubjectId(e.target.value)}
            options={toOptions(lookups.data?.subjects)}
          />
          <Input
            label="Due on"
            type="date"
            required
            min={homework ? undefined : today}
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </FormGrid>
        <Input
          label="Title"
          required
          maxLength={160}
          placeholder="Exercise 2.3, questions 1 to 10"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Textarea
          label="Instructions"
          rows={3}
          placeholder="What to do and how to hand it in"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <FileUpload value={files} onChange={setFiles} label="Worksheets and notes" />
        <div className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
          <Toggle
            checked={marked}
            onChange={setMarked}
            label="Give marks"
            description={marked ? 'Marked out of a number' : 'Graded A+ to E'}
          />
          {marked ? (
            <Input
              label="Out of"
              type="number"
              min={1}
              max={1000}
              value={maxMarks}
              onChange={(e) => setMaxMarks(e.target.value)}
            />
          ) : (
            <div />
          )}
          <Toggle
            checked={allowLate}
            onChange={setAllowLate}
            label="Accept late work"
            description="Shown as late after the due date"
          />
          <Toggle
            checked={notify}
            onChange={setNotify}
            label="Tell students and parents"
            description="App notification now"
          />
        </div>
      </form>
    </Modal>
  );
}

// ---------------- List ----------------

type When = 'open' | 'past';

export function HomeworkPage() {
  const navigate = useNavigate();
  const lookups = useLookups();
  const today = todayIst();
  const [when, setWhen] = useState<When>('open');
  const [batchId, setBatchId] = useState('');
  const [creating, setCreating] = useState(false);

  const list = useQuery({
    queryKey: [...homeworkKey, 'list', when, batchId],
    queryFn: () =>
      api.get<{ items: Homework[] }>('/homework', { when, batchId: batchId || undefined }),
  });
  const rows = list.data?.items ?? [];
  const toCheck = rows.reduce(
    (n, h) => n + h.counts.submitted + h.counts.late - h.counts.checked,
    0,
  );
  const dueSoon = rows.filter((h) => h.dueDate <= addDays(today, 1) && h.dueDate >= today).length;
  const handIn = rows.reduce((n, h) => n + h.counts.students, 0);
  const handedIn = rows.reduce((n, h) => n + h.counts.submitted + h.counts.late, 0);

  const columns: Column<Homework>[] = [
    {
      key: 'title',
      header: 'Homework',
      sort: (h) => h.title,
      cell: (h) => (
        <div className="flex items-start gap-3">
          <span className="mt-1.5">
            <SubjectDot color={h.subjectColor} />
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{h.title}</p>
            <p className="flex items-center gap-2 text-xs text-slate-500">
              {h.subjectName} · {h.batches.map((b) => b.name).join(', ')}
              <AttachmentCount count={h.files.length} />
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'due',
      header: 'Due',
      sort: (h) => h.dueDate,
      cell: (h) => {
        const d = dueLabel(h.dueDate, today);
        return <Badge tone={d.tone}>{d.text}</Badge>;
      },
    },
    {
      key: 'in',
      header: 'Handed in',
      sort: (h) =>
        h.counts.students ? (h.counts.submitted + h.counts.late) / h.counts.students : 0,
      cell: (h) => {
        const n = h.counts.submitted + h.counts.late;
        return (
          <div className="w-32">
            <ProgressBar
              value={h.counts.students ? (n / h.counts.students) * 100 : 0}
              tone={n >= h.counts.students ? 'success' : 'brand'}
            />
            <p className="tabular mt-1 text-xs text-slate-500">
              {n} of {h.counts.students}
              {h.counts.late ? ` · ${h.counts.late} late` : ''}
            </p>
          </div>
        );
      },
    },
    {
      key: 'checked',
      header: 'To check',
      align: 'right',
      sort: (h) => h.counts.submitted + h.counts.late - h.counts.checked,
      cell: (h) => {
        const left = h.counts.submitted + h.counts.late - h.counts.checked;
        return left > 0 ? (
          <Badge tone="warning">{left} to check</Badge>
        ) : (
          <span className="text-xs text-slate-400">{h.counts.checked ? 'All checked' : '—'}</span>
        );
      },
    },
    {
      key: 'by',
      header: 'Given by',
      cell: (h) => <span className="text-slate-600">{h.createdByName ?? '—'}</span>,
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Homework"
        description="Give homework with worksheets, see who handed it in and check it in one grid."
        actions={
          <Button icon={Plus} onClick={() => setCreating(true)}>
            Give homework
          </Button>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Due today or tomorrow" value={dueSoon} icon={CalendarClock} tone="info" />
        <StatCard
          label="Waiting to be checked"
          value={toCheck}
          icon={ClipboardCheck}
          tone={toCheck ? 'warning' : 'success'}
          hint={toCheck ? 'Open a homework to check it' : 'All caught up'}
        />
        <StatCard
          label="Handed in"
          value={handIn ? `${Math.round((handedIn / handIn) * 100)}%` : '—'}
          icon={Inbox}
          tone="violet"
          hint={`${handedIn} of ${handIn} in this list`}
        />
      </div>
      <Toolbar>
        <Tabs<When>
          value={when}
          onChange={setWhen}
          tabs={[
            { value: 'open', label: 'Open' },
            { value: 'past', label: 'Past due' },
          ]}
        />
        <Select
          aria-label="Batch"
          className="ml-auto"
          value={batchId}
          placeholder="All batches"
          onChange={(e) => setBatchId(e.target.value)}
          options={toOptions(lookups.data?.batches)}
        />
      </Toolbar>
      {list.isError ? <Alert tone="danger">{errorMessage(list.error)}</Alert> : null}
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(h) => h.id}
          loading={list.isPending}
          onRowClick={(h) => void navigate(`/homework/${h.id}`)}
          initialSort={{ key: 'due', dir: when === 'open' ? 'asc' : 'desc' }}
          empty={
            <EmptyState
              icon={BookOpenCheck}
              title={when === 'open' ? 'No open homework' : 'Nothing past due'}
              description="Homework you give shows up in students' and parents' apps straight away."
              action={
                <Button icon={Plus} onClick={() => setCreating(true)}>
                  Give homework
                </Button>
              }
            />
          }
        />
      </Card>
      {creating ? (
        <HomeworkModal
          open
          onClose={() => setCreating(false)}
          onSaved={(h) => void navigate(`/homework/${h.id}`)}
        />
      ) : null}
    </>
  );
}

// ---------------- Detail and checking ----------------

interface Draft {
  grade: Grade | '';
  marks: string;
  remark: string;
  returned: boolean;
}

const draftOf = (s: Submission): Draft => ({
  grade: s.grade ?? '',
  marks: s.marks === null ? '' : String(s.marks),
  remark: s.remark ?? '',
  returned: s.status === 'returned',
});

export function HomeworkDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [filter, setFilter] = useState<'all' | 'in' | 'pending'>('all');
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [notify, setNotify] = useState(true);
  const today = todayIst();

  const res = useQuery({
    queryKey: [...homeworkKey, 'detail', id],
    queryFn: () => api.get<HomeworkDetail>(`/homework/${id}`),
  });
  const h = res.data;

  // Reset the checking grid whenever fresh data arrives (adjusting state during render).
  const [loaded, setLoaded] = useState<HomeworkDetail | undefined>(undefined);
  if (h && h !== loaded) {
    setLoaded(h);
    setDrafts(Object.fromEntries(h.submissions.map((s) => [s.studentId, draftOf(s)])));
  }

  const changed = useMemo(() => {
    if (!h) return [];
    return h.submissions.filter((s) => {
      const d = drafts[s.studentId];
      if (!d) return false;
      const o = draftOf(s);
      const touched =
        d.grade !== o.grade ||
        d.marks !== o.marks ||
        d.remark !== o.remark ||
        d.returned !== o.returned;
      return touched && (d.returned || d.grade !== '' || d.marks !== '');
    });
  }, [h, drafts]);

  const save = useSave({
    fn: () =>
      api.post<HomeworkDetail>(`/homework/${id}/check`, {
        notify,
        entries: changed.map((s) => {
          const d = drafts[s.studentId]!;
          return {
            studentId: s.studentId,
            grade: h!.maxMarks === null && d.grade ? d.grade : null,
            marks: h!.maxMarks !== null && d.marks !== '' ? Number(d.marks) : null,
            remark: d.remark || null,
            returned: d.returned,
          };
        }),
      }),
    success: () => `Saved ${changed.length} ${changed.length === 1 ? 'student' : 'students'}`,
    invalidate: [homeworkKey],
  });
  const remove = useSave({
    fn: () => api.del(`/homework/${id}`),
    success: 'Homework deleted',
    invalidate: [homeworkKey],
    onDone: () => void navigate('/homework'),
  });

  if (res.isError) return <Alert tone="danger">{errorMessage(res.error)}</Alert>;
  if (!h) return <Skeleton className="h-96" />;

  const set = (studentId: number, patch: Partial<Draft>) =>
    setDrafts((all) => ({ ...all, [studentId]: { ...all[studentId]!, ...patch } }));
  const isIn = (s: Submission) => s.status !== 'pending';
  const rows = h.submissions.filter((s) =>
    filter === 'all' ? true : filter === 'in' ? isIn(s) : !isIn(s),
  );
  const due = dueLabel(h.dueDate, today);
  const handedIn = h.counts.submitted + h.counts.late;

  const gradeAllIn = (grade: Grade) =>
    setDrafts((all) => {
      const next = { ...all };
      for (const s of h.submissions)
        if (isIn(s) && s.status !== 'checked' && !next[s.studentId]?.grade)
          next[s.studentId] = { ...next[s.studentId]!, grade, returned: false };
      return next;
    });

  const columns: Column<Submission>[] = [
    {
      key: 'name',
      header: 'Student',
      sort: (s) => s.studentName,
      cell: (s) => (
        <div>
          <button
            type="button"
            className="font-medium text-slate-900 hover:text-brand-700"
            onClick={() => void navigate(`/students/${s.studentId}`)}
          >
            {s.studentName}
          </button>
          <p className="text-xs text-slate-500">
            {s.admissionNo} · {s.batchName}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      sort: (s) => s.status,
      cell: (s) => (
        <div>
          <Badge tone={STATUS_TONE[s.status]} dot>
            {SUBMISSION_STATUS_LABELS[s.status]}
          </Badge>
          {s.submittedAt ? (
            <p className="mt-1 text-xs text-slate-500">{formatDateTime(s.submittedAt)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'work',
      header: 'Answer',
      cell: (s) =>
        s.text || s.files.length ? (
          <div className="max-w-sm space-y-1.5">
            {s.text ? <p className="line-clamp-3 text-sm text-slate-600">{s.text}</p> : null}
            <FileList files={s.files} />
          </div>
        ) : (
          <span className="text-xs text-slate-400">
            {isIn(s) ? '—' : 'Not handed in. You can still grade paper work.'}
          </span>
        ),
    },
    {
      key: 'grade',
      header: h.maxMarks === null ? 'Grade' : `Marks /${h.maxMarks}`,
      cell: (s) => {
        const d = drafts[s.studentId];
        if (!d) return null;
        return h.maxMarks === null ? (
          <div className="flex flex-wrap gap-1">
            {GRADES.map((g) => (
              <button
                key={g}
                type="button"
                aria-pressed={d.grade === g}
                onClick={() => set(s.studentId, { grade: d.grade === g ? '' : g, returned: false })}
                className={cn(
                  'w-9 rounded-md border py-1 text-xs font-semibold transition',
                  d.grade === g
                    ? 'border-brand-500 bg-brand-600 text-white'
                    : 'border-slate-200 text-slate-600 hover:border-slate-300',
                )}
              >
                {g}
              </button>
            ))}
          </div>
        ) : (
          <input
            aria-label={`Marks for ${s.studentName}`}
            type="number"
            min={0}
            max={h.maxMarks}
            step="0.5"
            value={d.marks}
            onChange={(e) => set(s.studentId, { marks: e.target.value, returned: false })}
            className={cn(
              'tabular w-20 rounded-lg border px-2.5 py-1.5 text-right text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none',
              d.marks !== '' && Number(d.marks) > h.maxMarks
                ? 'border-red-400 bg-red-50'
                : 'border-slate-200',
            )}
          />
        );
      },
    },
    {
      key: 'remark',
      header: 'Remark',
      cell: (s) => {
        const d = drafts[s.studentId];
        if (!d) return null;
        return (
          <div className="flex items-center gap-1.5">
            <input
              aria-label={`Remark for ${s.studentName}`}
              value={d.remark}
              maxLength={500}
              placeholder="Optional"
              onChange={(e) => set(s.studentId, { remark: e.target.value })}
              className="w-48 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 focus:outline-none"
            />
            <IconButton
              icon={RotateCcw}
              label={d.returned ? 'Keep, not redo' : 'Send back to redo'}
              className={d.returned ? 'bg-red-50 text-red-600' : undefined}
              onClick={() => set(s.studentId, { returned: !d.returned, grade: '', marks: '' })}
            />
          </div>
        );
      },
    },
  ];

  return (
    <>
      <button
        type="button"
        onClick={() => void navigate('/homework')}
        className="mb-4 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="size-4" /> All homework
      </button>
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-2">
            <SubjectDot color={h.subjectColor} /> {h.subjectName} ·{' '}
            {h.batches.map((b) => b.name).join(', ')}
          </span>
        }
        title={h.title}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge tone={due.tone}>{due.text}</Badge>
            <span>
              Given {formatDate(h.assignedOn, true)}
              {h.createdByName ? ` by ${h.createdByName}` : ''} ·{' '}
              {h.maxMarks === null ? 'Graded A+ to E' : `Out of ${h.maxMarks}`}
              {h.allowLate ? '' : ' · No late work'}
            </span>
          </span>
        }
        actions={
          <>
            <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
              Edit
            </Button>
            <IconButton icon={Trash2} label="Delete homework" onClick={() => setDeleting(true)} />
          </>
        }
      />
      {h.description || h.files.length ? (
        <Card className="mb-6">
          {h.description ? (
            <p className="text-sm whitespace-pre-line text-slate-700">{h.description}</p>
          ) : null}
          {h.files.length ? (
            <div className={h.description ? 'mt-4' : ''}>
              <FileList files={h.files} />
            </div>
          ) : null}
        </Card>
      ) : null}
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <StatCard label="Students" value={h.counts.students} icon={Inbox} tone="brand" />
        <StatCard
          label="Handed in"
          value={handedIn}
          icon={BookOpenCheck}
          tone="info"
          hint={h.counts.late ? `${h.counts.late} late` : 'None late'}
        />
        <StatCard
          label="Not yet"
          value={h.counts.students - handedIn}
          icon={CalendarClock}
          tone={h.counts.students - handedIn ? 'warning' : 'success'}
        />
        <StatCard label="Checked" value={h.counts.checked} icon={CheckCheck} tone="success" />
      </div>
      <Toolbar>
        <Tabs
          value={filter}
          onChange={setFilter}
          tabs={[
            { value: 'all', label: 'Everyone', count: h.submissions.length },
            { value: 'in', label: 'Handed in', count: handedIn },
            { value: 'pending', label: 'Not yet', count: h.submissions.length - handedIn },
          ]}
        />
        {h.maxMarks === null ? (
          <Select
            aria-label="Grade everyone who handed in"
            className="ml-auto"
            value=""
            placeholder="Grade all handed in…"
            onChange={(e) => e.target.value && gradeAllIn(e.target.value as Grade)}
            options={GRADES.map((g) => ({ value: g, label: `Give ${g} to the rest` }))}
          />
        ) : null}
      </Toolbar>
      {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={rows}
          rowKey={(s) => s.studentId}
          empty={
            <EmptyState
              icon={Inbox}
              title="No students here"
              description="Students in the homework's batches on the day it was given are listed."
            />
          }
        />
      </Card>
      {changed.length ? (
        <div className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white/95 px-5 py-3 shadow-lg backdrop-blur">
          <p className="text-sm text-slate-700">
            <span className="font-semibold">{changed.length}</span> unsaved{' '}
            {changed.length === 1 ? 'change' : 'changes'}
          </p>
          <Toggle checked={notify} onChange={setNotify} label="Tell families" />
          <div className="ml-auto flex gap-2">
            <Button
              variant="ghost"
              onClick={() =>
                setDrafts(Object.fromEntries(h.submissions.map((s) => [s.studentId, draftOf(s)])))
              }
            >
              Undo
            </Button>
            <Button loading={save.isPending} icon={CheckCheck} onClick={() => save.mutate()}>
              Save checking
            </Button>
          </div>
        </div>
      ) : null}
      {editing ? <HomeworkModal open onClose={() => setEditing(false)} homework={h} /> : null}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        danger
        title="Delete this homework?"
        description={
          remove.error
            ? errorMessage(remove.error)
            : 'It disappears from the apps. Homework that students have handed in cannot be deleted.'
        }
        confirmLabel="Delete"
      />
    </>
  );
}
