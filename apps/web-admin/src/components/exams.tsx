import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  OPTION_KEYS,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  TEST_STATUS_LABELS,
  type Chapter,
  type Difficulty,
  type OptionKey,
  type Question,
  type QuestionBody,
  type QuestionType,
  type TestStatus,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import { Check, Eye, Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { toOptions, useLookups, useSave } from '../lib/hooks';
import { MathText } from './MathText';
import { Alert, Badge, Button, FormGrid, Input, Modal, Select, Textarea, type Tone } from './ui';
import { cn } from './ui/cn';

export const examsKey = ['exams'] as const;

export const DIFFICULTY_TONE: Record<Difficulty, Tone> = {
  easy: 'success',
  medium: 'warning',
  hard: 'danger',
};

export const TEST_STATUS_TONE: Record<TestStatus, Tone> = {
  draft: 'neutral',
  scheduled: 'info',
  published: 'success',
};

export function TestStatusBadge({ status }: { status: TestStatus }) {
  return (
    <Badge tone={TEST_STATUS_TONE[status]} dot>
      {TEST_STATUS_LABELS[status]}
    </Badge>
  );
}

export function useChapters(subjectId: number | null | undefined) {
  return useQuery({
    queryKey: ['chapters', subjectId],
    queryFn: () => api.get<{ items: Chapter[] }>(`/subjects/${subjectId}/chapters`),
    enabled: Boolean(subjectId),
    staleTime: 60_000,
  });
}

/** A question as students would see it, with the answer marked. */
export function QuestionView({
  q,
  showAnswer = true,
  compact,
}: {
  q: Pick<
    Question,
    'type' | 'text' | 'options' | 'correct' | 'numericAnswer' | 'tolerance' | 'solution'
  >;
  showAnswer?: boolean;
  compact?: boolean;
}) {
  return (
    <div className="space-y-3 text-sm text-slate-800">
      <MathText text={q.text} className={cn(compact && 'line-clamp-3')} />
      {q.options.length ? (
        <ul className={cn('grid gap-2', !compact && 'sm:grid-cols-2')}>
          {q.options.map((o) => {
            const right = showAnswer && q.correct.includes(o.key);
            return (
              <li
                key={o.key}
                className={cn(
                  'flex items-start gap-2.5 rounded-lg border px-3 py-2',
                  right ? 'border-emerald-300 bg-emerald-50' : 'border-slate-200',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                    right ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-600',
                  )}
                >
                  {right ? <Check className="size-3" /> : o.key}
                </span>
                <MathText as="span" text={o.text} />
              </li>
            );
          })}
        </ul>
      ) : null}
      {showAnswer && q.type === 'numeric' ? (
        <p className="text-emerald-700">
          Answer: <strong>{q.numericAnswer}</strong>
          {q.tolerance ? ` (±${q.tolerance})` : ''}
        </p>
      ) : null}
      {showAnswer && q.solution && !compact ? (
        <div className="rounded-lg bg-slate-50 px-3 py-2">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Solution
          </p>
          <MathText text={q.solution} />
        </div>
      ) : null}
    </div>
  );
}

type Draft = {
  subjectId: string;
  chapterId: string;
  topicId: string;
  type: QuestionType;
  difficulty: Difficulty;
  text: string;
  options: Array<{ key: OptionKey; text: string }>;
  correct: OptionKey[];
  numericAnswer: string;
  tolerance: string;
  solution: string;
  marks: string;
  negative: string;
  tags: string;
  source: string;
};

const blankOptions = () => OPTION_KEYS.slice(0, 4).map((key) => ({ key, text: '' }));

function toDraft(q?: Question, subjectId?: number): Draft {
  return {
    subjectId: String(q?.subjectId ?? subjectId ?? ''),
    chapterId: String(q?.chapterId ?? ''),
    topicId: String(q?.topicId ?? ''),
    type: q?.type ?? 'single',
    difficulty: q?.difficulty ?? 'medium',
    text: q?.text ?? '',
    options: q?.options.length ? q.options : blankOptions(),
    correct: q?.correct ?? [],
    numericAnswer: q?.numericAnswer != null ? String(q.numericAnswer) : '',
    tolerance: String(q?.tolerance ?? 0),
    solution: q?.solution ?? '',
    marks: String(q?.marks ?? 4),
    negative: String(q?.negative ?? 1),
    tags: q?.tags.join(', ') ?? '',
    source: q?.source ?? '',
  };
}

/** Add or change a bank question, with a live preview of the maths. */
export function QuestionModal({
  open,
  onClose,
  question,
  template,
  defaultSubjectId,
}: {
  open: boolean;
  onClose: () => void;
  question?: Question;
  /** Start a new question from a copy of this one. */
  template?: Question;
  defaultSubjectId?: number;
}) {
  const lookups = useLookups();
  const [d, setD] = useState<Draft>(() => toDraft(question ?? template, defaultSubjectId));
  const chapters = useChapters(d.subjectId ? Number(d.subjectId) : null);
  const chapter = chapters.data?.items.find((c) => c.id === Number(d.chapterId));
  const set = (patch: Partial<Draft>) => setD((prev) => ({ ...prev, ...patch }));
  const choice = d.type === 'single' || d.type === 'multiple';

  const save = useSave({
    fn: (body: QuestionBody) =>
      question
        ? api.put<Question>(`/questions/${question.id}`, body)
        : api.post<Question>('/questions', body),
    success: question ? 'Question saved.' : 'Question added to the bank.',
    invalidate: [examsKey],
    onDone: onClose,
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      subjectId: Number(d.subjectId),
      chapterId: d.chapterId ? Number(d.chapterId) : null,
      topicId: d.topicId ? Number(d.topicId) : null,
      type: d.type,
      difficulty: d.difficulty,
      text: d.text,
      options: choice ? d.options.filter((o) => o.text.trim()) : [],
      correct: choice ? d.correct : [],
      numericAnswer:
        d.type === 'numeric' && d.numericAnswer !== '' ? Number(d.numericAnswer) : null,
      tolerance: Number(d.tolerance || 0),
      solution: d.solution,
      marks: Number(d.marks),
      negative: Number(d.negative || 0),
      tags: d.tags
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean),
      source: d.source,
    });
  };

  const toggleCorrect = (key: OptionKey) =>
    set({
      correct:
        d.type === 'single'
          ? [key]
          : d.correct.includes(key)
            ? d.correct.filter((k) => k !== key)
            : [...d.correct, key],
    });

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={question ? 'Edit question' : 'New question'}
      description="Write maths between $ signs, for example $x^2 + \frac{1}{2}$. Use $$ for a line of its own."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="question-form" loading={save.isPending}>
            {question ? 'Save question' : 'Add question'}
          </Button>
        </>
      }
    >
      <form id="question-form" onSubmit={submit} className="grid gap-6 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <FormGrid cols={3}>
            <Select
              label="Subject"
              required
              value={d.subjectId}
              placeholder="Pick a subject"
              onChange={(e) => set({ subjectId: e.target.value, chapterId: '', topicId: '' })}
              options={toOptions(lookups.data?.subjects)}
            />
            <Select
              label="Chapter"
              value={d.chapterId}
              placeholder="Any chapter"
              onChange={(e) => set({ chapterId: e.target.value, topicId: '' })}
              options={toOptions(chapters.data?.items)}
            />
            <Select
              label="Topic"
              value={d.topicId}
              placeholder="Any topic"
              onChange={(e) => set({ topicId: e.target.value })}
              options={toOptions(chapter?.topics)}
            />
            <Select
              label="Type"
              value={d.type}
              onChange={(e) => set({ type: e.target.value as QuestionType, correct: [] })}
              options={QUESTION_TYPES.map((t) => ({ value: t, label: QUESTION_TYPE_LABELS[t] }))}
            />
            <Select
              label="Difficulty"
              value={d.difficulty}
              onChange={(e) => set({ difficulty: e.target.value as Difficulty })}
              options={DIFFICULTIES.map((x) => ({ value: x, label: DIFFICULTY_LABELS[x] }))}
            />
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Marks"
                type="number"
                step="0.25"
                min={0}
                value={d.marks}
                onChange={(e) => set({ marks: e.target.value })}
              />
              <Input
                label="Minus"
                type="number"
                step="0.25"
                min={0}
                value={d.negative}
                onChange={(e) => set({ negative: e.target.value })}
              />
            </div>
          </FormGrid>
          <Textarea
            label="Question"
            required
            rows={4}
            value={d.text}
            onChange={(e) => set({ text: e.target.value })}
            placeholder="A particle moves with $v = 3t^2$ m/s. Find its displacement in the first 2 s."
          />
          {choice ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-700">
                Options{' '}
                <span className="font-normal text-slate-500">
                  (tick the {d.type === 'single' ? 'correct one' : 'correct ones'})
                </span>
              </p>
              {d.options.map((o, i) => (
                <div key={o.key} className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`Mark option ${o.key} correct`}
                    aria-pressed={d.correct.includes(o.key)}
                    onClick={() => toggleCorrect(o.key)}
                    className={cn(
                      'inline-flex size-9 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold transition',
                      d.correct.includes(o.key)
                        ? 'border-emerald-500 bg-emerald-500 text-white'
                        : 'border-slate-200 text-slate-600 hover:border-slate-300',
                    )}
                  >
                    {d.correct.includes(o.key) ? <Check className="size-4" /> : o.key}
                  </button>
                  <Input
                    aria-label={`Option ${o.key}`}
                    className="flex-1"
                    value={o.text}
                    onChange={(e) =>
                      set({
                        options: d.options.map((x, j) =>
                          j === i ? { ...x, text: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  {d.options.length > 2 ? (
                    <button
                      type="button"
                      aria-label={`Remove option ${o.key}`}
                      className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                      onClick={() => {
                        const rest = d.options.filter((_, j) => j !== i);
                        const keyed = rest.map((x, j) => ({ ...x, key: OPTION_KEYS[j]! }));
                        set({ options: keyed, correct: [] });
                      }}
                    >
                      <Trash2 className="size-4" />
                    </button>
                  ) : null}
                </div>
              ))}
              {d.options.length < OPTION_KEYS.length ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  icon={Plus}
                  onClick={() =>
                    set({
                      options: [...d.options, { key: OPTION_KEYS[d.options.length]!, text: '' }],
                    })
                  }
                >
                  Add option
                </Button>
              ) : null}
            </div>
          ) : d.type === 'numeric' ? (
            <FormGrid>
              <Input
                label="Answer"
                type="number"
                step="any"
                required
                value={d.numericAnswer}
                onChange={(e) => set({ numericAnswer: e.target.value })}
              />
              <Input
                label="Accept within ±"
                type="number"
                step="any"
                min={0}
                value={d.tolerance}
                onChange={(e) => set({ tolerance: e.target.value })}
              />
            </FormGrid>
          ) : (
            <Alert tone="info">Written answers are marked by the teacher on paper.</Alert>
          )}
          <Textarea
            label="Solution"
            rows={3}
            value={d.solution}
            onChange={(e) => set({ solution: e.target.value })}
            hint="Shown to students after results are out."
          />
          <FormGrid>
            <Input
              label="Tags"
              value={d.tags}
              onChange={(e) => set({ tags: e.target.value })}
              placeholder="jee, previous year"
            />
            <Input
              label="Source"
              value={d.source}
              onChange={(e) => set({ source: e.target.value })}
              placeholder="JEE Main 2024, Shift 1"
            />
          </FormGrid>
          {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        </div>
        <div className="lg:col-span-2">
          <div className="sticky top-0 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
            <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Eye className="size-3.5" /> Preview
            </p>
            {d.text ? (
              <QuestionView
                q={{
                  type: d.type,
                  text: d.text,
                  options: choice ? d.options.filter((o) => o.text.trim()) : [],
                  correct: d.correct,
                  numericAnswer: d.numericAnswer === '' ? null : Number(d.numericAnswer),
                  tolerance: Number(d.tolerance || 0),
                  solution: d.solution || null,
                }}
              />
            ) : (
              <p className="text-sm text-slate-400">Start typing the question to see it here.</p>
            )}
          </div>
        </div>
      </form>
    </Modal>
  );
}
