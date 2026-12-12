import {
  NOTICE_AUDIENCE_LABELS,
  NOTICE_AUDIENCES,
  type FileRef,
  type Notice,
  type NoticeAudience,
  type NoticeBody,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  BellRing,
  Eye,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Pin,
  PinOff,
  Plus,
  Send,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { FileList, FileUpload } from '../components/files';
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  Drawer,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  ProgressBar,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
  Toggle,
  cn,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime } from '../lib/format';
import { useLookups, useSave } from '../lib/hooks';
import { MessageLog } from './MessagesPage';

const noticesKey = ['notices'] as const;
type Channel = 'push' | 'whatsapp' | 'sms';
const CHANNELS: Array<{ value: Channel; label: string; icon: typeof Smartphone; hint: string }> = [
  { value: 'push', label: 'App', icon: Smartphone, hint: 'Free' },
  { value: 'whatsapp', label: 'WhatsApp', icon: MessageCircle, hint: 'Approved template' },
  { value: 'sms', label: 'SMS', icon: MessageSquare, hint: 'Paid per message' },
];

function Chips<T extends string | number>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T[];
  onChange: (v: T[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = value.includes(o.value);
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== o.value) : [...value, o.value])}
            className={cn(
              'rounded-full border px-3 py-1.5 text-sm transition',
              on
                ? 'border-brand-500 bg-brand-600 text-white'
                : 'border-slate-200 text-slate-600 hover:border-slate-300',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Compose({ open, onClose }: { open: boolean; onClose: () => void }) {
  const lookups = useLookups();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<NoticeAudience>('families');
  const [batchIds, setBatchIds] = useState<number[]>([]);
  const [courseIds, setCourseIds] = useState<number[]>([]);
  const [toStudents, setToStudents] = useState(true);
  const [toParents, setToParents] = useState(true);
  const [channels, setChannels] = useState<Channel[]>(['push', 'whatsapp']);
  const [pinned, setPinned] = useState(false);
  const [expiresOn, setExpiresOn] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);
  const [confirm, setConfirm] = useState(false);

  const payload = (): NoticeBody => ({
    title,
    body,
    audience,
    batchIds,
    courseIds,
    toStudents,
    toParents,
    channels,
    pinned,
    expiresOn: expiresOn || null,
    fileIds: files.map((f) => f.id),
  });
  const ready =
    title.trim() &&
    body.trim() &&
    channels.length &&
    (audience !== 'batches' || batchIds.length) &&
    (audience !== 'courses' || courseIds.length);

  const preview = useSave({
    fn: () => api.post<{ recipients: number }>('/notices/preview', payload()),
    onDone: () => setConfirm(true),
  });
  const send = useSave({
    fn: () => api.post<Notice>('/notices', payload()),
    success: (n) => `Notice sent to ${n.recipients} people`,
    invalidate: [noticesKey, ['notifications']],
    onDone: () => {
      setConfirm(false);
      onClose();
    },
  });
  const family = audience !== 'staff' && audience !== 'everyone';
  const smsOn = channels.includes('sms');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    preview.mutate(undefined);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width="lg"
      title="New notice"
      description="It appears in the apps and goes out on the ways you pick."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="notice-form"
            icon={Send}
            loading={preview.isPending}
            disabled={!ready}
          >
            Review and send
          </Button>
        </>
      }
    >
      <form id="notice-form" onSubmit={submit} className="space-y-5">
        {preview.error ? <Alert tone="danger">{errorMessage(preview.error)}</Alert> : null}
        <Input
          label="Title"
          required
          maxLength={120}
          placeholder="Holiday on Monday"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Textarea
          label="Message"
          required
          rows={5}
          maxLength={2000}
          hint={`${body.length}/2000`}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Who should get it</p>
          <Chips<NoticeAudience>
            options={NOTICE_AUDIENCES.map((a) => ({ value: a, label: NOTICE_AUDIENCE_LABELS[a] }))}
            value={[audience]}
            onChange={(v) => setAudience(v.find((x) => x !== audience) ?? audience)}
          />
        </div>
        {audience === 'batches' ? (
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Batches</p>
            <Chips
              options={(lookups.data?.batches ?? []).map((b) => ({ value: b.id, label: b.name }))}
              value={batchIds}
              onChange={setBatchIds}
            />
          </div>
        ) : null}
        {audience === 'courses' ? (
          <div>
            <p className="mb-2 text-sm font-medium text-slate-700">Courses</p>
            <Chips
              options={(lookups.data?.courses ?? []).map((c) => ({ value: c.id, label: c.name }))}
              value={courseIds}
              onChange={setCourseIds}
            />
          </div>
        ) : null}
        {family ? (
          <div className="grid gap-3 rounded-xl border border-slate-200 p-4 sm:grid-cols-2">
            <Toggle checked={toStudents} onChange={setToStudents} label="Students" />
            <Toggle checked={toParents} onChange={setToParents} label="Parents" />
          </div>
        ) : null}
        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">Send by</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {CHANNELS.map((c) => {
              const on = channels.includes(c.value);
              return (
                <button
                  key={c.value}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setChannels(on ? channels.filter((x) => x !== c.value) : [...channels, c.value])
                  }
                  className={cn(
                    'flex items-center gap-3 rounded-xl border p-3 text-left transition',
                    on
                      ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                      : 'border-slate-200 hover:border-slate-300',
                  )}
                >
                  <c.icon className={cn('size-5', on ? 'text-brand-600' : 'text-slate-400')} />
                  <span>
                    <span className="block text-sm font-medium text-slate-800">{c.label}</span>
                    <span className="block text-xs text-slate-500">{c.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {smsOn ? (
            <p className="mt-2 text-xs text-amber-700">
              SMS is charged by your provider for each message and each 160 characters.
            </p>
          ) : null}
        </div>
        <FileUpload value={files} onChange={setFiles} label="Attachments (shown in the apps)" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Toggle
            checked={pinned}
            onChange={setPinned}
            label="Pin to the top"
            description="Stays above newer notices"
          />
          <Input
            label="Remove from the apps after"
            type="date"
            value={expiresOn}
            onChange={(e) => setExpiresOn(e.target.value)}
          />
        </div>
      </form>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={() => send.mutate(undefined)}
        loading={send.isPending}
        title={`Send to ${preview.data?.recipients ?? 0} people?`}
        description={
          send.error ? (
            errorMessage(send.error)
          ) : (
            <>
              “{title}” goes out by{' '}
              {channels.map((c) => CHANNELS.find((x) => x.value === c)!.label).join(', ')}. Messages
              can't be recalled once sent, though you can take the notice off the apps.
            </>
          )
        }
        confirmLabel="Send now"
      />
    </Drawer>
  );
}

function NoticeCard({ n }: { n: Notice }) {
  const [deleting, setDeleting] = useState(false);
  const pin = useSave({
    fn: () => api.post<Notice>(`/notices/${n.id}/pin`, { pinned: !n.pinned }),
    success: n.pinned ? 'Unpinned' : 'Pinned to the top',
    invalidate: [noticesKey],
  });
  const remove = useSave({
    fn: () => api.del(`/notices/${n.id}`),
    success: 'Notice taken off the apps',
    invalidate: [noticesKey],
    onDone: () => setDeleting(false),
  });
  const sent = n.delivery.sent;
  const total = n.delivery.queued + n.delivery.sent + n.delivery.failed + n.delivery.skipped;
  const readPct = n.recipients ? Math.round((n.reads / n.recipients) * 100) : 0;

  return (
    <Card>
      <div className="flex items-start gap-4">
        <span
          className={cn(
            'rounded-xl p-2.5',
            n.pinned ? 'bg-amber-50 text-amber-600' : 'bg-brand-50 text-brand-600',
          )}
        >
          {n.pinned ? <Pin className="size-5" /> : <Megaphone className="size-5" />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-slate-900">{n.title}</h3>
            {n.expiresOn ? (
              <Badge tone="neutral">Until {formatDate(n.expiresOn, true)}</Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {formatDateTime(n.createdAt)}
            {n.createdByName ? ` · ${n.createdByName}` : ''} · {n.audienceLabel}
          </p>
          <p className="mt-3 line-clamp-4 text-sm whitespace-pre-line text-slate-700">{n.body}</p>
          {n.files.length ? (
            <div className="mt-3">
              <FileList files={n.files} />
            </div>
          ) : null}
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <div>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <Users className="size-3.5" /> Sent to
              </p>
              <p className="tabular text-sm font-semibold text-slate-900">{n.recipients} people</p>
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <Eye className="size-3.5" /> Read in the app
              </p>
              <p className="tabular text-sm font-semibold text-slate-900">
                {n.reads} ({readPct}%)
              </p>
              <ProgressBar value={readPct} className="mt-1 h-1.5" />
            </div>
            <div>
              <p className="flex items-center gap-1.5 text-xs text-slate-500">
                <BellRing className="size-3.5" /> Messages delivered
              </p>
              <p className="tabular text-sm font-semibold text-slate-900">
                {sent} of {total}
                {n.delivery.failed ? (
                  <span className="ml-1 text-xs font-normal text-red-600">
                    {n.delivery.failed} failed
                  </span>
                ) : null}
              </p>
              <ProgressBar
                value={total ? (sent / total) * 100 : 0}
                tone={n.delivery.failed ? 'warning' : 'success'}
                className="mt-1 h-1.5"
              />
            </div>
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <IconButton
            icon={n.pinned ? PinOff : Pin}
            label={n.pinned ? 'Unpin' : 'Pin to the top'}
            onClick={() => pin.mutate(undefined)}
            disabled={pin.isPending}
          />
          <IconButton icon={Trash2} label="Take off the apps" onClick={() => setDeleting(true)} />
        </div>
      </div>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        danger
        title="Take this notice off the apps?"
        description="Students and parents won't see it any more. WhatsApp and SMS messages already sent stay on their phones."
        confirmLabel="Take it off"
      />
    </Card>
  );
}

export function NoticesPage() {
  const [tab, setTab] = useState<'notices' | 'log'>('notices');
  const [composing, setComposing] = useState(false);
  const list = useQuery({
    queryKey: [...noticesKey, 'list'],
    queryFn: () => api.get<{ items: Notice[] }>('/notices'),
    refetchInterval: 30_000,
  });
  const items = list.data?.items ?? [];
  const recipients = items.reduce((n, x) => n + x.recipients, 0);
  const reads = items.reduce((n, x) => n + x.reads, 0);
  const failed = items.reduce((n, x) => n + x.delivery.failed, 0);

  return (
    <>
      <PageHeader
        eyebrow="Communication"
        title="Notices"
        description="Announcements to students, parents and staff in the apps, on WhatsApp and by SMS."
        actions={
          <Button icon={Plus} onClick={() => setComposing(true)}>
            New notice
          </Button>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Notices sent" value={items.length} icon={Megaphone} tone="brand" />
        <StatCard
          label="Read in the app"
          value={recipients ? `${Math.round((reads / recipients) * 100)}%` : '—'}
          icon={Eye}
          tone="info"
          hint={`${reads} of ${recipients} people`}
        />
        <StatCard
          label="Failed messages"
          value={failed}
          icon={BellRing}
          tone={failed ? 'danger' : 'success'}
          hint={failed ? 'See the message log for reasons' : 'Everything went through'}
        />
      </div>
      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'notices', label: 'Notices', count: items.length },
            { value: 'log', label: 'Message log' },
          ]}
        />
      </div>
      {tab === 'log' ? (
        <MessageLog />
      ) : (
        <>
          {list.isError ? <Alert tone="danger">{errorMessage(list.error)}</Alert> : null}
          {list.isPending ? (
            <Skeleton className="h-48" />
          ) : items.length ? (
            <div className="space-y-4">
              {items.map((n) => (
                <NoticeCard key={n.id} n={n} />
              ))}
            </div>
          ) : (
            <Card>
              <EmptyState
                icon={Megaphone}
                title="No notices yet"
                description="Send a holiday, a fee reminder or a change of timing to a batch, a course or everyone."
                action={
                  <Button icon={Plus} onClick={() => setComposing(true)}>
                    New notice
                  </Button>
                }
              />
            </Card>
          )}
        </>
      )}
      {composing ? <Compose open onClose={() => setComposing(false)} /> : null}
    </>
  );
}
