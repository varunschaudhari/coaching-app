import {
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  QUESTION_TYPE_LABELS,
  QUESTION_TYPES,
  type Difficulty,
  type Page,
  type Question,
  type QuestionType,
} from '@coaching/types';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  BookOpenCheck,
  Copy,
  Eye,
  EyeOff,
  Library,
  Pencil,
  Plus,
  Upload,
  Wand2,
} from 'lucide-react';
import { useState } from 'react';
import {
  DIFFICULTY_TONE,
  examsKey,
  QuestionModal,
  QuestionView,
  useChapters,
} from '../components/exams';
import { QuestionImportModal } from '../components/QuestionImport';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  EmptyState,
  IconButton,
  PageHeader,
  Pagination,
  SearchInput,
  Select,
  Skeleton,
  Toolbar,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { numOrNull, toOptions, useLookups, useSave } from '../lib/hooks';

const PAGE_SIZE = 20;

export function QuestionsPage() {
  const lookups = useLookups();
  const [subjectId, setSubjectId] = useState('');
  const [chapterId, setChapterId] = useState('');
  const [type, setType] = useState<QuestionType | ''>('');
  const [difficulty, setDifficulty] = useState<Difficulty | ''>('');
  const [active, setActive] = useState<'true' | 'false'>('true');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ q?: Question; key: number } | null>(null);
  const [showAnswers, setShowAnswers] = useState(true);
  const [importing, setImporting] = useState(false);
  const chapters = useChapters(numOrNull(subjectId));

  const query = {
    subjectId: subjectId || undefined,
    chapterId: chapterId || undefined,
    type: type || undefined,
    difficulty: difficulty || undefined,
    active,
    q: search || undefined,
    page: String(page),
    pageSize: String(PAGE_SIZE),
  };
  const list = useQuery({
    queryKey: [...examsKey, 'questions', query],
    queryFn: () => api.get<Page<Question>>('/questions', query),
    placeholderData: keepPreviousData,
  });

  const toggle = useSave({
    fn: (q: Question) => api.post(`/questions/${q.id}/active`, { active: !q.active }),
    success: (r) => ((r as Question).active ? 'Question restored.' : 'Question archived.'),
    invalidate: [examsKey],
  });

  const filter = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <>
      <PageHeader
        eyebrow="Exams"
        title="Question bank"
        description="Questions by chapter and topic, ready to drop into online tests. Maths renders as you type."
        actions={
          <>
            <ButtonLink to="/papers" variant="secondary" icon={Wand2}>
              Generate a paper
            </ButtonLink>
            <Button variant="secondary" icon={Upload} onClick={() => setImporting(true)}>
              Import
            </Button>
            <Button icon={Plus} onClick={() => setEditing({ key: Date.now() })}>
              New question
            </Button>
          </>
        }
      />
      <Toolbar>
        <SearchInput
          value={search}
          onChange={(v) => filter(() => setSearch(v))}
          placeholder="Search question text"
        />
        <Select
          aria-label="Subject"
          value={subjectId}
          placeholder="All subjects"
          onChange={(e) =>
            filter(() => {
              setSubjectId(e.target.value);
              setChapterId('');
            })
          }
          options={toOptions(lookups.data?.subjects)}
        />
        <Select
          aria-label="Chapter"
          value={chapterId}
          placeholder="All chapters"
          disabled={!subjectId}
          onChange={(e) => filter(() => setChapterId(e.target.value))}
          options={toOptions(chapters.data?.items)}
        />
        <Select
          aria-label="Type"
          value={type}
          placeholder="Any type"
          onChange={(e) => filter(() => setType(e.target.value as QuestionType | ''))}
          options={QUESTION_TYPES.map((t) => ({ value: t, label: QUESTION_TYPE_LABELS[t] }))}
        />
        <Select
          aria-label="Difficulty"
          value={difficulty}
          placeholder="Any difficulty"
          onChange={(e) => filter(() => setDifficulty(e.target.value as Difficulty | ''))}
          options={DIFFICULTIES.map((d) => ({ value: d, label: DIFFICULTY_LABELS[d] }))}
        />
        <Select
          aria-label="Status"
          value={active}
          onChange={(e) => filter(() => setActive(e.target.value as 'true' | 'false'))}
          options={[
            { value: 'true', label: 'In use' },
            { value: 'false', label: 'Archived' },
          ]}
        />
        <Button
          variant="ghost"
          size="sm"
          icon={showAnswers ? EyeOff : Eye}
          onClick={() => setShowAnswers((v) => !v)}
        >
          {showAnswers ? 'Hide answers' : 'Show answers'}
        </Button>
      </Toolbar>

      {list.isError ? <Alert tone="danger">{errorMessage(list.error)}</Alert> : null}
      {toggle.error ? <Alert tone="danger">{errorMessage(toggle.error)}</Alert> : null}

      {list.isPending ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : !list.data?.items.length ? (
        <Card>
          <EmptyState
            icon={Library}
            title={active === 'true' ? 'No questions here yet' : 'Nothing archived'}
            description="Build the bank once, then reuse questions across tests and years."
            action={
              <Button icon={Plus} onClick={() => setEditing({ key: Date.now() })}>
                Add the first question
              </Button>
            }
          />
        </Card>
      ) : (
        <Card padded={false}>
          <ul className="divide-y divide-slate-100">
            {list.data.items.map((q, i) => (
              <li key={q.id} className="group px-5 py-4 sm:px-6">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <span className="tabular text-xs font-semibold text-slate-400">
                    Q{(page - 1) * PAGE_SIZE + i + 1}
                  </span>
                  <Badge tone="brand">{q.subjectName}</Badge>
                  {q.chapterName ? <Badge>{q.chapterName}</Badge> : null}
                  {q.topicName ? <Badge>{q.topicName}</Badge> : null}
                  <Badge tone="info">{QUESTION_TYPE_LABELS[q.type]}</Badge>
                  <Badge tone={DIFFICULTY_TONE[q.difficulty]} dot>
                    {DIFFICULTY_LABELS[q.difficulty]}
                  </Badge>
                  <span className="tabular text-xs text-slate-500">
                    +{q.marks}
                    {q.negative ? ` / −${q.negative}` : ''}
                  </span>
                  {q.usedIn ? (
                    <span className="flex items-center gap-1 text-xs text-slate-500">
                      <BookOpenCheck className="size-3.5" /> in {q.usedIn}{' '}
                      {q.usedIn === 1 ? 'test' : 'tests'}
                    </span>
                  ) : null}
                  <div className="ml-auto flex gap-1 opacity-70 transition group-hover:opacity-100">
                    <IconButton
                      icon={Pencil}
                      label="Edit question"
                      onClick={() => setEditing({ q, key: q.id })}
                    />
                    <IconButton
                      icon={Copy}
                      label="Duplicate question"
                      onClick={() => setEditing({ q: { ...q, id: 0, usedIn: 0 }, key: Date.now() })}
                    />
                    <IconButton
                      icon={q.active ? EyeOff : Eye}
                      label={q.active ? 'Archive question' : 'Restore question'}
                      onClick={() => toggle.mutate(q)}
                    />
                  </div>
                </div>
                <QuestionView q={q} showAnswer={showAnswers} />
                {q.tags.length || q.source ? (
                  <p className="mt-3 text-xs text-slate-400">
                    {q.source}
                    {q.source && q.tags.length ? ' · ' : ''}
                    {q.tags.map((t) => `#${t}`).join(' ')}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
          <Pagination page={page} pageSize={PAGE_SIZE} total={list.data.total} onPage={setPage} />
        </Card>
      )}

      {editing ? (
        <QuestionModal
          key={editing.key}
          open
          onClose={() => setEditing(null)}
          question={editing.q?.id ? editing.q : undefined}
          template={editing.q && !editing.q.id ? editing.q : undefined}
          defaultSubjectId={numOrNull(subjectId) ?? undefined}
        />
      ) : null}
      {importing ? <QuestionImportModal onClose={() => setImporting(false)} /> : null}
    </>
  );
}
