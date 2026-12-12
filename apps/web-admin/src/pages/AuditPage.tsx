import type { AuditLogEntry } from '@coaching/types';
import { useInfiniteQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  Toolbar,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDateTime } from '../lib/format';

const ENTITIES = [
  { value: 'settings', label: 'Settings' },
  { value: 'user', label: 'Users' },
  { value: 'batch', label: 'Batches' },
  { value: 'student', label: 'Students' },
  { value: 'enquiry', label: 'Enquiries' },
  { value: 'fee', label: 'Fees' },
  { value: 'payment', label: 'Payments' },
  { value: 'refund', label: 'Refunds' },
  { value: 'discount', label: 'Discounts' },
  { value: 'test', label: 'Tests' },
  { value: 'notice', label: 'Notices' },
  { value: 'payroll', label: 'Payroll' },
];

export function AuditPage() {
  const [entity, setEntity] = useState('');
  const logs = useInfiniteQuery({
    queryKey: ['audit', entity],
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      api.get<{ items: AuditLogEntry[] }>('/audit-logs', {
        entity: entity || undefined,
        beforeId: pageParam || undefined,
        limit: 50,
      }),
    getNextPageParam: (last) => (last.items.length === 50 ? last.items.at(-1)!.id : undefined),
  });
  const items = logs.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <div>
      <PageHeader
        title="Audit log"
        description="Every change to money, staff, settings and results, with who made it and when."
      />
      <Toolbar>
        <Select
          aria-label="Filter by area"
          value={entity}
          onChange={(e) => setEntity(e.target.value)}
          options={ENTITIES}
          placeholder="Everything"
          className="w-56"
        />
      </Toolbar>
      <Alert>{logs.error ? errorMessage(logs.error) : null}</Alert>
      <Card padded={false}>
        {logs.isPending ? (
          <div className="space-y-4 p-6">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={ScrollText}
            title="No entries yet"
            description="Changes will show up here."
          />
        ) : (
          <ol className="divide-y divide-slate-100">
            {items.map((log) => (
              <li key={log.id} className="flex items-start gap-4 px-5 py-4 sm:px-6">
                <Avatar name={log.actorName ?? 'System'} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-slate-800">
                    <span className="font-medium">{log.actorName ?? 'System'}</span>{' '}
                    <span className="text-slate-600">{log.summary}</span>
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <Badge>{log.action}</Badge>
                    <span>{formatDateTime(log.createdAt)}</span>
                    {log.ip ? <span className="font-mono">{log.ip}</span> : null}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        )}
        {logs.hasNextPage ? (
          <div className="border-t border-slate-100 p-4 text-center">
            <Button
              variant="secondary"
              onClick={() => logs.fetchNextPage()}
              loading={logs.isFetchingNextPage}
            >
              Load older entries
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
