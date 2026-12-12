import {
  TEST_KIND_LABELS,
  TEST_MODE_LABELS,
  type MarksBody,
  type MarksSheet,
  type ResultRow,
  type TestDetail,
  type TestResults,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Award,
  CalendarClock,
  ChartColumn,
  Download,
  Megaphone,
  Pencil,
  Save,
  Send,
  Sigma,
  Trash2,
  TrendingUp,
  Undo2,
  UsersRound,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { DIFFICULTY_TONE, examsKey, QuestionView, TestStatusBadge } from '../components/exams';
import { MathText } from '../components/MathText';
import { TestModal } from '../components/TestForm';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DescriptionList,
  EmptyState,
  PageHeader,
  ProgressBar,
  SearchInput,
  Skeleton,
  StatCard,
  Tabs,
  type Column,
} from '../components/ui';
import { cn } from '../components/ui/cn';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime, formatTime, todayIst } from '../lib/format';
import { useSave } from '../lib/hooks';
import { useCan } from '../lib/session';

type Tab = 'overview' | 'marks' | 'results';

export function TestPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const isOwner = useCan('batches.manage');
  const [tab, setTab] = useState<Tab | null>(null);
  const [editing, setEditing] = useState(0);
  const [confirm, setConfirm] = useState<'publish' | 'unpublish' | 'delete' | null>(null);
  const [markMissing, setMarkMissing] = useState(true);

  const test = useQuery({
    queryKey: [...examsKey, 'test', id],
    queryFn: () => api.get<TestDetail>(`/tests/${id}`),
  });
  const t = test.data;

  const schedule = useSave({
    fn: () => api.post<TestDetail>(`/tests/${id}/schedule`),
    success: 'Test scheduled. Students and parents have been told.',
    invalidate: [examsKey],
  });
  const publish = useSave({
    fn: () =>
      api.post<{ notified: number }>(`/tests/${id}/publish`, { markMissingAbsent: markMissing }),
    success: (r) =>
      r.notified
        ? `Results are out. ${r.notified} students and parents were sent their results.`
        : 'Results are out.',
    invalidate: [examsKey],
    onDone: () => {
      setConfirm(null);
      setTab('results');
    },
  });
  const unpublish = useSave({
    fn: () => api.post(`/tests/${id}/unpublish`),
    success: 'Results taken back. Marks can be changed again.',
    invalidate: [examsKey],
    onDone: () => setConfirm(null),
  });
  const remove = useSave({
    fn: () => api.del(`/tests/${id}`),
    success: 'Test deleted.',
    invalidate: [examsKey],
    onDone: () => void navigate('/tests'),
  });

  if (test.isError) return <Alert tone="danger">{errorMessage(test.error)}</Alert>;
  if (!t) return <Skeleton className="h-96" />;

  const today = todayIst();
  const canEnter = t.mode === 'offline' && t.status !== 'draft';
  const current: Tab =
    tab ?? (t.status === 'published' ? 'results' : canEnter ? 'marks' : 'overview');
  const actionError = schedule.error ?? publish.error ?? unpublish.error ?? remove.error;

  return (
    <>
      <Link
        to="/tests"
        className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
      >
        <ArrowLeft className="size-4" /> All tests
      </Link>
      <PageHeader
        eyebrow={`${TEST_KIND_LABELS[t.kind]} · ${TEST_MODE_LABELS[t.mode]}`}
        title={t.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <TestStatusBadge status={t.status} />
            <span>
              {formatDate(t.date)}
              {t.startTime ? `, ${formatTime(t.startTime)}` : ''} · {t.durationMinutes} min · out of{' '}
              {t.maxMarks}
            </span>
          </span>
        }
        actions={
          <>
            {t.status !== 'published' ? (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(Date.now())}>
                Edit
              </Button>
            ) : null}
            {t.status === 'draft' ? (
              <>
                <Button variant="ghost" icon={Trash2} onClick={() => setConfirm('delete')}>
                  Delete
                </Button>
                <Button
                  icon={CalendarClock}
                  loading={schedule.isPending}
                  onClick={() => schedule.mutate(undefined)}
                >
                  Schedule
                </Button>
              </>
            ) : null}
            {t.status === 'scheduled' ? (
              <Button
                icon={Megaphone}
                disabled={t.date > today}
                title={t.date > today ? 'Results can go out after the test date' : undefined}
                onClick={() => setConfirm('publish')}
              >
                Publish results
              </Button>
            ) : null}
            {t.status === 'published' && isOwner ? (
              <Button variant="secondary" icon={Undo2} onClick={() => setConfirm('unpublish')}>
                Take back results
              </Button>
            ) : null}
          </>
        }
      />
      {actionError ? (
        <div className="mb-4">
          <Alert tone="danger">{errorMessage(actionError)}</Alert>
        </div>
      ) : null}
      <Tabs<Tab>
        className="mb-6"
        value={current}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          ...(canEnter ? [{ value: 'marks' as const, label: 'Marks', count: t.entered }] : []),
          ...(t.status !== 'draft' ? [{ value: 'results' as const, label: 'Results' }] : []),
        ]}
      />
      {current === 'overview' ? <Overview t={t} /> : null}
      {current === 'marks' ? <MarksEntry id={id} /> : null}
      {current === 'results' ? <Results id={id} /> : null}

      {editing ? <TestModal key={editing} open test={t} onClose={() => setEditing(0)} /> : null}
      <ConfirmDialog
        open={confirm === 'publish'}
        onClose={() => setConfirm(null)}
        onConfirm={() => publish.mutate(undefined)}
        loading={publish.isPending}
        title="Publish results?"
        confirmLabel="Publish and notify"
        description={
          <div className="space-y-3">
            <p>
              Ranks are fixed and each student and their parents get their score and rank on
              WhatsApp or in the app. {t.entered} of {t.candidates} students have marks.
            </p>
            {t.entered < t.candidates ? (
              <Checkbox
                label="Mark the rest absent"
                description="Without this, students with no marks are left out of the results."
                checked={markMissing}
                onChange={(e) => setMarkMissing(e.target.checked)}
              />
            ) : null}
          </div>
        }
      />
      <ConfirmDialog
        open={confirm === 'unpublish'}
        onClose={() => setConfirm(null)}
        onConfirm={() => unpublish.mutate(undefined)}
        loading={unpublish.isPending}
        title="Take back results?"
        confirmLabel="Take back"
        danger
        description="Students and parents stop seeing these results until you publish again. Messages already sent can't be recalled."
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        title="Delete this draft?"
        confirmLabel="Delete test"
        danger
        description="The questions stay in the bank."
      />
    </>
  );
}

function Overview({ t }: { t: TestDetail }) {
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-6">
        <Card title="Details">
          <DescriptionList
            items={[
              { label: 'Date', value: formatDate(t.date) },
              { label: 'Starts', value: t.startTime ? formatTime(t.startTime) : 'Not set' },
              { label: 'Duration', value: `${t.durationMinutes} minutes` },
              { label: 'Batches', value: t.batches.map((b) => b.name).join(', ') },
              { label: 'Students', value: t.candidates },
              { label: 'Set by', value: t.createdByName ?? '—' },
              ...(t.publishedAt
                ? [{ label: 'Results out', value: formatDateTime(t.publishedAt) }]
                : []),
            ]}
          />
        </Card>
        <Card title="Marks by subject">
          <ul className="space-y-3">
            {t.subjects.map((s) => (
              <li key={s.subjectId} className="flex items-center gap-3 text-sm">
                <span
                  className="size-2.5 rounded-full"
                  style={{ background: s.subjectColor ?? 'var(--color-brand-500)' }}
                />
                <span className="flex-1 text-slate-700">{s.subjectName}</span>
                <span className="tabular font-medium text-slate-900">{s.maxMarks}</span>
              </li>
            ))}
            <li className="flex items-center justify-between border-t border-slate-100 pt-3 text-sm font-semibold">
              <span>Total</span>
              <span className="tabular">{t.maxMarks}</span>
            </li>
          </ul>
        </Card>
        {t.instructions ? (
          <Card title="Instructions">
            <p className="whitespace-pre-line text-sm text-slate-600">{t.instructions}</p>
          </Card>
        ) : null}
      </div>
      <div className="lg:col-span-2">
        {t.mode === 'online' ? (
          <Card
            title={`Paper (${t.questions.length} questions)`}
            description={
              t.shuffle ? 'Each student sees the questions in their own order.' : undefined
            }
            padded={false}
          >
            <ol className="divide-y divide-slate-100">
              {t.questions.map((q, i) => (
                <li key={q.id} className="px-5 py-4 sm:px-6">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="tabular text-xs font-semibold text-slate-400">Q{i + 1}</span>
                    <Badge tone="brand">{q.subjectName}</Badge>
                    <Badge tone={DIFFICULTY_TONE[q.difficulty]} dot>
                      {q.difficulty}
                    </Badge>
                    <span className="tabular ml-auto text-xs text-slate-500">
                      +{q.testMarks}
                      {q.testNegative ? ` / −${q.testNegative}` : ''}
                    </span>
                  </div>
                  <QuestionView q={q} />
                </li>
              ))}
            </ol>
          </Card>
        ) : (
          <Card>
            <EmptyState
              icon={Sigma}
              title="A paper test"
              description={
                t.status === 'draft'
                  ? 'Schedule it to tell students and parents. Marks open once it is scheduled.'
                  : 'Enter marks in the Marks tab once papers are checked.'
              }
            />
          </Card>
        )}
      </div>
    </div>
  );
}

type Row = MarksSheet['rows'][number];

function MarksEntry({ id }: { id: number }) {
  const sheet = useQuery({
    queryKey: [...examsKey, 'marks', id],
    queryFn: () => api.get<MarksSheet>(`/tests/${id}/marks`),
  });
  if (sheet.isError) return <Alert tone="danger">{errorMessage(sheet.error)}</Alert>;
  if (!sheet.data) return <Skeleton className="h-96" />;
  // Keyed so a fresh sheet from the server resets the edits.
  return <MarksGrid key={sheet.dataUpdatedAt} id={id} sheet={sheet.data} />;
}

function MarksGrid({ id, sheet }: { id: number; sheet: MarksSheet }) {
  const subjects = sheet.test.subjects;
  const [rows, setRows] = useState<Row[]>(sheet.rows);
  const [dirty, setDirty] = useState<Set<number>>(new Set());
  const [search, setSearch] = useState('');
  const [text, setText] = useState<Record<string, string>>({});

  const save = useSave({
    fn: (body: MarksBody) => api.put<MarksSheet>(`/tests/${id}/marks`, body),
    success: () => `Marks saved for ${dirty.size} ${dirty.size === 1 ? 'student' : 'students'}.`,
    invalidate: [examsKey],
  });

  const update = (studentId: number, patch: Partial<Row>) => {
    setRows((rs) => rs.map((r) => (r.studentId === studentId ? { ...r, ...patch } : r)));
    setDirty((d) => new Set(d).add(studentId));
  };

  const cellKey = (studentId: number, subjectId: number) => `${studentId}:${subjectId}`;
  const setScore = (row: Row, subjectId: number, raw: string) => {
    setText((x) => ({ ...x, [cellKey(row.studentId, subjectId)]: raw }));
    const n = raw.trim() === '' ? null : Number(raw);
    update(row.studentId, {
      scores: { ...row.scores, [subjectId]: Number.isFinite(n) ? n : null },
    });
  };

  const over = (row: Row) => subjects.some((s) => (row.scores[s.subjectId] ?? 0) > s.maxMarks);
  const total = (row: Row) => subjects.reduce((n, s) => n + (row.scores[s.subjectId] ?? 0), 0);
  const entered = rows.filter(
    (r) => r.absent || subjects.some((s) => r.scores[s.subjectId] !== null),
  ).length;
  const visible = rows.filter((r) =>
    `${r.name} ${r.admissionNo}`.toLowerCase().includes(search.toLowerCase()),
  );
  const invalid = rows.some((r) => dirty.has(r.studentId) && over(r));

  const submit = () => {
    if (!dirty.size) return toast.info('Nothing has changed.');
    save.mutate({
      entries: rows
        .filter((r) => dirty.has(r.studentId))
        .map((r) => ({
          studentId: r.studentId,
          absent: r.absent,
          scores: subjects.map((s) => ({
            subjectId: s.subjectId,
            marks: r.absent ? null : r.scores[s.subjectId],
          })),
        })),
    });
  };

  // Enter moves to the same subject for the next student, like a spreadsheet.
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>, i: number, j: number) => {
    if (e.key !== 'Enter' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = e.key === 'ArrowUp' ? i - 1 : i + 1;
    document.getElementById(`mark-${next}-${j}`)?.focus();
  };

  return (
    <div className="space-y-4 pb-20">
      {!sheet.editable ? (
        <Alert tone="info">
          {sheet.test.status === 'published'
            ? 'Results are out, so only the owner can change marks. Ranks update when they do.'
            : 'Marks can be entered once the test is scheduled.'}
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center gap-4">
        <SearchInput value={search} onChange={setSearch} placeholder="Find a student" />
        <div className="ml-auto w-56">
          <ProgressBar
            value={rows.length ? (entered / rows.length) * 100 : 0}
            tone={entered === rows.length ? 'success' : 'brand'}
          />
          <p className="tabular mt-1 text-xs text-slate-500">
            {entered} of {rows.length} students done
          </p>
        </div>
      </div>
      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-5 py-3">Student</th>
                <th className="px-3 py-3 text-center">Absent</th>
                {subjects.map((s) => (
                  <th key={s.subjectId} className="px-3 py-3 text-right">
                    {s.subjectName}
                    <span className="block font-normal normal-case text-slate-400">
                      out of {s.maxMarks}
                    </span>
                  </th>
                ))}
                <th className="px-5 py-3 text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((r, i) => (
                <tr
                  key={r.studentId}
                  className={cn(
                    'border-b border-slate-50 last:border-0',
                    dirty.has(r.studentId) && 'bg-amber-50/40',
                    r.absent && 'text-slate-400',
                  )}
                >
                  <td className="px-5 py-2.5">
                    <div className="flex items-center gap-3">
                      <Avatar name={r.name} size="sm" />
                      <div>
                        <Link
                          to={`/students/${r.studentId}`}
                          className="font-medium text-slate-900 hover:text-brand-700"
                        >
                          {r.name}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {r.admissionNo}
                          {r.batchName ? ` · ${r.batchName}` : ''}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={`${r.name} was absent`}
                      disabled={!sheet.editable}
                      className="size-4 accent-brand-600"
                      checked={r.absent}
                      onChange={(e) => update(r.studentId, { absent: e.target.checked })}
                    />
                  </td>
                  {subjects.map((s, j) => {
                    const v = r.scores[s.subjectId];
                    const key = cellKey(r.studentId, s.subjectId);
                    const bad = v !== null && v !== undefined && v > s.maxMarks;
                    return (
                      <td key={s.subjectId} className="px-3 py-2.5 text-right">
                        <input
                          id={`mark-${i}-${j}`}
                          inputMode="decimal"
                          aria-label={`${r.name} ${s.subjectName}`}
                          disabled={!sheet.editable || r.absent}
                          value={text[key] ?? v ?? ''}
                          onChange={(e) => setScore(r, s.subjectId, e.target.value)}
                          onKeyDown={(e) => onKey(e, i, j)}
                          className={cn(
                            'tabular h-9 w-20 rounded-lg border px-2 text-right outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20 disabled:bg-slate-50',
                            bad ? 'border-red-400 bg-red-50' : 'border-slate-200',
                          )}
                        />
                      </td>
                    );
                  })}
                  <td className="tabular px-5 py-2.5 text-right font-semibold text-slate-900">
                    {r.absent ? 'AB' : total(r)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!visible.length ? (
          <EmptyState icon={UsersRound} title="No students match" description="Try another name." />
        ) : null}
      </Card>
      {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
      {sheet.editable ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:pl-64">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-2 sm:px-6">
            <p className="text-sm text-slate-600">
              {invalid
                ? 'Some marks are above the maximum.'
                : dirty.size
                  ? `${dirty.size} unsaved ${dirty.size === 1 ? 'change' : 'changes'}`
                  : 'All marks saved'}
            </p>
            <Button
              icon={Save}
              loading={save.isPending}
              disabled={!dirty.size || invalid}
              onClick={submit}
            >
              Save marks
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Results({ id }: { id: number }) {
  const res = useQuery({
    queryKey: [...examsKey, 'results', id],
    queryFn: () => api.get<TestResults>(`/tests/${id}/results`),
  });
  const [downloading, setDownloading] = useState(false);
  const r = res.data;
  const maxBand = useMemo(
    () => Math.max(1, ...(r?.stats.distribution.map((d) => d.count) ?? [])),
    [r],
  );

  if (res.isError) return <Alert tone="danger">{errorMessage(res.error)}</Alert>;
  if (!r) return <Skeleton className="h-96" />;

  const download = async () => {
    setDownloading(true);
    try {
      const file = await api.raw(`/tests/${id}/results.csv`);
      const href = URL.createObjectURL(await file.blob());
      const link = Object.assign(document.createElement('a'), {
        href,
        download: `results-${r.test.name.replace(/[^\w-]+/g, '-')}-${r.test.date}.csv`,
      });
      link.click();
      URL.revokeObjectURL(href);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setDownloading(false);
    }
  };

  const subjects = r.test.subjects;
  const columns: Column<ResultRow>[] = [
    {
      key: 'rank',
      header: 'Rank',
      sort: (x) => x.rank ?? 99999,
      cell: (x) =>
        x.absent ? (
          <Badge>Absent</Badge>
        ) : x.rank && x.rank <= 3 ? (
          <span
            className={cn(
              'inline-flex size-7 items-center justify-center rounded-full text-xs font-bold',
              x.rank === 1 && 'bg-amber-100 text-amber-700',
              x.rank === 2 && 'bg-slate-200 text-slate-700',
              x.rank === 3 && 'bg-orange-100 text-orange-700',
            )}
          >
            {x.rank}
          </span>
        ) : (
          <span className="tabular pl-2 text-slate-600">{x.rank ?? '—'}</span>
        ),
    },
    {
      key: 'name',
      header: 'Student',
      sort: (x) => x.name,
      cell: (x) => (
        <div>
          <Link
            to={`/students/${x.studentId}`}
            className="font-medium text-slate-900 hover:text-brand-700"
          >
            {x.name}
          </Link>
          <p className="text-xs text-slate-500">{x.batchName}</p>
        </div>
      ),
    },
    ...subjects.map<Column<ResultRow>>((s) => ({
      key: `s${s.subjectId}`,
      header: s.subjectName,
      align: 'right',
      sort: (x) => x.subjects[s.subjectId]?.marks ?? null,
      cell: (x) => (
        <span className="tabular">
          {x.subjects[s.subjectId]?.marks ?? '—'}
          {x.subjects[s.subjectId]?.rank ? (
            <span className="block text-xs text-slate-400">#{x.subjects[s.subjectId]!.rank}</span>
          ) : null}
        </span>
      ),
    })),
    {
      key: 'total',
      header: `Total / ${r.test.maxMarks}`,
      align: 'right',
      sort: (x) => x.total,
      cell: (x) => <span className="tabular font-semibold">{x.total ?? '—'}</span>,
    },
    {
      key: 'percent',
      header: '%',
      align: 'right',
      sort: (x) => x.percent,
      cell: (x) =>
        x.percent === null ? (
          '—'
        ) : (
          <Badge tone={x.percent >= 75 ? 'success' : x.percent >= 40 ? 'warning' : 'danger'}>
            {x.percent}%
          </Badge>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      {r.test.status !== 'published' ? (
        <Alert tone="info" title="A preview">
          Students and parents see these results once you publish them. Ranks may change as marks
          come in.
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Appeared"
          value={r.stats.appeared}
          icon={UsersRound}
          hint={r.stats.absent ? `${r.stats.absent} absent` : 'No one absent'}
        />
        <StatCard
          label="Average"
          value={r.stats.average ?? '—'}
          icon={Sigma}
          tone="info"
          hint={`out of ${r.test.maxMarks}`}
        />
        <StatCard label="Highest" value={r.stats.highest ?? '—'} icon={Award} tone="success" />
        <StatCard
          label="Median"
          value={r.stats.median ?? '—'}
          icon={TrendingUp}
          tone="violet"
          hint={r.stats.lowest !== null ? `lowest ${r.stats.lowest}` : undefined}
        />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="How the class did" description="Students by percentage">
          <div className="flex h-44 items-end gap-2">
            {r.stats.distribution.map((d) => (
              <div key={d.label} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="tabular text-xs font-medium text-slate-700">{d.count || ''}</span>
                <div
                  className="w-full rounded-t-md bg-brand-500/80 transition-all"
                  style={{ height: `${(d.count / maxBand) * 120}px`, minHeight: d.count ? 4 : 0 }}
                />
                <span className="text-[11px] text-slate-500">{d.label}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card title="By subject">
          <ul className="space-y-4">
            {r.stats.bySubject.map((s) => {
              const pct = s.average !== null ? (s.average / s.maxMarks) * 100 : 0;
              return (
                <li key={s.subjectId}>
                  <div className="mb-1.5 flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-700">{s.subjectName}</span>
                    <span className="tabular text-slate-500">
                      avg {s.average ?? '—'} · top {s.highest ?? '—'} / {s.maxMarks}
                    </span>
                  </div>
                  <ProgressBar
                    value={pct}
                    tone={pct >= 60 ? 'success' : pct >= 40 ? 'warning' : 'danger'}
                  />
                </li>
              );
            })}
          </ul>
        </Card>
      </div>
      <Card
        title="Merit list"
        padded={false}
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={Download}
            loading={downloading}
            onClick={() => void download()}
          >
            Download CSV
          </Button>
        }
      >
        <DataTable
          columns={columns}
          rows={r.rows}
          rowKey={(x) => x.studentId}
          initialSort={{ key: 'rank', dir: 'asc' }}
          empty={
            <EmptyState
              icon={ChartColumn}
              title="No marks yet"
              description="Results show here as marks come in."
            />
          }
        />
      </Card>
      {r.questions.length ? (
        <Card
          title="Question analysis"
          description="Which questions the class found hard"
          padded={false}
        >
          <ul className="divide-y divide-slate-100">
            {[...r.questions]
              .sort((a, b) => (a.correctPercent ?? 101) - (b.correctPercent ?? 101))
              .map((q) => (
                <li key={q.questionId} className="flex items-center gap-4 px-5 py-3 sm:px-6">
                  <span className="tabular w-8 text-xs font-semibold text-slate-400">
                    Q{q.order}
                  </span>
                  <div className="min-w-0 flex-1">
                    <MathText text={q.text} className="line-clamp-1 text-sm text-slate-700" />
                    <p className="mt-0.5 text-xs text-slate-500">
                      {q.subjectName} ·{' '}
                      <Badge tone={DIFFICULTY_TONE[q.difficulty]}>{q.difficulty}</Badge> ·{' '}
                      {q.attempted} answered
                    </p>
                  </div>
                  <div className="w-32 text-right">
                    <ProgressBar
                      value={q.correctPercent ?? 0}
                      tone={
                        (q.correctPercent ?? 0) >= 60
                          ? 'success'
                          : (q.correctPercent ?? 0) >= 30
                            ? 'warning'
                            : 'danger'
                      }
                    />
                    <p className="tabular mt-1 text-xs text-slate-500">
                      {q.correctPercent === null ? 'Not answered' : `${q.correctPercent}% right`}
                    </p>
                  </div>
                </li>
              ))}
          </ul>
        </Card>
      ) : null}
      {r.test.status === 'published' ? (
        <p className="flex items-center gap-2 text-xs text-slate-500">
          <Send className="size-3.5" /> Students and parents were sent their results when they were
          published.
        </p>
      ) : null}
    </div>
  );
}
