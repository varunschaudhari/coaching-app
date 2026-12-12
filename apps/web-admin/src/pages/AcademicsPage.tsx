import type {
  AcademicYear,
  AcademicYearBody,
  Centre,
  CentreBody,
  Chapter,
  Course,
  CourseBody,
  Room,
  RoomBody,
  Subject,
  SubjectBody,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpen,
  Building2,
  CalendarRange,
  ChevronRight,
  GraduationCap,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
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
  IconButton,
  Input,
  Modal,
  PageHeader,
  Skeleton,
  Tabs,
  Textarea,
  Toggle,
  type Column,
} from '../components/ui';
import { cn } from '../components/ui/cn';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate } from '../lib/format';
import { lookupsKey, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';

type Tab = 'courses' | 'syllabus' | 'centres' | 'years';

export function AcademicsPage() {
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'courses';
  return (
    <div>
      <PageHeader
        eyebrow="Academics"
        title="Courses & subjects"
        description="What you teach, where, and in which academic year. Batches and the timetable build on these."
      />
      <Tabs
        className="mb-6"
        value={tab}
        onChange={(v) => setParams({ tab: v })}
        tabs={[
          { value: 'courses', label: 'Courses' },
          { value: 'syllabus', label: 'Subjects & syllabus' },
          { value: 'centres', label: 'Centres & rooms' },
          { value: 'years', label: 'Academic years' },
        ]}
      />
      {tab === 'courses' ? <CoursesTab /> : null}
      {tab === 'syllabus' ? <SyllabusTab /> : null}
      {tab === 'centres' ? <CentresTab /> : null}
      {tab === 'years' ? <YearsTab /> : null}
    </div>
  );
}

// ---------------- Courses ----------------

function CoursesTab() {
  const canManage = useCan('batches.manage');
  const courses = useQuery({
    queryKey: ['courses'],
    queryFn: () => api.get<{ items: Course[] }>('/courses'),
  });
  const [editing, setEditing] = useState<Course | 'new' | null>(null);

  return (
    <>
      <div className="mb-4 flex justify-end">
        {canManage ? (
          <Button icon={Plus} onClick={() => setEditing('new')}>
            New course
          </Button>
        ) : null}
      </div>
      <Alert>{courses.error ? errorMessage(courses.error) : null}</Alert>
      {courses.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-44 rounded-2xl" />
          ))}
        </div>
      ) : courses.data?.items.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.data.items.map((c) => (
            <button
              key={c.id}
              type="button"
              disabled={!canManage}
              onClick={() => setEditing(c)}
              className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-card transition hover:-translate-y-0.5 hover:shadow-pop disabled:cursor-default disabled:hover:translate-y-0"
            >
              <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand-500 to-brand-300" />
              <div className="flex items-start justify-between gap-3">
                <span className="rounded-xl bg-brand-50 p-2.5 text-brand-600">
                  <GraduationCap className="size-5" />
                </span>
                {c.isActive ? null : <Badge>Inactive</Badge>}
              </div>
              <h3 className="mt-4 font-semibold text-slate-900">{c.name}</h3>
              <p className="mt-0.5 text-sm text-slate-500">
                {[c.code, c.target, c.durationMonths ? `${c.durationMonths} months` : null]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {c.subjects.map((s) => (
                  <SubjectChip key={s.id} name={s.name} color={s.color} />
                ))}
                {c.subjects.length === 0 ? (
                  <span className="text-xs text-slate-400">No subjects yet</span>
                ) : null}
              </div>
              <div className="mt-auto flex items-center justify-between pt-5 text-sm">
                <span className="text-slate-500">
                  <span className="tabular font-semibold text-slate-900">{c.batchCount}</span>{' '}
                  {c.batchCount === 1 ? 'batch' : 'batches'}
                </span>
                {canManage ? (
                  <ChevronRight className="size-4 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-brand-500" />
                ) : null}
              </div>
            </button>
          ))}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={GraduationCap}
            title="No courses yet"
            description="Add your first course, such as JEE Main two-year or Class 10 Board."
            action={
              canManage ? (
                <Button icon={Plus} onClick={() => setEditing('new')}>
                  New course
                </Button>
              ) : null
            }
          />
        </Card>
      )}
      {editing ? <CourseDrawer course={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

export function SubjectChip({ name, color }: { name: string; color: string | null }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200/80 ring-inset">
      <span className="size-2 rounded-full" style={{ background: color ?? '#94a3b8' }} />
      {name}
    </span>
  );
}

function CourseDrawer({ course, onClose }: { course: Course | 'new'; onClose: () => void }) {
  const isNew = course === 'new';
  const subjects = useQuery({
    queryKey: ['subjects'],
    queryFn: () => api.get<{ items: Subject[] }>('/subjects'),
  });
  const [form, setForm] = useState({
    name: isNew ? '' : course.name,
    code: isNew ? '' : course.code,
    target: isNew ? '' : (course.target ?? ''),
    description: isNew ? '' : (course.description ?? ''),
    durationMonths: isNew ? '' : String(course.durationMonths ?? ''),
    isActive: isNew ? true : course.isActive,
    subjectIds: isNew ? [] : course.subjects.map((s) => s.id),
  });
  const save = useSave({
    fn: (body: CourseBody) =>
      isNew ? api.post<Course>('/courses', body) : api.put<Course>(`/courses/${course.id}`, body),
    success: isNew ? 'Course added' : 'Course saved',
    invalidate: [['courses'], lookupsKey],
    onDone: onClose,
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate({
      name: form.name,
      code: form.code,
      target: form.target,
      description: form.description,
      durationMonths: form.durationMonths ? Number(form.durationMonths) : null,
      isActive: form.isActive,
      subjectIds: form.subjectIds,
    });
  }
  const toggleSubject = (id: number) =>
    setForm((f) => ({
      ...f,
      subjectIds: f.subjectIds.includes(id)
        ? f.subjectIds.filter((x) => x !== id)
        : [...f.subjectIds, id],
    }));

  return (
    <Drawer
      open
      onClose={onClose}
      title={isNew ? 'New course' : 'Edit course'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="course-form" loading={save.isPending}>
            Save course
          </Button>
        </>
      }
    >
      <form id="course-form" className="space-y-4" onSubmit={submit}>
        <Input
          label="Course name"
          placeholder="JEE Main two-year"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <FormGrid>
          <Input
            label="Short code"
            placeholder="JEE2Y"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            required
          />
          <Input
            label="Duration (months)"
            type="number"
            min={1}
            max={60}
            value={form.durationMonths}
            onChange={(e) => setForm({ ...form, durationMonths: e.target.value })}
          />
        </FormGrid>
        <Input
          label="Prepares for"
          placeholder="JEE Main, NEET, Class 10 Board…"
          value={form.target}
          onChange={(e) => setForm({ ...form, target: e.target.value })}
        />
        <Textarea
          label="Description"
          rows={3}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Subjects</p>
          {subjects.data?.items.length ? (
            <div className="flex flex-wrap gap-2">
              {subjects.data.items.map((s) => {
                const on = form.subjectIds.includes(s.id);
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => toggleSubject(s.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium ring-1 transition ring-inset',
                      on
                        ? 'bg-brand-50 text-brand-700 ring-brand-200'
                        : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
                    )}
                  >
                    <span
                      className="size-2 rounded-full"
                      style={{ background: s.color ?? '#94a3b8' }}
                    />
                    {s.name}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-slate-500">
              Add subjects in the Subjects & syllabus tab first.
            </p>
          )}
        </div>
        <Toggle
          checked={form.isActive}
          onChange={(v) => setForm({ ...form, isActive: v })}
          label="Open for admissions"
          description="Inactive courses stay in reports but are hidden from new batches."
        />
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Drawer>
  );
}

// ---------------- Subjects & syllabus ----------------

const PALETTE = [
  '#2563eb',
  '#16a34a',
  '#db2777',
  '#ea580c',
  '#7c3aed',
  '#0891b2',
  '#ca8a04',
  '#475569',
];

function SyllabusTab() {
  const canManage = useCan('batches.manage');
  const subjects = useQuery({
    queryKey: ['subjects'],
    queryFn: () => api.get<{ items: Subject[] }>('/subjects'),
  });
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<Subject | 'new' | null>(null);
  const current = selected ?? subjects.data?.items[0]?.id ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      <Card
        padded={false}
        title="Subjects"
        actions={
          canManage ? (
            <IconButton icon={Plus} label="Add subject" onClick={() => setEditing('new')} />
          ) : null
        }
      >
        {subjects.isPending ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </div>
        ) : subjects.data?.items.length ? (
          <ul className="p-2">
            {subjects.data.items.map((s) => (
              <li key={s.id}>
                <div
                  className={cn(
                    'group flex items-center gap-3 rounded-xl px-3 py-2.5 transition',
                    current === s.id ? 'bg-brand-50' : 'hover:bg-slate-50',
                  )}
                >
                  <button
                    type="button"
                    className="flex flex-1 items-center gap-3 text-left"
                    onClick={() => setSelected(s.id)}
                  >
                    <span
                      className="flex size-8 items-center justify-center rounded-lg text-xs font-bold text-white"
                      style={{ background: s.color ?? '#64748b' }}
                    >
                      {s.code.slice(0, 3)}
                    </span>
                    <span className="flex-1">
                      <span className="block text-sm font-medium text-slate-900">{s.name}</span>
                      <span className="block text-xs text-slate-500">
                        {s.chapterCount} {s.chapterCount === 1 ? 'chapter' : 'chapters'}
                      </span>
                    </span>
                  </button>
                  {canManage ? (
                    <IconButton
                      icon={Pencil}
                      label={`Edit ${s.name}`}
                      className="opacity-0 group-hover:opacity-100 focus:opacity-100"
                      onClick={() => setEditing(s)}
                    />
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={BookOpen}
            title="No subjects"
            description="Add Physics, Maths and so on."
          />
        )}
      </Card>
      {current ? (
        <ChapterList subjectId={current} canManage={canManage} />
      ) : (
        <Card>
          <EmptyState
            icon={BookOpen}
            title="Pick a subject"
            description="Its chapters and topics show here."
          />
        </Card>
      )}
      {editing ? <SubjectModal subject={editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function SubjectModal({ subject, onClose }: { subject: Subject | 'new'; onClose: () => void }) {
  const isNew = subject === 'new';
  const [form, setForm] = useState({
    name: isNew ? '' : subject.name,
    code: isNew ? '' : subject.code,
    color: isNew ? PALETTE[0]! : (subject.color ?? PALETTE[0]!),
  });
  const save = useSave({
    fn: (body: SubjectBody) =>
      isNew ? api.post('/subjects', body) : api.put(`/subjects/${subject.id}`, body),
    success: 'Subject saved',
    invalidate: [['subjects'], ['courses'], lookupsKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add subject' : 'Edit subject'}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="subject-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="subject-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(form);
        }}
      >
        <Input
          label="Name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <Input
          label="Code"
          placeholder="PHY"
          value={form.code}
          onChange={(e) => setForm({ ...form, code: e.target.value })}
          required
        />
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Colour on the timetable</p>
          <div className="flex flex-wrap gap-2">
            {PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Colour ${c}`}
                onClick={() => setForm({ ...form, color: c })}
                className={cn(
                  'size-8 rounded-full ring-offset-2 transition',
                  form.color === c ? 'ring-2 ring-slate-900' : 'hover:scale-110',
                )}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Modal>
  );
}

function ChapterList({ subjectId, canManage }: { subjectId: number; canManage: boolean }) {
  const chapters = useQuery({
    queryKey: ['chapters', subjectId],
    queryFn: () => api.get<{ items: Chapter[] }>(`/subjects/${subjectId}/chapters`),
  });
  const [editing, setEditing] = useState<Chapter | 'new' | null>(null);
  const [deleting, setDeleting] = useState<Chapter | null>(null);
  const [topicFor, setTopicFor] = useState<Chapter | null>(null);
  const remove = useSave({
    fn: (id: number) => api.del(`/chapters/${id}`),
    success: 'Chapter deleted',
    invalidate: [['chapters', subjectId], ['subjects']],
    onDone: () => setDeleting(null),
  });
  const removeTopic = useSave({
    fn: (id: number) => api.del(`/topics/${id}`),
    invalidate: [['chapters', subjectId]],
  });
  const totalHours = chapters.data?.items.reduce((sum, c) => sum + c.plannedHours, 0) ?? 0;

  return (
    <Card
      padded={false}
      title="Chapters & topics"
      description={
        chapters.data
          ? `${chapters.data.items.length} chapters · ${totalHours} planned hours`
          : undefined
      }
      actions={
        canManage ? (
          <Button size="sm" icon={Plus} onClick={() => setEditing('new')}>
            Add chapter
          </Button>
        ) : null
      }
    >
      <Alert>
        {chapters.error
          ? errorMessage(chapters.error)
          : remove.error
            ? errorMessage(remove.error)
            : null}
      </Alert>
      {chapters.isPending ? (
        <div className="space-y-2 p-5">
          <Skeleton className="h-14" />
          <Skeleton className="h-14" />
        </div>
      ) : chapters.data?.items.length ? (
        <ol className="divide-y divide-slate-100">
          {chapters.data.items.map((c, i) => (
            <li key={c.id} className="px-5 py-4 sm:px-6">
              <div className="flex items-start gap-4">
                <span className="tabular mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
                  {i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-slate-900">{c.name}</p>
                    {c.level ? <Badge tone="info">Class {c.level}</Badge> : null}
                    {c.plannedHours ? (
                      <span className="text-xs text-slate-500">{c.plannedHours} h</span>
                    ) : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {c.topics.map((t) => (
                      <span
                        key={t.id}
                        className="group inline-flex items-center gap-1 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-600 ring-1 ring-slate-200/70 ring-inset"
                      >
                        {t.name}
                        {canManage ? (
                          <button
                            type="button"
                            aria-label={`Remove ${t.name}`}
                            className="hidden text-slate-400 group-hover:inline hover:text-red-600"
                            onClick={() => removeTopic.mutate(t.id)}
                          >
                            ×
                          </button>
                        ) : null}
                      </span>
                    ))}
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => setTopicFor(c)}
                        className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-brand-600 hover:bg-brand-50"
                      >
                        <Plus className="size-3" /> Topic
                      </button>
                    ) : null}
                  </div>
                </div>
                {canManage ? (
                  <div className="flex shrink-0">
                    <IconButton icon={Pencil} label="Edit chapter" onClick={() => setEditing(c)} />
                    <IconButton
                      icon={Trash2}
                      label="Delete chapter"
                      onClick={() => setDeleting(c)}
                    />
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState
          icon={BookOpen}
          title="No chapters yet"
          description="Chapters and topics drive syllabus progress, the question bank and weak-chapter reports."
        />
      )}
      {editing ? (
        <ChapterModal subjectId={subjectId} chapter={editing} onClose={() => setEditing(null)} />
      ) : null}
      {topicFor ? <TopicModal chapter={topicFor} onClose={() => setTopicFor(null)} /> : null}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && remove.mutate(deleting.id)}
        title="Delete this chapter?"
        description={`${deleting?.name ?? ''} and its topics will be removed. Chapters already used in classes or questions cannot be deleted.`}
        confirmLabel="Delete"
        danger
        loading={remove.isPending}
      />
    </Card>
  );
}

function ChapterModal({
  subjectId,
  chapter,
  onClose,
}: {
  subjectId: number;
  chapter: Chapter | 'new';
  onClose: () => void;
}) {
  const isNew = chapter === 'new';
  const [form, setForm] = useState({
    name: isNew ? '' : chapter.name,
    level: isNew ? '' : (chapter.level ?? ''),
    plannedHours: isNew ? '' : String(chapter.plannedHours || ''),
    sortOrder: isNew ? '' : String(chapter.sortOrder),
    topics: '',
  });
  const save = useSave({
    fn: (body: object) =>
      isNew ? api.post('/chapters', body) : api.put(`/chapters/${chapter.id}`, body),
    success: 'Chapter saved',
    invalidate: [['chapters', subjectId], ['subjects']],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add chapter' : 'Edit chapter'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="chapter-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="chapter-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            subjectId,
            name: form.name,
            level: form.level,
            plannedHours: Number(form.plannedHours || 0),
            sortOrder: Number(form.sortOrder || 0),
            topics: isNew
              ? form.topics
                  .split('\n')
                  .map((t) => t.trim())
                  .filter(Boolean)
              : undefined,
          });
        }}
      >
        <Input
          label="Chapter name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <FormGrid cols={3}>
          <Input
            label="Class / level"
            placeholder="11"
            value={form.level}
            onChange={(e) => setForm({ ...form, level: e.target.value })}
          />
          <Input
            label="Planned hours"
            type="number"
            min={0}
            step="0.5"
            value={form.plannedHours}
            onChange={(e) => setForm({ ...form, plannedHours: e.target.value })}
          />
          <Input
            label="Order"
            type="number"
            min={0}
            value={form.sortOrder}
            onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
          />
        </FormGrid>
        {isNew ? (
          <Textarea
            label="Topics"
            hint="One per line. You can add more later."
            rows={5}
            value={form.topics}
            onChange={(e) => setForm({ ...form, topics: e.target.value })}
          />
        ) : null}
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Modal>
  );
}

function TopicModal({ chapter, onClose }: { chapter: Chapter; onClose: () => void }) {
  const [name, setName] = useState('');
  const save = useSave({
    fn: () =>
      api.post('/topics', { chapterId: chapter.id, name, sortOrder: chapter.topics.length }),
    success: 'Topic added',
    invalidate: [['chapters', chapter.subjectId]],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title="Add topic"
      description={chapter.name}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="topic-form" loading={save.isPending}>
            Add
          </Button>
        </>
      }
    >
      <form
        id="topic-form"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(undefined);
        }}
      >
        <Input label="Topic" value={name} onChange={(e) => setName(e.target.value)} required />
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Modal>
  );
}

// ---------------- Centres & rooms ----------------

function CentresTab() {
  const canManage = useCan('batches.manage');
  const centres = useQuery({
    queryKey: ['centres'],
    queryFn: () => api.get<{ items: Centre[] }>('/centres'),
  });
  const rooms = useQuery({
    queryKey: ['rooms'],
    queryFn: () => api.get<{ items: Room[] }>('/rooms'),
  });
  const [centre, setCentre] = useState<Centre | 'new' | null>(null);
  const [room, setRoom] = useState<{ room: Room | null; centreId: number } | null>(null);

  return (
    <>
      <div className="mb-4 flex justify-end">
        {canManage ? (
          <Button icon={Plus} onClick={() => setCentre('new')}>
            Add centre
          </Button>
        ) : null}
      </div>
      <Alert>{centres.error ? errorMessage(centres.error) : null}</Alert>
      {centres.isPending ? (
        <Skeleton className="h-40 rounded-2xl" />
      ) : centres.data?.items.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {centres.data.items.map((c) => {
            const list = rooms.data?.items.filter((r) => r.centreId === c.id) ?? [];
            return (
              <Card
                key={c.id}
                title={
                  <span className="flex items-center gap-2">
                    <Building2 className="size-4 text-brand-500" />
                    {c.name}
                    <Badge>{c.code}</Badge>
                    {c.isActive ? null : <Badge tone="warning">Inactive</Badge>}
                  </span>
                }
                description={[c.address, c.phone].filter(Boolean).join(' · ') || undefined}
                actions={
                  canManage ? (
                    <IconButton icon={Pencil} label="Edit centre" onClick={() => setCentre(c)} />
                  ) : null
                }
              >
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {list.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      disabled={!canManage}
                      onClick={() => setRoom({ room: r, centreId: c.id })}
                      className={cn(
                        'rounded-xl border border-slate-200 p-3 text-left transition hover:border-brand-300 hover:bg-brand-50/40 disabled:hover:border-slate-200 disabled:hover:bg-transparent',
                        !r.isActive && 'opacity-50',
                      )}
                    >
                      <p className="text-sm font-medium text-slate-900">{r.name}</p>
                      <p className="text-xs text-slate-500">{r.capacity} seats</p>
                    </button>
                  ))}
                  {canManage ? (
                    <button
                      type="button"
                      onClick={() => setRoom({ room: null, centreId: c.id })}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 p-3 text-sm font-medium text-slate-500 transition hover:border-brand-400 hover:text-brand-600"
                    >
                      <Plus className="size-4" /> Room
                    </button>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={Building2}
            title="No centres yet"
            description="Add your main branch first."
          />
        </Card>
      )}
      {centre ? <CentreModal centre={centre} onClose={() => setCentre(null)} /> : null}
      {room ? (
        <RoomModal room={room.room} centreId={room.centreId} onClose={() => setRoom(null)} />
      ) : null}
    </>
  );
}

function CentreModal({ centre, onClose }: { centre: Centre | 'new'; onClose: () => void }) {
  const isNew = centre === 'new';
  const [form, setForm] = useState<CentreBody>({
    name: isNew ? '' : centre.name,
    code: isNew ? '' : centre.code,
    address: isNew ? '' : (centre.address ?? ''),
    phone: isNew ? '' : (centre.phone ?? ''),
    isActive: isNew ? true : centre.isActive,
  });
  const save = useSave({
    fn: (body: CentreBody) =>
      isNew ? api.post('/centres', body) : api.put(`/centres/${centre.id}`, body),
    success: 'Centre saved',
    invalidate: [['centres'], ['rooms'], lookupsKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add centre' : 'Edit centre'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="centre-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="centre-form"
        className="space-y-4"
        onSubmit={(e) => (e.preventDefault(), save.mutate(form))}
      >
        <FormGrid>
          <Input
            label="Name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            required
          />
          <Input
            label="Code"
            placeholder="MAIN"
            value={form.code}
            onChange={(e) => setForm({ ...form, code: e.target.value })}
            required
          />
        </FormGrid>
        <Input
          label="Address"
          value={form.address ?? ''}
          onChange={(e) => setForm({ ...form, address: e.target.value })}
        />
        <Input
          label="Phone"
          value={form.phone ?? ''}
          onChange={(e) => setForm({ ...form, phone: e.target.value })}
        />
        <Checkbox
          label="Active"
          checked={!!form.isActive}
          onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
        />
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Modal>
  );
}

function RoomModal({
  room,
  centreId,
  onClose,
}: {
  room: Room | null;
  centreId: number;
  onClose: () => void;
}) {
  const [form, setForm] = useState({
    name: room?.name ?? '',
    capacity: String(room?.capacity ?? 40),
    isActive: room?.isActive ?? true,
  });
  const save = useSave({
    fn: (body: RoomBody) => (room ? api.put(`/rooms/${room.id}`, body) : api.post('/rooms', body)),
    success: 'Room saved',
    invalidate: [['rooms'], lookupsKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={room ? 'Edit room' : 'Add room'}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="room-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="room-form"
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({
            centreId,
            name: form.name,
            capacity: Number(form.capacity),
            isActive: form.isActive,
          });
        }}
      >
        <Input
          label="Room name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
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
        <Checkbox
          label="Available for classes"
          checked={form.isActive}
          onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
        />
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Modal>
  );
}

// ---------------- Academic years ----------------

function YearsTab() {
  const canManage = useCan('batches.manage');
  const years = useQuery({
    queryKey: ['academic-years'],
    queryFn: () => api.get<{ items: AcademicYear[] }>('/academic-years'),
  });
  const [editing, setEditing] = useState<AcademicYear | 'new' | null>(null);
  const columns: Column<AcademicYear>[] = [
    {
      key: 'name',
      header: 'Year',
      cell: (y) => (
        <span className="flex items-center gap-2 font-medium text-slate-900">
          {y.name}
          {y.isCurrent ? (
            <Badge tone="success" dot>
              Current
            </Badge>
          ) : null}
        </span>
      ),
    },
    { key: 'from', header: 'Starts', cell: (y) => formatDate(y.startsOn) },
    { key: 'to', header: 'Ends', cell: (y) => formatDate(y.endsOn) },
  ];
  return (
    <>
      <div className="mb-4 flex justify-end">
        {canManage ? (
          <Button icon={Plus} onClick={() => setEditing('new')}>
            Add year
          </Button>
        ) : null}
      </div>
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={years.data?.items}
          rowKey={(y) => y.id}
          loading={years.isPending}
          onRowClick={canManage ? setEditing : undefined}
          empty={
            <EmptyState
              icon={CalendarRange}
              title="No academic years"
              description="Add 2026-27 to start."
            />
          }
        />
      </Card>
      {editing ? <YearModal year={editing} onClose={() => setEditing(null)} /> : null}
    </>
  );
}

function YearModal({ year, onClose }: { year: AcademicYear | 'new'; onClose: () => void }) {
  const isNew = year === 'new';
  const [form, setForm] = useState<AcademicYearBody>({
    name: isNew ? '' : year.name,
    startsOn: isNew ? '' : year.startsOn,
    endsOn: isNew ? '' : year.endsOn,
    isCurrent: isNew ? false : year.isCurrent,
  });
  const save = useSave({
    fn: (body: AcademicYearBody) =>
      isNew ? api.post('/academic-years', body) : api.put(`/academic-years/${year.id}`, body),
    success: 'Academic year saved',
    invalidate: [['academic-years'], lookupsKey],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={isNew ? 'Add academic year' : 'Edit academic year'}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="year-form" loading={save.isPending}>
            Save
          </Button>
        </>
      }
    >
      <form
        id="year-form"
        className="space-y-4"
        onSubmit={(e) => (e.preventDefault(), save.mutate(form))}
      >
        <Input
          label="Name"
          placeholder="2026-27"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          required
        />
        <FormGrid>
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
        </FormGrid>
        <Checkbox
          label="This is the current year"
          description="New batches and reports default to it."
          checked={!!form.isCurrent}
          onChange={(e) => setForm({ ...form, isCurrent: e.target.checked })}
        />
        <Alert>{save.error ? errorMessage(save.error) : null}</Alert>
      </form>
    </Modal>
  );
}
