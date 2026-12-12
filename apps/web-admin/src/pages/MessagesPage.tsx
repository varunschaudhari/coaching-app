import type { NotificationLogEntry, NotificationStatus } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { MessageCircle, MessageSquare, Send, Smartphone } from 'lucide-react';
import { useState } from 'react';
import {
  Alert,
  Badge,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  Tabs,
  Toolbar,
  type Column,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';

const STATUS_TONE: Record<NotificationStatus, Tone> = {
  queued: 'info',
  sent: 'success',
  failed: 'danger',
  skipped: 'neutral',
};

const CHANNEL_ICON = { push: Smartphone, whatsapp: MessageCircle, sms: MessageSquare } as const;

export function MessageLog({ source }: { source?: string }) {
  const [status, setStatus] = useState<'all' | NotificationStatus>('all');
  const log = useQuery({
    queryKey: ['notifications', source, status],
    queryFn: () =>
      api.get<{ items: NotificationLogEntry[] }>('/notifications/log', {
        source,
        status: status === 'all' ? undefined : status,
        limit: 200,
      }),
    refetchInterval: 30_000,
  });

  const columns: Column<NotificationLogEntry>[] = [
    {
      key: 'to',
      header: 'To',
      cell: (m) => {
        const Icon = CHANNEL_ICON[m.channel];
        return (
          <div className="flex items-center gap-2.5">
            <Icon className="size-4 text-slate-400" />
            <div>
              <p className="font-medium text-slate-900">{m.recipientName ?? m.to}</p>
              <p className="text-xs text-slate-500 capitalize">{m.channel}</p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'body',
      header: 'Message',
      cell: (m) => <p className="line-clamp-2 max-w-md text-slate-600">{m.body}</p>,
    },
    {
      key: 'status',
      header: 'Status',
      cell: (m) => (
        <div>
          <Badge tone={STATUS_TONE[m.status]} dot>
            {m.status}
          </Badge>
          {m.error && m.status !== 'sent' ? (
            <p className="mt-1 max-w-48 truncate text-xs text-red-600" title={m.error}>
              {m.error}
            </p>
          ) : null}
        </div>
      ),
    },
    {
      key: 'when',
      header: 'When',
      sort: (m) => m.createdAt,
      cell: (m) => (
        <span className="text-slate-500">{formatDateTime(m.sentAt ?? m.createdAt)}</span>
      ),
    },
  ];

  return (
    <>
      <Toolbar>
        <Tabs
          value={status}
          onChange={setStatus}
          tabs={[
            { value: 'all', label: 'All' },
            { value: 'queued', label: 'Waiting' },
            { value: 'sent', label: 'Sent' },
            { value: 'failed', label: 'Failed' },
          ]}
        />
      </Toolbar>
      <Alert>{log.error ? errorMessage(log.error) : null}</Alert>
      <Card padded={false}>
        <DataTable
          columns={columns}
          rows={log.data?.items}
          rowKey={(m) => m.id}
          loading={log.isPending}
          empty={
            <EmptyState
              icon={Send}
              title="No messages yet"
              description="Reminders, alerts and notices will be listed here as they go out."
            />
          }
        />
      </Card>
    </>
  );
}

export function MessagesPage() {
  return (
    <div>
      <PageHeader
        title="Message log"
        description="Every app notification, WhatsApp and SMS sent to students and parents."
      />
      <MessageLog />
    </div>
  );
}
