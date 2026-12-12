import {
  DIFFICULTY_LABELS,
  QUESTION_TYPES,
  QUESTION_TYPE_LABELS,
  type Difficulty,
  type GeneratedPaper,
  type PaperBlueprint,
  type QuestionSource,
  type QuestionType,
} from '@coaching/types';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Award,
  FileQuestion,
  Gauge,
  Plus,
  Printer,
  RefreshCw,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { DIFFICULTY_TONE, QuestionView, useChapters } from '../components/exams';
import { TestModal } from '../components/TestForm';
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Select,
  StatCard,
  Toggle,
  cn,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { toOptions, useLookups } from '../lib/hooks';
import { PAPER_DRAFT_KEY, type PaperDraft } from './PaperPrintPage';

interface RuleDraft {
  key: number;
  subjectId: string;
  chapterIds: number[];
  count: string;
  types: QuestionType[];
  easy: string;
  medium: string;
  hard: string;
}

const newRule = (): RuleDraft => ({
  key: Date.now() + Math.random(),
  subjectId: '',
  chapterIds: [],
  count: '25',
  types: [],
  easy: '30',
  medium: '50',
  hard: '20',
});

const PRESETS: Array<{ label: string; mix: [number, number, number] }> = [
  { label: 'Balanced', mix: [30, 50, 20] },
  { label: 'Revision', mix: [60, 30, 10] },
  { label: 'Advanced', mix: [10, 40, 50] },
];

function RuleCard({
  rule,
  index,
  onChange,
  onRemove,
}: {
  rule: RuleDraft;
  index: number;
  onChange: (r: Partial<RuleDraft>) => void;
  onRemove?: () => void;
}) {
  const lookups = useLookups();
  const chapters = useChapters(rule.subjectId ? Number(rule.subjectId) : null);
  const toggleChapter = (id: number) =>
    onChange({
      chapterIds: rule.chapterIds.includes(id)
        ? rule.chapterIds.filter((c) => c !== id)
        : [...rule.chapterIds, id],
    });
  const toggleType = (t: QuestionType) =>
    onChange({
      types: rule.types.includes(t) ? rule.types.filter((x) => x !== t) : [...rule.types, t],
    });

  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Section {index + 1}
        </p>
        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Remove section"
          >
            <Trash2 className="size-4" />
          </button>
        ) : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
        <Select
          label="Subject"
          placeholder="Pick a subject"
          value={rule.subjectId}
          onChange={(e) => onChange({ subjectId: e.target.value, chapterIds: [] })}
          options={toOptions(lookups.data?.subjects)}
        />
        <Input
          label="Questions"
          type="number"
          min={1}
          max={200}
          value={rule.count}
          onChange={(e) => onChange({ count: e.target.value })}
        />
      </div>
      {rule.subjectId ? (
        <div className="mt-3">
          <p className="mb-1.5 text-sm font-medium text-slate-700">
            Chapters <span className="font-normal text-slate-400">(none picked means all)</span>
          </p>
          <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
            {chapters.data?.items.map((c) => {
              const on = rule.chapterIds.includes(c.id);
              return (
                <button
                  type="button"
                  key={c.id}
                  onClick={() => toggleChapter(c.id)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs transition',
                    on
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300',
                  )}
                >
                  {c.name}
                </button>
              );
            })}
            {chapters.data && !chapters.data.items.length ? (
              <p className="text-xs text-slate-400">No chapters set up for this subject.</p>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="mt-3">
        <div className="mb-1.5 flex items-center justify-between">
          <p className="text-sm font-medium text-slate-700">Difficulty mix (%)</p>
          <div className="flex gap-1">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() =>
                  onChange({
                    easy: String(p.mix[0]),
                    medium: String(p.mix[1]),
                    hard: String(p.mix[2]),
                  })
                }
                className="rounded-md px-2 py-0.5 text-xs text-brand-700 hover:bg-brand-50"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(['easy', 'medium', 'hard'] as Difficulty[]).map((d) => (
            <Input
              key={d}
              aria-label={DIFFICULTY_LABELS[d]}
              prefix={DIFFICULTY_LABELS[d]}
              type="number"
              min={0}
              max={100}
              value={rule[d]}
              onChange={(e) => onChange({ [d]: e.target.value })}
            />
          ))}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {QUESTION_TYPES.map((t) => {
          const on = rule.types.includes(t);
          return (
            <button
              type="button"
              key={t}
              onClick={() => toggleType(t)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs transition',
                on
                  ? 'border-slate-800 bg-slate-800 text-white'
                  : 'border-slate-200 text-slate-600 hover:border-slate-300',
              )}
            >
              {QUESTION_TYPE_LABELS[t]}
            </button>
          );
        })}
        <span className="self-center text-xs text-slate-400">
          {rule.types.length ? '' : 'All question types'}
        </span>
      </div>
    </div>
  );
}

export function PapersPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('Weekly test');
  const [duration, setDuration] = useState('180');
  const [rules, setRules] = useState<RuleDraft[]>([newRule()]);
  const [avoidDays, setAvoidDays] = useState('60');
  const [source, setSource] = useState('');
  const [pyqOnly, setPyqOnly] = useState(false);
  const [answers, setAnswers] = useState(false);
  const [saving, setSaving] = useState(false);
  const sources = useQuery({
    queryKey: ['exams', 'sources'],
    queryFn: () => api.get<{ items: QuestionSource[] }>('/questions/sources'),
  });

  const generate = useMutation({
    mutationFn: (seed?: number) => {
      const body: PaperBlueprint = {
        rules: rules
          .filter((r) => r.subjectId)
          .map((r) => ({
            subjectId: Number(r.subjectId),
            chapterIds: r.chapterIds,
            count: Number(r.count) || 1,
            types: r.types,
            mix: {
              easy: Number(r.easy) || 0,
              medium: Number(r.medium) || 0,
              hard: Number(r.hard) || 0,
            },
          })),
        avoidUsedDays: Number(avoidDays) || 0,
        source: source || undefined,
        previousYearOnly: pyqOnly,
        seed,
      };
      return api.post<GeneratedPaper>('/papers/generate', body);
    },
    onSuccess: () => setRemoved([]),
  });
  const [removed, setRemoved] = useState<number[]>([]);
  const paper = generate.data;
  const shown = paper ? paper.questions.filter((q) => !removed.includes(q.id)) : [];
  const totalMarks = shown.reduce((n, q) => n + q.marks, 0);
  const update = (key: number, change: Partial<RuleDraft>) =>
    setRules((rs) => rs.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const print = () => {
    if (!paper) return;
    const draft: PaperDraft = {
      title,
      durationMinutes: Number(duration) || 180,
      questions: shown,
    };
    sessionStorage.setItem(PAPER_DRAFT_KEY, JSON.stringify(draft));
    navigate(`/print/paper${answers ? '?answers=1' : ''}`);
  };
  const counts = paper
    ? (['easy', 'medium', 'hard'] as Difficulty[]).map(
        (d) => shown.filter((q) => q.difficulty === d).length,
      )
    : [0, 0, 0];

  return (
    <>
      <PageHeader
        eyebrow="Exams"
        title="Paper generator"
        description="Set the subjects, chapters, number of questions and difficulty. The bank fills the paper, leaving out questions used in recent tests. Print it, or turn it into an online test."
      />
      <div className="grid gap-6 lg:grid-cols-[26rem_1fr]">
        <div className="space-y-4">
          <Card title="Blueprint">
            <div className="space-y-4">
              <Input label="Paper title" value={title} onChange={(e) => setTitle(e.target.value)} />
              <Input
                label="Duration (minutes)"
                type="number"
                min={5}
                max={600}
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                className="max-w-[10rem]"
              />
              {rules.map((r, i) => (
                <RuleCard
                  key={r.key}
                  rule={r}
                  index={i}
                  onChange={(c) => update(r.key, c)}
                  onRemove={
                    rules.length > 1
                      ? () => setRules((rs) => rs.filter((x) => x.key !== r.key))
                      : undefined
                  }
                />
              ))}
              {rules.length < 10 ? (
                <Button
                  variant="secondary"
                  icon={Plus}
                  onClick={() => setRules((rs) => [...rs, newRule()])}
                  className="w-full"
                >
                  Add a subject
                </Button>
              ) : null}
            </div>
          </Card>
          <Card title="Which questions">
            <div className="space-y-4">
              <Input
                label="Leave out questions used in the last (days)"
                hint="0 allows any question."
                type="number"
                min={0}
                max={730}
                value={avoidDays}
                onChange={(e) => setAvoidDays(e.target.value)}
                className="max-w-[10rem]"
              />
              <Select
                label="Source"
                placeholder="Any source"
                value={source}
                onChange={(e) => setSource(e.target.value)}
                options={(sources.data?.items ?? []).map((s) => ({
                  value: s.source,
                  label: `${s.source} (${s.count})`,
                }))}
              />
              <Toggle
                checked={pyqOnly}
                onChange={setPyqOnly}
                label="Previous-year questions only"
                description="Questions with a source, such as “JEE Main 2023”."
              />
            </div>
          </Card>
          <Button
            icon={Wand2}
            className="w-full"
            size="lg"
            loading={generate.isPending}
            disabled={!rules.some((r) => r.subjectId)}
            onClick={() => generate.mutate(undefined)}
          >
            Generate paper
          </Button>
        </div>

        <div className="min-w-0 space-y-4">
          {generate.isError ? <Alert tone="danger">{errorMessage(generate.error)}</Alert> : null}
          {!paper ? (
            <Card>
              <EmptyState
                icon={Sparkles}
                title="Your paper appears here"
                description="Pick a subject and press Generate. You can shuffle for a fresh set, take out any question, then print it or make it an online test."
              />
            </Card>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard label="Questions" value={shown.length} icon={FileQuestion} tone="brand" />
                <StatCard label="Maximum marks" value={totalMarks} icon={Award} tone="success" />
                <StatCard
                  label="Easy · medium · hard"
                  icon={Gauge}
                  value={counts.join(' · ')}
                  tone="violet"
                />
              </div>
              {paper.shortfalls.map((s) => (
                <Alert key={s.subjectId} tone="warning">
                  {s.subjectName}: the bank has {s.found} of the {s.wanted} questions asked for with
                  these settings. Add more questions, pick more chapters, or allow recently used
                  ones.
                </Alert>
              ))}
              <Card padded={false}>
                <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-5 py-3">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={RefreshCw}
                    loading={generate.isPending}
                    onClick={() => generate.mutate(Math.floor(Math.random() * 2 ** 31))}
                  >
                    Shuffle again
                  </Button>
                  <div className="ml-auto flex flex-wrap items-center gap-3">
                    <Toggle checked={answers} onChange={setAnswers} label="With answer key" />
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Printer}
                      onClick={print}
                      disabled={!shown.length}
                    >
                      Print
                    </Button>
                    <Button
                      size="sm"
                      icon={Plus}
                      onClick={() => setSaving(true)}
                      disabled={!shown.length || shown.some((q) => q.type === 'subjective')}
                    >
                      Make an online test
                    </Button>
                  </div>
                </div>
                <ol className="divide-y divide-slate-100">
                  {shown.map((q, i) => (
                    <li key={q.id} className="group flex gap-4 px-5 py-4">
                      <span className="w-6 shrink-0 pt-0.5 text-sm font-semibold text-slate-400">
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="mb-2 flex flex-wrap items-center gap-1.5">
                          <Badge tone="neutral">{q.subjectName}</Badge>
                          {q.chapterName ? <Badge tone="neutral">{q.chapterName}</Badge> : null}
                          <Badge tone={DIFFICULTY_TONE[q.difficulty]}>
                            {DIFFICULTY_LABELS[q.difficulty]}
                          </Badge>
                          {q.source ? <Badge tone="info">{q.source}</Badge> : null}
                          <span className="ml-auto text-xs text-slate-400">
                            +{q.marks}
                            {q.negative ? ` / −${q.negative}` : ''}
                          </span>
                        </div>
                        <QuestionView q={q} showAnswer={answers} compact />
                      </div>
                      <button
                        type="button"
                        aria-label="Take this question out"
                        onClick={() => setRemoved((r) => [...r, q.id])}
                        className="h-fit rounded-md p-1 text-slate-300 opacity-0 transition group-hover:opacity-100 hover:bg-slate-100 hover:text-slate-600"
                      >
                        <X className="size-4" />
                      </button>
                    </li>
                  ))}
                </ol>
              </Card>
              {shown.some((q) => q.type === 'subjective') ? (
                <p className="text-xs text-slate-500">
                  Online tests take objective questions only, so this paper can be printed but not
                  made an online test while it has written-answer questions.
                </p>
              ) : null}
            </>
          )}
        </div>
      </div>
      {saving && paper ? (
        <TestModal
          open
          onClose={() => setSaving(false)}
          initialQuestions={shown}
          initialName={title}
          onSaved={(t) => navigate(`/tests/${t.id}`)}
        />
      ) : null}
    </>
  );
}
