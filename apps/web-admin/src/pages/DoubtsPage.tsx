import {
  DOUBT_STATUS_LABELS,
  type Doubt,
  type DoubtDetail,
  type DoubtMessage,
  type DoubtStats,
  type DoubtStatus,
  type FileRef,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  ImageIcon,
  MessageCircleQuestion,
  MessagesSquare,
  Send,
  Sparkles,
  Timer,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { FileChip, FileUpload, openFile } from '../components/files';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  DescriptionList,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
  Toolbar,
  cn,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDateTime, timeAgo } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';

export const doubtsKey = ['doubts'] as const;

const STATUS_TONE: Record<DoubtStatus, Tone> = {
  open: 'warning',
  answered: 'info',
  resolved: 'success',
};

function waitText(minutes: number | null) {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.round(minutes / 6) / 10;
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} days`;
}

// ---------------- Inbox ----------------

type Tab = 'open' | 'answered' | 'resolved' | 'all';

function DoubtRow({ d }: { d: Doubt }) {
  return (
    <li>
      <Link
        to={`/doubts/${d.id}`}
        className="flex gap-4 px-5 py-4 transition hover:bg-slate-50 sm:px-6"
      >
        <Avatar name={d.studentName} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium text-slate-900">{d.studentName}</p>
            <span className="text-xs text-slate-400">{d.batchName}</span>
            <span className="ml-auto text-xs text-slate-500" title={formatDateTime(d.createdAt)}>
              {d.status === 'open'
                ? `Waiting ${timeAgo(d.lastActivityAt)}`
                : timeAgo(d.lastActivityAt)}
            </span>
          </div>
          <p className="mt-1 line-clamp-2 text-sm text-slate-700">{d.text}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5">
              <span
                className="inline-block size-2 rounded-full"
                style={{ background: d.subjectColor ?? '#94a3b8' }}
              />
              {d.subjectName}
              {d.chapterName ? ` · ${d.chapterName}` : ''}
            </span>
            <Badge tone={STATUS_TONE[d.status]}>{DOUBT_STATUS_LABELS[d.status]}</Badge>
            {d.hasFiles ? (
              <span className="inline-flex items-center gap-1">
                <ImageIcon className="size-3.5" /> Photo
              </span>
            ) : null}
            {d.messages > 1 ? (
              <span className="inline-flex items-center gap-1">
                <MessagesSquare className="size-3.5" /> {d.messages}
              </span>
            ) : null}
            <span className="ml-auto">
              {d.assignedToName ? `For ${d.assignedToName}` : 'Not claimed yet'}
            </span>
          </div>
        </div>
      </Link>
    </li>
  );
}

function ResponseTimes() {
  const stats = useQuery({
    queryKey: [...doubtsKey, 'stats'],
    queryFn: () => api.get<DoubtStats>('/doubts/stats'),
  });
  if (stats.isPending) return <Skeleton className="h-40" />;
  if (stats.isError) return null;
  const s = stats.data;
  return (
    <Card title="How quickly teachers answer" description="Time to the first answer, last 30 days">
      {s.teachers.length ? (
        <ul className="space-y-3">
          {s.teachers.map((t) => (
            <li key={t.teacherId} className="flex items-center gap-3">
              <Avatar name={t.name} size="sm" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-800">{t.name}</p>
                <p className="text-xs text-slate-500">
                  {t.answered} answered · {t.open} waiting
                </p>
              </div>
              <Badge
                tone={
                  t.avgFirstAnswerMinutes === null
                    ? 'neutral'
                    : t.avgFirstAnswerMinutes <= 240
                      ? 'success'
                      : t.avgFirstAnswerMinutes <= 1440
                        ? 'warning'
                        : 'danger'
                }
              >
                {waitText(t.avgFirstAnswerMinutes)}
              </Badge>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-500">No answers in the last 30 days yet.</p>
      )}
    </Card>
  );
}

export function DoubtsPage() {
  const lookups = useLookups();
  const canManage = useCan('batches.manage');
  const canReports = useCan('reports.view');
  const [tab, setTab] = useState<Tab>('open');
  const [scope, setScope] = useState<'mine' | 'all'>(canManage ? 'all' : 'mine');
  const [subjectId, setSubjectId] = useState('');

  const list = useQuery({
    queryKey: [...doubtsKey, 'list', scope, subjectId],
    queryFn: () =>
      api.get<{ items: Doubt[] }>('/doubts', { scope, subjectId: subjectId || undefined }),
    refetchInterval: 60_000,
  });
  const all = list.data?.items ?? [];
  const rows = tab === 'all' ? all : all.filter((d) => d.status === tab);
  const open = all.filter((d) => d.status === 'open');
  const oldest = open.reduce<string | null>(
    (o, d) => (!o || d.lastActivityAt < o ? d.lastActivityAt : o),
    null,
  );
  const answered = all.filter((d) => d.firstAnsweredAt);
  const avg = answered.length
    ? Math.round(
        answered.reduce(
          (n, d) => n + (Date.parse(d.firstAnsweredAt!) - Date.parse(d.createdAt)) / 60_000,
          0,
        ) / answered.length,
      )
    : null;

  return (
    <>
      <PageHeader
        eyebrow="Academics"
        title="Doubts"
        description="Questions students ask from the app, with a photo of their working. Oldest first."
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Waiting for an answer"
          value={open.length}
          icon={MessageCircleQuestion}
          tone={open.length ? 'warning' : 'success'}
          hint={oldest ? `Oldest asked ${timeAgo(oldest)}` : 'All caught up'}
        />
        <StatCard
          label="Average first answer"
          value={waitText(avg)}
          icon={Timer}
          tone="info"
          hint="Across this list"
        />
        <StatCard
          label="Resolved"
          value={all.filter((d) => d.status === 'resolved').length}
          icon={CheckCircle2}
          tone="success"
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div>
          <Toolbar>
            <Tabs<Tab>
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'open', label: 'Waiting', count: open.length },
                { value: 'answered', label: 'Answered' },
                { value: 'resolved', label: 'Resolved' },
                { value: 'all', label: 'All' },
              ]}
            />
            <div className="ml-auto flex gap-2">
              <Select
                aria-label="Subject"
                value={subjectId}
                placeholder="All subjects"
                onChange={(e) => setSubjectId(e.target.value)}
                options={toOptions(lookups.data?.subjects)}
              />
              <Select
                aria-label="Whose doubts"
                value={scope}
                onChange={(e) => setScope(e.target.value as 'mine' | 'all')}
                options={[
                  { value: 'mine', label: 'Mine and unclaimed' },
                  { value: 'all', label: canManage ? 'Everyone’s' : 'All in my batches' },
                ]}
              />
            </div>
          </Toolbar>
          {list.isError ? <Alert tone="danger">{errorMessage(list.error)}</Alert> : null}
          <Card padded={false}>
            {list.isPending ? (
              <div className="space-y-3 p-6">
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </div>
            ) : rows.length ? (
              <ul className="divide-y divide-slate-100">
                {rows.map((d) => (
                  <DoubtRow key={d.id} d={d} />
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={MessageCircleQuestion}
                title={tab === 'open' ? 'No doubts waiting' : 'Nothing here'}
                description="Students ask from the app; each doubt goes to whoever teaches that subject in their batch."
              />
            )}
          </Card>
        </div>
        {canManage && canReports ? <ResponseTimes /> : null}
      </div>
    </>
  );
}

// ---------------- One doubt ----------------

/** Pictures and voice notes load with the session, so they show inline. */
function useFileUrl(file: FileRef) {
  return useQuery({
    queryKey: ['file-blob', file.id],
    queryFn: async () => URL.createObjectURL(await (await api.raw(`/files/${file.id}`)).blob()),
    staleTime: Infinity,
  });
}

function InlineImage({ file }: { file: FileRef }) {
  const url = useFileUrl(file);
  if (!url.data) return <Skeleton className="h-40 w-56 rounded-xl" />;
  return (
    <button type="button" onClick={() => void openFile(file)} className="block">
      <img
        src={url.data}
        alt={file.name}
        className="max-h-72 max-w-full rounded-xl border border-slate-200 object-contain"
      />
    </button>
  );
}

function VoiceNote({ file }: { file: FileRef }) {
  const url = useFileUrl(file);
  if (!url.data) return <Skeleton className="h-10 w-64 rounded-full" />;
  return <audio controls src={url.data} className="h-10 w-72 max-w-full" />;
}

function Attachment({ file }: { file: FileRef }) {
  if (file.mime.startsWith('image/') && file.mime !== 'image/heic')
    return <InlineImage file={file} />;
  if (file.mime.startsWith('audio/')) return <VoiceNote file={file} />;
  return <FileChip file={file} />;
}

function Bubble({ m }: { m: DoubtMessage }) {
  return (
    <li className={cn('flex gap-3', m.fromStaff && 'flex-row-reverse')}>
      <Avatar name={m.authorName} size="sm" />
      <div className={cn('max-w-[85%] space-y-2', m.fromStaff && 'items-end text-right')}>
        <div
          className={cn(
            'inline-block rounded-2xl px-4 py-2.5 text-left text-sm whitespace-pre-line',
            m.fromStaff
              ? 'rounded-tr-sm bg-brand-600 text-white'
              : 'rounded-tl-sm bg-slate-100 text-slate-800',
            !m.body && 'hidden',
          )}
        >
          {m.body}
        </div>
        {m.files.length ? (
          <div className={cn('flex flex-wrap gap-2', m.fromStaff && 'justify-end')}>
            {m.files.map((f) => (
              <Attachment key={f.id} file={f} />
            ))}
          </div>
        ) : null}
        <p className="text-xs text-slate-400">
          {m.authorName} · {formatDateTime(m.createdAt)}
        </p>
      </div>
    </li>
  );
}

export function DoubtPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const lookups = useLookups();
  const canManage = useCan('batches.manage');
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);

  const res = useQuery({
    queryKey: [...doubtsKey, 'detail', id],
    queryFn: () => api.get<DoubtDetail>(`/doubts/${id}`),
  });
  const d = res.data;

  const reply = useSave({
    fn: () =>
      api.post<DoubtDetail>(`/doubts/${id}/reply`, {
        body: body || null,
        fileIds: files.map((f) => f.id),
      }),
    success: 'Answer sent',
    invalidate: [doubtsKey],
    onDone: () => {
      setBody('');
      setFiles([]);
    },
  });
  const resolve = useSave({
    fn: () => api.post<DoubtDetail>(`/doubts/${id}/resolve`, {}),
    success: 'Marked resolved',
    invalidate: [doubtsKey],
  });
  const assign = useSave({
    fn: (teacherId: number | null) => api.post<DoubtDetail>(`/doubts/${id}/assign`, { teacherId }),
    success: 'Doubt handed over',
    invalidate: [doubtsKey],
  });

  if (res.isError) return <Alert tone="danger">{errorMessage(res.error)}</Alert>;
  if (!d) return <Skeleton className="h-96" />;

  const send = (e: FormEvent) => {
    e.preventDefault();
    reply.mutate(undefined);
  };

  return (
    <>
      <PageHeader
        eyebrow={
          <button
            type="button"
            onClick={() => void navigate('/doubts')}
            className="inline-flex items-center gap-1 hover:text-slate-700"
          >
            <ArrowLeft className="size-3.5" /> Doubts
          </button>
        }
        title={`${d.subjectName} doubt from ${d.studentName}`}
        description={d.chapterName ?? 'No chapter given'}
        actions={
          d.status !== 'resolved' ? (
            <Button
              variant="secondary"
              icon={CheckCircle2}
              loading={resolve.isPending}
              onClick={() => resolve.mutate(undefined)}
            >
              Mark resolved
            </Button>
          ) : null
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <Card>
          <ul className="space-y-5">
            {d.thread.map((m) => (
              <Bubble key={m.id} m={m} />
            ))}
          </ul>
          <form onSubmit={send} className="mt-6 space-y-3 border-t border-slate-100 pt-5">
            {reply.error ? <Alert tone="danger">{errorMessage(reply.error)}</Alert> : null}
            <Textarea
              label="Your answer"
              rows={4}
              placeholder="Explain the step they missed. You can attach a photo of your working or a voice note."
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <FileUpload value={files} onChange={setFiles} max={5} label="Photos or voice note" />
            <div className="flex justify-end">
              <Button
                type="submit"
                icon={Send}
                loading={reply.isPending}
                disabled={!body.trim() && !files.length}
              >
                Send answer
              </Button>
            </div>
          </form>
        </Card>
        <div className="space-y-6">
          <Card title="Details">
            <DescriptionList
              items={[
                {
                  label: 'Status',
                  value: (
                    <Badge tone={STATUS_TONE[d.status]}>{DOUBT_STATUS_LABELS[d.status]}</Badge>
                  ),
                },
                {
                  label: 'Student',
                  value: (
                    <Link
                      to={`/students/${d.studentId}`}
                      className="text-brand-700 hover:underline"
                    >
                      {d.studentName}
                    </Link>
                  ),
                },
                { label: 'Batch', value: d.batchName ?? '—' },
                { label: 'Asked', value: formatDateTime(d.createdAt) },
                {
                  label: 'First answer',
                  value: d.firstAnsweredAt ? (
                    formatDateTime(d.firstAnsweredAt)
                  ) : (
                    <span className="inline-flex items-center gap-1 text-amber-700">
                      <Clock className="size-3.5" /> Waiting {timeAgo(d.createdAt)}
                    </span>
                  ),
                },
                {
                  label: 'Teacher',
                  value: canManage ? (
                    <Select
                      aria-label="Teacher"
                      value={d.assignedToId ? String(d.assignedToId) : ''}
                      placeholder="Any teacher of the batch"
                      onChange={(e) =>
                        assign.mutate(e.target.value ? Number(e.target.value) : null)
                      }
                      options={toOptions(lookups.data?.teachers)}
                    />
                  ) : (
                    (d.assignedToName ?? 'Not claimed yet')
                  ),
                },
              ]}
            />
          </Card>
          {d.similar?.length ? (
            <Card
              title={
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="size-4 text-brand-600" /> Answered before
                </span>
              }
              description="Similar doubts in this subject. Reuse an answer if it fits."
            >
              <ul className="space-y-4">
                {d.similar.map((s) => (
                  <li key={s.id} className="space-y-1">
                    <Link
                      to={`/doubts/${s.id}`}
                      className="line-clamp-2 text-sm font-medium text-slate-800 hover:text-brand-700"
                    >
                      {s.text}
                    </Link>
                    {s.answer ? (
                      <p className="line-clamp-3 text-sm text-slate-600">{s.answer}</p>
                    ) : null}
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      {s.answeredByName ? <span>{s.answeredByName}</span> : null}
                      {s.answerHasFiles ? <span>· with attachments</span> : null}
                      {s.answer ? (
                        <button
                          type="button"
                          className="ml-auto font-medium text-brand-700 hover:underline"
                          onClick={() => setBody(s.answer!)}
                        >
                          Use this answer
                        </button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>
    </>
  );
}
