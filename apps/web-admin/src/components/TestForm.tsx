import {
  QUESTION_TYPE_LABELS,
  TEST_KIND_LABELS,
  TEST_KINDS,
  TEST_MODE_LABELS,
  TEST_MODES,
  type Page,
  type Question,
  type TestBody,
  type TestDetail,
  type TestKind,
  type TestMode,
} from '@coaching/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  ListPlus,
  MonitorSmartphone,
  NotebookPen,
  Plus,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { todayIst } from '../lib/format';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { DIFFICULTY_TONE, examsKey } from './exams';
import { MathText } from './MathText';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  EmptyState,
  FormGrid,
  Input,
  Modal,
  SearchInput,
  Select,
  Textarea,
  Toggle,
} from './ui';
import { cn } from './ui/cn';

type Picked = { question: Question; marks: string; negative: string };

/** Create or change a test: paper tests list subjects, online tests pick questions from the bank. */
export function TestModal({
  open,
  onClose,
  test,
  onSaved,
  initialQuestions,
  initialName,
}: {
  open: boolean;
  onClose: () => void;
  test?: TestDetail;
  onSaved?: (t: TestDetail) => void;
  /** Start a new online test with these questions, such as a generated paper. */
  initialQuestions?: Question[];
  initialName?: string;
}) {
  const lookups = useLookups();
  const [name, setName] = useState(test?.name ?? initialName ?? '');
  const [kind, setKind] = useState<TestKind>(test?.kind ?? 'weekly');
  const [mode, setMode] = useState<TestMode>(
    test?.mode ?? (initialQuestions?.length ? 'online' : 'offline'),
  );
  const [batchIds, setBatchIds] = useState<number[]>(test?.batches.map((b) => b.id) ?? []);
  const [date, setDate] = useState(test?.date ?? todayIst());
  const [startTime, setStartTime] = useState(test?.startTime ?? '');
  const [duration, setDuration] = useState(String(test?.durationMinutes ?? 180));
  const [instructions, setInstructions] = useState(test?.instructions ?? '');
  const [shuffle, setShuffle] = useState(test?.shuffle ?? false);
  const [subjects, setSubjects] = useState<Array<{ subjectId: string; maxMarks: string }>>(
    test?.mode === 'offline' && test.subjects.length
      ? test.subjects.map((s) => ({ subjectId: String(s.subjectId), maxMarks: String(s.maxMarks) }))
      : [{ subjectId: '', maxMarks: '100' }],
  );
  const [picked, setPicked] = useState<Picked[]>(
    test?.questions.map((q) => ({
      question: q,
      marks: String(q.testMarks),
      negative: String(q.testNegative),
    })) ??
      initialQuestions?.map((q) => ({
        question: q,
        marks: String(q.marks),
        negative: String(q.negative),
      })) ??
      [],
  );
  const locked = Boolean(test && test.entered > 0 && test.mode === 'online');

  const save = useSave({
    fn: (body: TestBody) =>
      test ? api.put<TestDetail>(`/tests/${test.id}`, body) : api.post<TestDetail>('/tests', body),
    success: test ? 'Test saved.' : 'Test created as a draft.',
    invalidate: [examsKey],
    onDone: (t) => {
      onSaved?.(t);
      onClose();
    },
  });

  const totals = useMemo(() => {
    if (mode === 'offline') return subjects.reduce((n, s) => n + (Number(s.maxMarks) || 0), 0);
    return picked.reduce((n, p) => n + (Number(p.marks) || 0), 0);
  }, [mode, subjects, picked]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      name,
      kind,
      mode,
      batchIds,
      date,
      startTime: startTime || null,
      durationMinutes: Number(duration),
      instructions,
      shuffle,
      subjects:
        mode === 'offline'
          ? subjects
              .filter((s) => s.subjectId)
              .map((s) => ({ subjectId: Number(s.subjectId), maxMarks: Number(s.maxMarks) }))
          : [],
      questions:
        mode === 'online'
          ? picked.map((p) => ({
              questionId: p.question.id,
              marks: p.marks === '' ? null : Number(p.marks),
              negative: p.negative === '' ? null : Number(p.negative),
            }))
          : [],
    });
  };

  const move = (i: number, by: number) =>
    setPicked((rows) => {
      const next = [...rows];
      const [row] = next.splice(i, 1);
      next.splice(i + by, 0, row!);
      return next;
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={test ? `Edit ${test.name}` : 'New test'}
      description="Tests start as drafts. Students hear about a test once you schedule it."
      footer={
        <>
          <span className="mr-auto text-sm text-slate-500">
            Out of <strong className="tabular text-slate-900">{totals}</strong> marks
            {mode === 'online' ? ` · ${picked.length} questions` : ''}
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="test-form" loading={save.isPending}>
            {test ? 'Save test' : 'Create test'}
          </Button>
        </>
      }
    >
      <form id="test-form" onSubmit={submit} className="space-y-6">
        <div className="grid gap-3 sm:grid-cols-2">
          {TEST_MODES.map((m) => {
            const Icon = m === 'offline' ? NotebookPen : MonitorSmartphone;
            return (
              <button
                key={m}
                type="button"
                disabled={Boolean(test)}
                onClick={() => setMode(m)}
                className={cn(
                  'flex items-start gap-3 rounded-xl border p-4 text-left transition disabled:cursor-not-allowed',
                  mode === m
                    ? 'border-brand-500 bg-brand-50/60 ring-1 ring-brand-500'
                    : 'border-slate-200 hover:border-slate-300',
                )}
              >
                <span
                  className={cn(
                    'rounded-lg p-2',
                    mode === m ? 'bg-brand-600 text-white' : 'bg-slate-100 text-slate-500',
                  )}
                >
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block font-medium text-slate-900">{TEST_MODE_LABELS[m]}</span>
                  <span className="text-sm text-slate-500">
                    {m === 'offline'
                      ? 'Students write on paper. You enter marks by subject.'
                      : 'Students take it in the app. Marked the moment they submit.'}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <FormGrid cols={3}>
          <Input
            label="Name"
            required
            className="sm:col-span-2"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Weekly test 12: Kinematics and Mole concept"
          />
          <Select
            label="Kind"
            value={kind}
            onChange={(e) => setKind(e.target.value as TestKind)}
            options={TEST_KINDS.map((k) => ({ value: k, label: TEST_KIND_LABELS[k] }))}
          />
          <Input
            label="Date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
          <Input
            label="Starts at"
            type="time"
            required={mode === 'online'}
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            hint={mode === 'online' ? 'Students can start from this time.' : undefined}
          />
          <Input
            label="Duration (minutes)"
            type="number"
            min={5}
            max={600}
            value={duration}
            onChange={(e) => setDuration(e.target.value)}
          />
        </FormGrid>

        <div>
          <p className="mb-2 text-sm font-medium text-slate-700">
            Batches<span className="ml-0.5 text-red-500">*</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {(lookups.data?.batches ?? []).map((b) => {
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
            {lookups.data && !lookups.data.batches.length ? (
              <p className="text-sm text-slate-500">Add a batch first.</p>
            ) : null}
          </div>
        </div>

        {mode === 'offline' ? (
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Subjects and maximum marks</p>
            {subjects.map((s, i) => (
              <div key={i} className="flex items-end gap-2">
                <Select
                  aria-label="Subject"
                  className="flex-1"
                  value={s.subjectId}
                  placeholder="Pick a subject"
                  onChange={(e) =>
                    setSubjects((rows) =>
                      rows.map((r, j) => (j === i ? { ...r, subjectId: e.target.value } : r)),
                    )
                  }
                  options={toOptions(lookups.data?.subjects)}
                />
                <Input
                  aria-label="Maximum marks"
                  type="number"
                  min={1}
                  step="0.5"
                  className="w-32"
                  value={s.maxMarks}
                  onChange={(e) =>
                    setSubjects((rows) =>
                      rows.map((r, j) => (j === i ? { ...r, maxMarks: e.target.value } : r)),
                    )
                  }
                />
                <button
                  type="button"
                  aria-label="Remove subject"
                  disabled={subjects.length === 1}
                  className="mb-1 rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-red-600 disabled:opacity-30"
                  onClick={() => setSubjects((rows) => rows.filter((_, j) => j !== i))}
                >
                  <X className="size-4" />
                </button>
              </div>
            ))}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={Plus}
              onClick={() => setSubjects((rows) => [...rows, { subjectId: '', maxMarks: '100' }])}
            >
              Add subject
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {locked ? (
              <Alert tone="warning">
                Students have started this test, so its questions can't change.
              </Alert>
            ) : null}
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <p className="mb-2 text-sm font-medium text-slate-700">
                  Paper <span className="font-normal text-slate-500">({picked.length})</span>
                </p>
                {picked.length ? (
                  <ol className="max-h-96 space-y-2 overflow-y-auto pr-1">
                    {picked.map((p, i) => (
                      <li
                        key={p.question.id}
                        className="rounded-lg border border-slate-200 bg-white p-3 text-sm"
                      >
                        <div className="mb-2 flex items-center gap-2">
                          <span className="tabular text-xs font-semibold text-slate-400">
                            {i + 1}
                          </span>
                          <Badge tone="brand">{p.question.subjectName}</Badge>
                          <Badge tone={DIFFICULTY_TONE[p.question.difficulty]}>
                            {QUESTION_TYPE_LABELS[p.question.type]}
                          </Badge>
                          <div className="ml-auto flex items-center gap-1">
                            <input
                              aria-label="Marks"
                              title="Marks"
                              disabled={locked}
                              className="w-14 rounded-md border border-slate-200 px-1.5 py-0.5 text-right text-xs tabular"
                              value={p.marks}
                              onChange={(e) =>
                                setPicked((rows) =>
                                  rows.map((r, j) =>
                                    j === i ? { ...r, marks: e.target.value } : r,
                                  ),
                                )
                              }
                            />
                            <input
                              aria-label="Negative marks"
                              title="Negative marks"
                              disabled={locked}
                              className="w-12 rounded-md border border-slate-200 px-1.5 py-0.5 text-right text-xs tabular"
                              value={p.negative}
                              onChange={(e) =>
                                setPicked((rows) =>
                                  rows.map((r, j) =>
                                    j === i ? { ...r, negative: e.target.value } : r,
                                  ),
                                )
                              }
                            />
                            <button
                              type="button"
                              aria-label="Move up"
                              disabled={locked || i === 0}
                              onClick={() => move(i, -1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30"
                            >
                              <ArrowUp className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Move down"
                              disabled={locked || i === picked.length - 1}
                              onClick={() => move(i, 1)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 disabled:opacity-30"
                            >
                              <ArrowDown className="size-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label="Remove question"
                              disabled={locked}
                              onClick={() => setPicked((rows) => rows.filter((_, j) => j !== i))}
                              className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600 disabled:opacity-30"
                            >
                              <X className="size-3.5" />
                            </button>
                          </div>
                        </div>
                        <MathText text={p.question.text} className="line-clamp-2 text-slate-700" />
                      </li>
                    ))}
                  </ol>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200">
                    <EmptyState
                      icon={ListPlus}
                      title="No questions yet"
                      description="Add them from the bank on the right."
                    />
                  </div>
                )}
              </div>
              {!locked ? (
                <BankPicker
                  pickedIds={picked.map((p) => p.question.id)}
                  onAdd={(q) =>
                    setPicked((rows) => [
                      ...rows,
                      { question: q, marks: String(q.marks), negative: String(q.negative) },
                    ])
                  }
                />
              ) : null}
            </div>
            <Toggle
              checked={shuffle}
              onChange={setShuffle}
              label="Shuffle question order for each student"
              description="Makes copying harder. Sections stay grouped by subject."
            />
          </div>
        )}

        <Textarea
          label="Instructions"
          rows={3}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="Each correct answer gets 4 marks, and each wrong one loses 1."
        />
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
      </form>
    </Modal>
  );
}

export function BankPicker({
  pickedIds,
  onAdd,
}: {
  pickedIds: number[];
  onAdd: (q: Question) => void;
}) {
  const lookups = useLookups();
  const [subjectId, setSubjectId] = useState('');
  const [search, setSearch] = useState('');
  const [hideUsed, setHideUsed] = useState(false);
  const query = {
    subjectId: subjectId || undefined,
    q: search || undefined,
    pageSize: '50',
  };
  const bank = useQuery({
    queryKey: [...examsKey, 'questions', 'picker', query],
    queryFn: () => api.get<Page<Question>>('/questions', query),
    placeholderData: keepPreviousData,
  });
  const rows = (bank.data?.items ?? []).filter(
    (q) => q.type !== 'subjective' && !pickedIds.includes(q.id) && (!hideUsed || !q.usedIn),
  );

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-slate-700">Question bank</p>
      <div className="mb-2 flex flex-wrap gap-2">
        <Select
          aria-label="Subject"
          className="min-w-36 flex-1"
          value={subjectId}
          placeholder="All subjects"
          onChange={(e) => setSubjectId(e.target.value)}
          options={toOptions(lookups.data?.subjects)}
        />
        <SearchInput value={search} onChange={setSearch} placeholder="Search" />
      </div>
      <Checkbox
        label="Hide questions used in other tests"
        checked={hideUsed}
        onChange={(e) => setHideUsed(e.target.checked)}
      />
      <ul className="mt-2 max-h-80 space-y-2 overflow-y-auto pr-1">
        {rows.map((q) => (
          <li
            key={q.id}
            className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm"
          >
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap gap-1.5">
                <Badge tone="brand">{q.subjectName}</Badge>
                {q.chapterName ? <Badge>{q.chapterName}</Badge> : null}
                <Badge tone={DIFFICULTY_TONE[q.difficulty]}>{q.difficulty}</Badge>
              </div>
              <MathText text={q.text} className="line-clamp-2 text-slate-700" />
            </div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              icon={Plus}
              onClick={() => onAdd(q)}
            >
              Add
            </Button>
          </li>
        ))}
        {bank.data && !rows.length ? (
          <li className="py-6 text-center text-sm text-slate-500">
            No more objective questions match. Written questions can't go in online tests.
          </li>
        ) : null}
      </ul>
    </div>
  );
}
