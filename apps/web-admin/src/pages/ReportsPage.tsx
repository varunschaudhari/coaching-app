import type { ReportInfo, ReportKey } from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  BookOpenCheck,
  CalendarCheck,
  ClipboardList,
  Download,
  FileSpreadsheet,
  GraduationCap,
  IndianRupee,
  PhoneCall,
  Receipt,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Select,
  Skeleton,
  Tabs,
  cn,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, todayIst } from '../lib/format';
import { useLookups } from '../lib/hooks';

const ICONS: Record<ReportKey, LucideIcon> = {
  students: GraduationCap,
  collections: IndianRupee,
  dues: Receipt,
  attendance: CalendarCheck,
  results: ClipboardList,
  homework: BookOpenCheck,
  enquiries: PhoneCall,
};

type Cell = string | number | null;
interface PreviewSheet {
  name: string;
  columns: Array<{ header: string; kind?: 'rupees' | 'percent' | 'date' | 'number' }>;
  rows: Cell[][];
  total: number;
}

const inr = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 2,
});

function cell(v: Cell, kind?: PreviewSheet['columns'][number]['kind']) {
  if (v === null || v === '') return <span className="text-slate-300">—</span>;
  if (kind === 'rupees' && typeof v === 'number') return inr.format(v);
  if (kind === 'percent' && typeof v === 'number') return `${v}%`;
  if (kind === 'date' && typeof v === 'string') return formatDate(v, true);
  return String(v);
}

function monthStart() {
  return `${todayIst().slice(0, 8)}01`;
}

const PRESETS = [
  { label: 'This month', from: () => monthStart(), to: () => todayIst() },
  {
    label: 'Last month',
    from: () => {
      const d = new Date(`${monthStart()}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - 1);
      return d.toISOString().slice(0, 10);
    },
    to: () => {
      const d = new Date(`${monthStart()}T00:00:00Z`);
      d.setUTCDate(0);
      return d.toISOString().slice(0, 10);
    },
  },
  {
    label: 'Last 90 days',
    from: () => {
      const d = new Date(`${todayIst()}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 89);
      return d.toISOString().slice(0, 10);
    },
    to: () => todayIst(),
  },
];

function query(info: ReportInfo, from: string, to: string, batchId: string) {
  const p = new URLSearchParams();
  if (info.filters.includes('dates')) {
    if (from) p.set('from', from);
    if (to) p.set('to', to);
  }
  if (info.filters.includes('batch') && batchId) p.set('batchId', batchId);
  const s = p.toString();
  return s ? `?${s}` : '';
}

async function download(key: ReportKey, qs: string) {
  const res = await api.raw(`/reports/${key}/download${qs}`);
  if (!res.ok) {
    let message = 'The report could not be made';
    try {
      message = ((await res.json()) as { message?: string }).message ?? message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  const name =
    /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? `${key}.xlsx`;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function ReportsPage() {
  const lookups = useLookups();
  const reports = useQuery({
    queryKey: ['reports'],
    queryFn: () => api.get<{ items: ReportInfo[] }>('/reports'),
    staleTime: Infinity,
  });
  const [key, setKey] = useState<ReportKey>('collections');
  const [from, setFrom] = useState(monthStart);
  const [to, setTo] = useState(todayIst);
  const [batchId, setBatchId] = useState('');
  const [sheet, setSheet] = useState(0);
  const [busy, setBusy] = useState(false);

  const info = reports.data?.items.find((r) => r.key === key);
  const qs = info ? query(info, from, to, batchId) : '';
  const preview = useQuery({
    queryKey: ['reports', key, qs],
    queryFn: () => api.get<{ title: string; sheets: PreviewSheet[] }>(`/reports/${key}${qs}`),
    enabled: !!info,
  });
  const sheets = preview.data?.sheets ?? [];
  const current = sheets[Math.min(sheet, Math.max(sheets.length - 1, 0))];
  const batchOptions = useMemo(
    () => (lookups.data?.batches ?? []).map((b) => ({ value: b.id, label: b.name })),
    [lookups.data],
  );

  const onDownload = async () => {
    setBusy(true);
    try {
      await download(key, qs);
      toast.success('Excel file downloaded');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader
        eyebrow="Insights"
        title="Reports"
        description="Look at the numbers here, then download them as an Excel file for your accountant or your records."
      />
      {reports.isError ? <Alert tone="danger">{errorMessage(reports.error)}</Alert> : null}
      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <nav aria-label="Reports" className="space-y-2">
          {reports.isPending
            ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-16" />)
            : reports.data?.items.map((r) => {
                const Icon = ICONS[r.key];
                const on = r.key === key;
                return (
                  <button
                    key={r.key}
                    type="button"
                    aria-current={on ? 'page' : undefined}
                    onClick={() => {
                      setKey(r.key);
                      setSheet(0);
                    }}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-xl border p-3 text-left transition',
                      on
                        ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-500'
                        : 'border-slate-200 bg-white hover:border-slate-300',
                    )}
                  >
                    <span
                      className={cn(
                        'rounded-lg p-2',
                        on ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-600',
                      )}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-slate-900">{r.title}</span>
                      <span className="line-clamp-2 text-xs text-slate-500">{r.description}</span>
                    </span>
                  </button>
                );
              })}
        </nav>

        <div className="min-w-0 space-y-4">
          <Card
            title={info?.title ?? 'Report'}
            description={info?.description}
            actions={
              <Button icon={Download} onClick={onDownload} loading={busy} disabled={!info}>
                Download Excel
              </Button>
            }
          >
            <div className="flex flex-wrap items-end gap-3">
              {info?.filters.includes('dates') ? (
                <>
                  <Input
                    label="From"
                    type="date"
                    value={from}
                    max={to || undefined}
                    onChange={(e) => setFrom(e.target.value)}
                    className="w-40"
                  />
                  <Input
                    label="To"
                    type="date"
                    value={to}
                    min={from || undefined}
                    onChange={(e) => setTo(e.target.value)}
                    className="w-40"
                  />
                  <div className="flex flex-wrap gap-1.5 pb-1">
                    {PRESETS.map((p) => (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => {
                          setFrom(p.from());
                          setTo(p.to());
                        }}
                        className="rounded-full border border-slate-200 px-3 py-1 text-xs text-slate-600 hover:border-brand-300 hover:text-brand-700"
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </>
              ) : null}
              {info?.filters.includes('batch') ? (
                <Select
                  label="Batch"
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  options={batchOptions}
                  placeholder="All batches"
                  className="w-56"
                />
              ) : null}
            </div>
          </Card>

          {preview.isError ? <Alert tone="danger">{errorMessage(preview.error)}</Alert> : null}
          {sheets.length > 1 ? (
            <Tabs
              value={String(sheet)}
              onChange={(v) => setSheet(Number(v))}
              tabs={sheets.map((s, i) => ({ value: String(i), label: s.name, count: s.total }))}
            />
          ) : null}
          <Card padded={false}>
            {preview.isPending ? (
              <div className="space-y-2 p-5">
                {Array.from({ length: 6 }, (_, i) => (
                  <Skeleton key={i} className="h-8" />
                ))}
              </div>
            ) : !current || current.rows.length === 0 ? (
              <EmptyState
                icon={FileSpreadsheet}
                title="Nothing in this period"
                description="Try a wider date range or another batch."
              />
            ) : (
              <>
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
                  <p className="text-sm font-medium text-slate-800">{current.name}</p>
                  <Badge tone="neutral">
                    {current.total > current.rows.length
                      ? `First ${current.rows.length} of ${current.total} rows`
                      : `${current.total} rows`}
                  </Badge>
                </div>
                <div className="max-h-[32rem] overflow-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 bg-slate-50 text-left text-xs tracking-wide text-slate-500 uppercase">
                      <tr>
                        {current.columns.map((c) => (
                          <th
                            key={c.header}
                            className={cn(
                              'px-4 py-2.5 font-medium whitespace-nowrap',
                              c.kind && c.kind !== 'date' && 'text-right',
                            )}
                          >
                            {c.header}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {current.rows.map((row, r) => (
                        <tr key={r} className="hover:bg-slate-50/60">
                          {current.columns.map((c, i) => (
                            <td
                              key={c.header}
                              className={cn(
                                'px-4 py-2 whitespace-nowrap text-slate-700',
                                c.kind && c.kind !== 'date' && 'tabular text-right',
                              )}
                            >
                              {cell(row[i] ?? null, c.kind)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
