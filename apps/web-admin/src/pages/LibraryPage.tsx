import {
  MATERIAL_KIND_LABELS,
  MATERIAL_KINDS,
  VIDEO_PROVIDER_LABELS,
  VIDEO_PROVIDERS,
  WATCHED_PERCENT,
  type Chapter,
  type FileRef,
  type Material,
  type MaterialBody,
  type MaterialKind,
  type MaterialViews,
  type VideoPlayback,
  type VideoProvider,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  ExternalLink,
  Eye,
  FileText,
  FolderOpen,
  Link2,
  NotebookPen,
  Pencil,
  PlayCircle,
  Plus,
  Sheet,
  Trash2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { AttachmentCount, FileList, FileUpload } from '../components/files';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Drawer,
  EmptyState,
  FormGrid,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  SearchInput,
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
import { formatDate, formatDateTime } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';

export const libraryKey = ['materials'] as const;

const KIND_ICON: Record<MaterialKind, LucideIcon> = {
  notes: NotebookPen,
  dpp: Sheet,
  pdf: FileText,
  video: PlayCircle,
  link: Link2,
};
const KIND_TONE: Record<MaterialKind, Tone> = {
  notes: 'brand',
  dpp: 'warning',
  pdf: 'info',
  video: 'danger',
  link: 'neutral',
};
const KIND_HINT: Record<MaterialKind, string> = {
  notes: 'Class notes as PDF or pictures',
  dpp: 'A daily practice sheet',
  pdf: 'A book chapter or reference',
  video: 'YouTube (unlisted) or VdoCipher',
  link: 'Any web page',
};

function KindIcon({ kind, className }: { kind: MaterialKind; className?: string }) {
  const Icon = KIND_ICON[kind];
  return <Icon className={cn('size-4', className)} />;
}

function minutes(seconds: number | null) {
  if (!seconds) return null;
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
}

/** Chapters of a subject, for the chapter picker. */
function useChapters(subjectId: string) {
  return useQuery({
    queryKey: ['chapters', subjectId],
    queryFn: () => api.get<{ items: Chapter[] }>(`/subjects/${subjectId}/chapters`),
    enabled: !!subjectId,
    staleTime: 60_000,
  });
}

// ---------------- Share and edit ----------------

function MaterialModal({ onClose, material }: { onClose: () => void; material?: Material }) {
  const lookups = useLookups();
  const [kind, setKind] = useState<MaterialKind>(material?.kind ?? 'notes');
  const [batchIds, setBatchIds] = useState<number[]>(material?.batches.map((b) => b.id) ?? []);
  const [subjectId, setSubjectId] = useState(material ? String(material.subjectId) : '');
  const [chapterId, setChapterId] = useState(material?.chapterId ? String(material.chapterId) : '');
  const [title, setTitle] = useState(material?.title ?? '');
  const [description, setDescription] = useState(material?.description ?? '');
  const [files, setFiles] = useState<FileRef[]>(material?.files ?? []);
  const [url, setUrl] = useState(material?.url ?? '');
  const [provider, setProvider] = useState<VideoProvider>(material?.video?.provider ?? 'youtube');
  const [videoRef, setVideoRef] = useState(material?.video?.ref ?? '');
  const [duration, setDuration] = useState(
    material?.video?.durationMinutes ? String(material.video.durationMinutes) : '',
  );
  const [published, setPublished] = useState(material?.published ?? true);
  const [notify, setNotify] = useState(!material?.published);
  const chapters = useChapters(subjectId);

  const save = useSave({
    fn: (body: MaterialBody) =>
      material
        ? api.put<Material>(`/materials/${material.id}`, body)
        : api.post<Material>('/materials', body),
    success: material
      ? 'Material updated'
      : published
        ? 'Shared with the batches'
        : 'Saved as a draft',
    invalidate: [libraryKey],
    onDone: onClose,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      kind,
      batchIds,
      subjectId: Number(subjectId),
      chapterId: chapterId ? Number(chapterId) : null,
      title,
      description: description || null,
      fileIds: files.map((f) => f.id),
      url: kind === 'link' ? url : null,
      video:
        kind === 'video'
          ? { provider, ref: videoRef, durationMinutes: duration ? Number(duration) : null }
          : null,
      published,
      notify,
    });
  };

  const ready =
    batchIds.length > 0 &&
    !!subjectId &&
    !!title.trim() &&
    (kind === 'video' ? !!videoRef.trim() : kind === 'link' ? !!url.trim() : files.length > 0);

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={material ? 'Change material' : 'Share study material'}
      description="Students and parents find it in the app's library, by subject and chapter."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="material-form" loading={save.isPending} disabled={!ready}>
            {material ? 'Save changes' : published ? 'Share' : 'Save draft'}
          </Button>
        </>
      }
    >
      <form id="material-form" onSubmit={submit} className="space-y-5">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {MATERIAL_KINDS.map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={kind === k}
              onClick={() => setKind(k)}
              className={cn(
                'flex flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition',
                kind === k
                  ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                  : 'border-slate-200 hover:border-slate-300',
              )}
            >
              <KindIcon kind={k} className={kind === k ? 'text-brand-700' : 'text-slate-500'} />
              <span className="text-sm font-medium text-slate-800">{MATERIAL_KIND_LABELS[k]}</span>
              <span className="text-[11px] leading-tight text-slate-500">{KIND_HINT[k]}</span>
            </button>
          ))}
        </div>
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
            onChange={(e) => {
              setSubjectId(e.target.value);
              setChapterId('');
            }}
            options={toOptions(lookups.data?.subjects)}
          />
          <Select
            label="Chapter"
            value={chapterId}
            placeholder={subjectId ? 'Whole subject' : 'Pick a subject first'}
            disabled={!subjectId}
            onChange={(e) => setChapterId(e.target.value)}
            options={toOptions(chapters.data?.items)}
          />
        </FormGrid>
        <Input
          label="Title"
          required
          maxLength={160}
          placeholder={kind === 'video' ? 'Friction, lecture 3' : 'Laws of motion: class notes'}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Textarea
          label="Description"
          rows={2}
          placeholder="What it covers, and what to do with it"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        {kind === 'video' ? (
          <div className="space-y-4 rounded-xl border border-slate-200 p-4">
            <FormGrid>
              <Select
                label="Hosted on"
                value={provider}
                onChange={(e) => setProvider(e.target.value as VideoProvider)}
                options={VIDEO_PROVIDERS.map((p) => ({
                  value: p,
                  label: VIDEO_PROVIDER_LABELS[p],
                }))}
              />
              <Input
                label="Length in minutes"
                type="number"
                min={1}
                max={600}
                placeholder="Read from the video if empty"
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            </FormGrid>
            <Input
              label={provider === 'youtube' ? 'YouTube link' : 'VdoCipher video id'}
              required
              placeholder={
                provider === 'youtube'
                  ? 'https://youtu.be/…'
                  : 'The 32-character id from the VdoCipher dashboard'
              }
              value={videoRef}
              onChange={(e) => setVideoRef(e.target.value)}
            />
            <p className="text-xs text-slate-500">
              {provider === 'youtube'
                ? 'Upload the video as Unlisted. The app plays it with the student’s name moving over it, and saves how much they watched.'
                : 'VdoCipher protects the video with DRM and burns the student’s name and phone into the picture.'}
            </p>
            <FileUpload value={files} onChange={setFiles} max={3} label="Notes for this lecture" />
          </div>
        ) : kind === 'link' ? (
          <Input
            label="Link"
            type="url"
            required
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        ) : (
          <FileUpload value={files} onChange={setFiles} label="Files" />
        )}
        <div className="grid gap-4 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
          <Toggle
            checked={published}
            onChange={setPublished}
            label="Visible to students"
            description={published ? 'In the app now' : 'Saved as a draft'}
          />
          <Toggle
            checked={notify && published}
            onChange={setNotify}
            label="Tell students and parents"
            description="App notification"
          />
        </div>
      </form>
    </Modal>
  );
}

// ---------------- Details ----------------

function Views({ material }: { material: Material }) {
  const views = useQuery({
    queryKey: [...libraryKey, 'views', material.id],
    queryFn: () => api.get<MaterialViews>(`/materials/${material.id}/views`),
  });
  if (views.isPending) return <Skeleton className="h-24" />;
  if (views.isError) return <Alert tone="danger">{errorMessage(views.error)}</Alert>;
  const v = views.data;
  const total = v.students.length;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3 text-center">
        {[
          ['Watched', v.watched],
          ['Started', v.started],
          ['Not opened', total - v.started],
        ].map(([label, n]) => (
          <div key={label} className="rounded-xl bg-slate-50 p-3">
            <p className="tabular text-xl font-semibold text-slate-900">{n}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </div>
      <ul className="divide-y divide-slate-100">
        {v.students.map((s) => (
          <li key={s.studentId} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">{s.studentName}</p>
              <p className="text-xs text-slate-500">
                {s.batchName}
                {s.lastWatchedAt ? ` · last ${formatDateTime(s.lastWatchedAt)}` : ''}
              </p>
            </div>
            <div className="w-28">
              <ProgressBar
                value={s.percent}
                tone={s.percent >= WATCHED_PERCENT ? 'success' : 'brand'}
              />
              <p className="tabular mt-0.5 text-right text-xs text-slate-500">{s.percent}%</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Preview({ material }: { material: Material }) {
  const play = useQuery({
    queryKey: [...libraryKey, 'play', material.id],
    queryFn: () => api.get<VideoPlayback>(`/materials/${material.id}/play`),
    staleTime: 30 * 60_000,
  });
  if (play.isPending) return <Skeleton className="aspect-video w-full rounded-xl" />;
  if (play.isError) return <Alert tone="danger">{errorMessage(play.error)}</Alert>;
  return (
    <iframe
      title={material.title}
      src={play.data.playerUrl}
      className="aspect-video w-full rounded-xl bg-black"
      allow="encrypted-media; autoplay; fullscreen"
    />
  );
}

function MaterialDrawer({
  material,
  onClose,
  onEdit,
}: {
  material: Material;
  onClose: () => void;
  onEdit: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const remove = useSave({
    fn: () => api.del(`/materials/${material.id}`),
    success: 'Removed from the library',
    invalidate: [libraryKey],
    onDone: onClose,
  });
  return (
    <Drawer
      open
      onClose={onClose}
      width="lg"
      title={material.title}
      description={`${material.subjectName}${material.chapterName ? ` · ${material.chapterName}` : ''}`}
      footer={
        <>
          <Button variant="ghost" icon={Trash2} onClick={() => setDeleting(true)}>
            Remove
          </Button>
          <Button variant="secondary" icon={Pencil} onClick={onEdit} className="ml-auto">
            Change
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={KIND_TONE[material.kind]}>{MATERIAL_KIND_LABELS[material.kind]}</Badge>
          {material.published ? null : <Badge tone="warning">Draft</Badge>}
          {material.batches.map((b) => (
            <Badge key={b.id}>{b.name}</Badge>
          ))}
        </div>
        {material.description ? (
          <p className="text-sm whitespace-pre-line text-slate-600">{material.description}</p>
        ) : null}
        {material.kind === 'video' ? <Preview material={material} /> : null}
        {material.url ? (
          <a
            href={material.url}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-2 text-sm font-medium text-brand-700 hover:underline"
          >
            <ExternalLink className="size-4" />
            {material.url}
          </a>
        ) : null}
        <FileList files={material.files} />
        {material.kind === 'video' ? (
          <section>
            <h3 className="mb-3 text-sm font-semibold text-slate-900">Who watched it</h3>
            <Views material={material} />
          </section>
        ) : null}
        <p className="text-xs text-slate-400">
          Shared by {material.createdByName ?? 'a former staff member'} on{' '}
          {formatDate(material.createdAt.slice(0, 10))}
        </p>
      </div>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        title="Remove this material?"
        description="Students lose it from their library, along with any watch progress."
        confirmLabel="Remove"
        danger
      />
    </Drawer>
  );
}

// ---------------- List ----------------

type KindTab = 'all' | MaterialKind;

export function LibraryPage() {
  const lookups = useLookups();
  const [tab, setTab] = useState<KindTab>('all');
  const [batchId, setBatchId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Material | null>(null);
  const [editing, setEditing] = useState<Material | null>(null);

  const list = useQuery({
    queryKey: [...libraryKey, 'list', batchId, subjectId, q],
    queryFn: () =>
      api.get<{ items: Material[] }>('/materials', {
        batchId: batchId || undefined,
        subjectId: subjectId || undefined,
        q: q || undefined,
      }),
  });
  const all = list.data?.items ?? [];
  const rows = tab === 'all' ? all : all.filter((m) => m.kind === tab);
  const count = (k: MaterialKind) => all.filter((m) => m.kind === k).length;
  const lectures = all.filter((m) => m.kind === 'video');
  const viewers = lectures.reduce((n, m) => n + (m.viewers ?? 0), 0);

  const columns: Column<Material>[] = [
    {
      key: 'title',
      header: 'Material',
      sort: (m) => m.title,
      cell: (m) => (
        <div className="flex items-start gap-3">
          <span
            className={cn(
              'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg',
              m.kind === 'video' ? 'bg-rose-50 text-rose-600' : 'bg-brand-50 text-brand-700',
            )}
          >
            <KindIcon kind={m.kind} />
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">
              {m.title}
              {m.published ? null : (
                <Badge tone="warning" className="ml-2">
                  Draft
                </Badge>
              )}
            </p>
            <p className="flex items-center gap-2 text-xs text-slate-500">
              <span
                className="inline-block size-2 rounded-full"
                style={{ background: m.subjectColor ?? '#94a3b8' }}
              />
              {m.subjectName}
              {m.chapterName ? ` · ${m.chapterName}` : ''}
              <AttachmentCount count={m.files.length} />
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'kind',
      header: 'Type',
      sort: (m) => m.kind,
      cell: (m) => (
        <div>
          <Badge tone={KIND_TONE[m.kind]}>{MATERIAL_KIND_LABELS[m.kind]}</Badge>
          {m.video?.durationMinutes ? (
            <p className="mt-1 text-xs text-slate-500">{minutes(m.video.durationMinutes * 60)}</p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'batches',
      header: 'Batches',
      cell: (m) => (
        <span className="text-slate-600">{m.batches.map((b) => b.name).join(', ')}</span>
      ),
    },
    {
      key: 'viewers',
      header: 'Viewers',
      align: 'right',
      sort: (m) => m.viewers ?? -1,
      cell: (m) =>
        m.kind === 'video' ? (
          <span className="tabular inline-flex items-center gap-1 text-slate-700">
            <Eye className="size-3.5 text-slate-400" />
            {m.viewers ?? 0}
          </span>
        ) : (
          <span className="text-slate-300">—</span>
        ),
    },
    {
      key: 'date',
      header: 'Shared',
      sort: (m) => m.createdAt,
      cell: (m) => (
        <div className="text-slate-600">
          <p>{formatDate(m.createdAt.slice(0, 10), true)}</p>
          <p className="text-xs text-slate-400">{m.createdByName ?? ''}</p>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Study material"
        description="Notes, practice sheets, reference PDFs and recorded lectures, by subject and chapter."
        actions={
          <Button icon={Plus} onClick={() => setCreating(true)}>
            Share material
          </Button>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="In the library" value={all.length} icon={FolderOpen} tone="info" />
        <StatCard
          label="Recorded lectures"
          value={lectures.length}
          icon={PlayCircle}
          tone="violet"
          hint={
            lectures.length
              ? `${minutes(lectures.reduce((n, m) => n + (m.video?.durationMinutes ?? 0) * 60, 0)) ?? '—'} in all`
              : 'Add one from YouTube'
          }
        />
        <StatCard
          label="Students watching"
          value={viewers}
          icon={Users}
          tone="success"
          hint="Lecture views across this list"
        />
      </div>
      <Toolbar>
        <Tabs<KindTab>
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'all', label: 'All', count: all.length },
            ...MATERIAL_KINDS.map((k) => ({
              value: k,
              label: MATERIAL_KIND_LABELS[k],
              count: count(k),
            })),
          ]}
        />
        <div className="ml-auto flex flex-wrap gap-2">
          <SearchInput value={q} onChange={setQ} placeholder="Search titles" />
          <Select
            aria-label="Subject"
            value={subjectId}
            placeholder="All subjects"
            onChange={(e) => setSubjectId(e.target.value)}
            options={toOptions(lookups.data?.subjects)}
          />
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
          rowKey={(m) => m.id}
          loading={list.isPending}
          onRowClick={setOpen}
          initialSort={{ key: 'date', dir: 'desc' }}
          empty={
            <EmptyState
              icon={FolderOpen}
              title="Nothing here yet"
              description="Material you share shows up in the students' and parents' apps, by chapter."
              action={
                <Button icon={Plus} onClick={() => setCreating(true)}>
                  Share material
                </Button>
              }
            />
          }
        />
      </Card>
      {creating ? <MaterialModal onClose={() => setCreating(false)} /> : null}
      {editing ? <MaterialModal material={editing} onClose={() => setEditing(null)} /> : null}
      {open ? (
        <MaterialDrawer
          material={open}
          onClose={() => setOpen(null)}
          onEdit={() => {
            setEditing(open);
            setOpen(null);
          }}
        />
      ) : null}
    </>
  );
}
