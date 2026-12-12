import { TEST_KIND_LABELS, TEST_MODE_LABELS, type Test, type TestStatus } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { ClipboardList, Library, MonitorSmartphone, NotebookPen, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { examsKey, TestStatusBadge } from '../components/exams';
import { TestModal } from '../components/TestForm';
import {
  Alert,
  Button,
  ButtonLink,
  Card,
  DataTable,
  EmptyState,
  PageHeader,
  ProgressBar,
  Select,
  StatCard,
  Tabs,
  Toolbar,
  type Column,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatTime, todayIst } from '../lib/format';
import { toOptions, useLookups } from '../lib/hooks';

type Filter = 'all' | TestStatus;

export function TestsPage() {
  const navigate = useNavigate();
  const lookups = useLookups();
  const [status, setStatus] = useState<Filter>('all');
  const [batchId, setBatchId] = useState('');
  const [creating, setCreating] = useState(0);

  const list = useQuery({
    queryKey: [...examsKey, 'tests', batchId],
    queryFn: () => api.get<{ items: Test[] }>('/tests', { batchId: batchId || undefined }),
  });
  const all = list.data?.items ?? [];
  const rows = status === 'all' ? all : all.filter((t) => t.status === status);
  const count = (s: TestStatus) => all.filter((t) => t.status === s).length;
  const today = todayIst();
  const upcoming = all.filter((t) => t.status !== 'published' && t.date >= today).length;
  const pending = all.filter(
    (t) => t.status === 'scheduled' && t.date <= today && t.entered < t.candidates,
  ).length;

  const columns: Column<Test>[] = [
    {
      key: 'name',
      header: 'Test',
      sort: (t) => t.name,
      cell: (t) => (
        <div className="flex items-center gap-3">
          <span className="rounded-lg bg-slate-100 p-2 text-slate-500">
            {t.mode === 'online' ? (
              <MonitorSmartphone className="size-4" />
            ) : (
              <NotebookPen className="size-4" />
            )}
          </span>
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{t.name}</p>
            <p className="text-xs text-slate-500">
              {TEST_KIND_LABELS[t.kind]} · {TEST_MODE_LABELS[t.mode]}
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'date',
      header: 'When',
      sort: (t) => `${t.date} ${t.startTime ?? ''}`,
      cell: (t) => (
        <div>
          <p>{formatDate(t.date, true)}</p>
          <p className="text-xs text-slate-500">
            {t.startTime ? `${formatTime(t.startTime)} · ` : ''}
            {t.durationMinutes} min
          </p>
        </div>
      ),
    },
    {
      key: 'batches',
      header: 'Batches',
      cell: (t) => (
        <span className="text-slate-600">{t.batches.map((b) => b.name).join(', ')}</span>
      ),
    },
    {
      key: 'marks',
      header: 'Out of',
      align: 'right',
      sort: (t) => t.maxMarks,
      cell: (t) => (
        <span className="tabular">
          {t.maxMarks}
          {t.mode === 'online' ? (
            <span className="block text-xs text-slate-500">{t.questionCount} questions</span>
          ) : null}
        </span>
      ),
    },
    {
      key: 'entered',
      header: 'Marks in',
      cell: (t) =>
        t.status === 'draft' ? (
          <span className="text-xs text-slate-400">Not scheduled</span>
        ) : (
          <div className="w-28">
            <ProgressBar
              value={t.candidates ? (t.entered / t.candidates) * 100 : 0}
              tone={t.entered >= t.candidates ? 'success' : 'brand'}
            />
            <p className="tabular mt-1 text-xs text-slate-500">
              {t.entered} of {t.candidates}
            </p>
          </div>
        ),
    },
    { key: 'status', header: 'Status', cell: (t) => <TestStatusBadge status={t.status} /> },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Exams"
        title="Tests"
        description="Paper and online tests, marks, ranks and results that reach parents on WhatsApp."
        actions={
          <>
            <ButtonLink to="/questions" variant="secondary" icon={Library}>
              Question bank
            </ButtonLink>
            <Button icon={Plus} onClick={() => setCreating(Date.now())}>
              New test
            </Button>
          </>
        }
      />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Coming up" value={upcoming} icon={ClipboardList} tone="info" />
        <StatCard
          label="Waiting for marks"
          value={pending}
          icon={NotebookPen}
          tone={pending ? 'warning' : 'success'}
          hint={pending ? 'Tests held but not fully marked' : 'All caught up'}
        />
        <StatCard
          label="Results out"
          value={count('published')}
          icon={MonitorSmartphone}
          tone="success"
        />
      </div>
      <Toolbar>
        <Tabs<Filter>
          value={status}
          onChange={setStatus}
          tabs={[
            { value: 'all', label: 'All', count: all.length },
            { value: 'draft', label: 'Drafts', count: count('draft') },
            { value: 'scheduled', label: 'Scheduled', count: count('scheduled') },
            { value: 'published', label: 'Results out', count: count('published') },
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
          rowKey={(t) => t.id}
          loading={list.isPending}
          onRowClick={(t) => void navigate(`/tests/${t.id}`)}
          initialSort={{ key: 'date', dir: 'desc' }}
          empty={
            <EmptyState
              icon={ClipboardList}
              title="No tests here"
              description="Create a paper test to enter marks, or an online test from the question bank."
              action={
                <Button icon={Plus} onClick={() => setCreating(Date.now())}>
                  New test
                </Button>
              }
            />
          }
        />
      </Card>
      {creating ? (
        <TestModal
          key={creating}
          open
          onClose={() => setCreating(0)}
          onSaved={(t) => void navigate(`/tests/${t.id}`)}
        />
      ) : null}
    </>
  );
}
