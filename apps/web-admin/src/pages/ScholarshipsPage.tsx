import {
  addGst,
  formatRupees,
  SCHOLARSHIP_MODE_LABELS,
  SCHOLARSHIP_STATUS_LABELS,
  SLAB_BASIS_LABELS,
  SLAB_BASES,
  slabLabel,
  slugify,
  type AddCandidateBody,
  type AddedCandidate,
  type Candidate,
  type CandidateStage,
  type Question,
  type Scholarship,
  type ScholarshipBody,
  type ScholarshipDetail,
  type ScholarshipMode,
  type ScholarshipStatus,
  type SlabBasis,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  Award,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  GraduationCap,
  IndianRupee,
  KeyRound,
  Megaphone,
  Pencil,
  Plus,
  Trash2,
  Trophy,
  Undo2,
  UserPlus,
  UsersRound,
  X,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { MathText } from '../components/MathText';
import { BankPicker } from '../components/TestForm';
import {
  Alert,
  Badge,
  Button,
  ButtonLink,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  DescriptionList,
  Drawer,
  EmptyState,
  FormGrid,
  IconButton,
  Input,
  Modal,
  PageHeader,
  ProgressBar,
  SearchInput,
  Select,
  Skeleton,
  StatCard,
  Tabs,
  Textarea,
  Toolbar,
  cn,
  type Column,
  type Tone,
} from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, formatDateTime, formatTime, percent, todayIst } from '../lib/format';
import { useLookups, useSave } from '../lib/hooks';
import { useCan } from '../lib/session';

const key = ['scholarships'] as const;

const STATUS_TONE: Record<ScholarshipStatus, Tone> = {
  draft: 'neutral',
  open: 'success',
  results: 'brand',
};

const STAGE: Record<CandidateStage, { label: string; tone: Tone }> = {
  payment_due: { label: 'Fee due', tone: 'warning' },
  ready: { label: 'Registered', tone: 'info' },
  in_progress: { label: 'Writing', tone: 'brand' },
  submitted: { label: 'Done', tone: 'success' },
  absent: { label: 'Absent', tone: 'neutral' },
  result: { label: 'Result out', tone: 'brand' },
};

const CLASS_CHOICES = [
  'Class 5',
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
  'Dropper',
];

export const publicLink = (slug: string) => `${window.location.origin}/scholarship/${slug}`;

function copyLink(slug: string) {
  void navigator.clipboard
    .writeText(publicLink(slug))
    .then(() => toast.success('Link copied. Share it on WhatsApp or your website.'));
}

function StatusBadge({ status }: { status: ScholarshipStatus }) {
  return (
    <Badge tone={STATUS_TONE[status]} dot>
      {SCHOLARSHIP_STATUS_LABELS[status]}
    </Badge>
  );
}

// ---------------- The list ----------------

export function ScholarshipsPage() {
  const canSetUp = useCan('fees.manage');
  const [editing, setEditing] = useState<ScholarshipDetail | 'new' | null>(null);
  const list = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ items: Scholarship[] }>('/scholarships'),
  });
  const items = list.data?.items ?? [];
  const totals = items.reduce(
    (acc, s) => ({
      registered: acc.registered + s.counts.registered,
      appeared: acc.appeared + s.counts.appeared,
      awarded: acc.awarded + s.counts.awarded,
      admitted: acc.admitted + s.counts.admitted,
    }),
    { registered: 0, appeared: 0, awarded: 0, admitted: 0 },
  );

  return (
    <div>
      <PageHeader
        eyebrow="Admissions"
        title="Scholarship tests"
        description="A public page where new students register with a parent's phone, take a test, and earn a discount on the course fee. Every candidate becomes an enquiry."
        actions={
          canSetUp ? (
            <Button icon={Plus} onClick={() => setEditing('new')}>
              New scholarship test
            </Button>
          ) : null
        }
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Registered" value={totals.registered} icon={UsersRound} tone="brand" />
        <StatCard label="Took the test" value={totals.appeared} icon={ClipboardCheck} tone="info" />
        <StatCard label="Won a scholarship" value={totals.awarded} icon={Trophy} tone="warning" />
        <StatCard
          label="Joined"
          value={totals.admitted}
          icon={GraduationCap}
          tone="success"
          hint={
            totals.awarded
              ? `${percent(totals.admitted, totals.awarded)}% of winners`
              : 'After results'
          }
        />
      </div>

      {list.isPending ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      ) : list.error ? (
        <Alert tone="danger">{errorMessage(list.error)}</Alert>
      ) : !items.length ? (
        <Card>
          <EmptyState
            icon={Award}
            title="No scholarship tests yet"
            description="Set one up to bring in new students: pick questions from the bank, set discount slabs, and share the page."
            action={
              canSetUp ? (
                <Button icon={Plus} onClick={() => setEditing('new')}>
                  New scholarship test
                </Button>
              ) : null
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {items.map((s) => (
            <ScholarshipCard key={s.id} s={s} />
          ))}
        </div>
      )}

      {editing ? (
        <ScholarshipDrawer
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function ScholarshipCard({ s }: { s: Scholarship }) {
  const best = s.slabs.reduce((m, x) => Math.max(m, x.percentOff), 0);
  return (
    <Link
      to={`/scholarships/${s.id}`}
      className="group block rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-pop"
    >
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <StatusBadge status={s.status} />
            <Badge>{SCHOLARSHIP_MODE_LABELS[s.mode]}</Badge>
          </div>
          <h3 className="truncate text-lg font-semibold text-slate-900 group-hover:text-brand-700">
            {s.name}
          </h3>
          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-slate-500">
            <CalendarDays className="size-4" />
            {formatDate(s.testDate)} at {formatTime(s.startTime)}
            {s.mode === 'online' ? ` to ${formatTime(s.endTime)}` : ''}
          </p>
        </div>
        {best ? (
          <div className="shrink-0 rounded-xl bg-gradient-to-br from-amber-50 to-amber-100 px-3 py-2 text-center ring-1 ring-amber-200/70">
            <p className="text-xl font-bold text-amber-700">{best}%</p>
            <p className="text-[11px] font-medium text-amber-700/80">up to off</p>
          </div>
        ) : null}
      </div>
      <div className="grid grid-cols-4 gap-2 border-t border-slate-100 pt-3 text-center">
        {(
          [
            ['Registered', s.counts.registered],
            ['Paid', s.feePaise ? s.counts.paid : '—'],
            ['Appeared', s.counts.appeared],
            ['Joined', s.counts.admitted],
          ] as const
        ).map(([label, value]) => (
          <div key={label}>
            <p className="tabular text-lg font-semibold text-slate-900">{value}</p>
            <p className="text-xs text-slate-500">{label}</p>
          </div>
        ))}
      </div>
      <p className="mt-3 text-xs text-slate-500">
        {s.feePaise ? `Fee ${formatRupees(s.feeTotal)} with GST` : 'Free to take'} ·{' '}
        {s.questionCount ? `${s.questionCount} questions, ` : ''}
        {s.maxMarks} marks · registration closes {formatDate(s.registrationCloses, true)}
      </p>
    </Link>
  );
}

// ---------------- Set-up form ----------------

interface SlabDraft {
  basis: SlabBasis;
  threshold: string;
  percentOff: string;
}

interface PickedQuestion {
  questionId: number;
  subjectName: string;
  text: string;
  marks: number;
  negative: number;
}

function ScholarshipDrawer({
  initial,
  onClose,
}: {
  initial: ScholarshipDetail | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const lookups = useLookups();
  const [name, setName] = useState(initial?.name ?? '');
  const [slug, setSlug] = useState(initial?.slug ?? '');
  const [slugTouched, setSlugTouched] = useState(!!initial);
  const [description, setDescription] = useState(initial?.description ?? '');
  const [mode, setMode] = useState<ScholarshipMode>(initial?.mode ?? 'online');
  const [classLevels, setClassLevels] = useState<string[]>(initial?.classLevels ?? []);
  const [courseIds, setCourseIds] = useState<number[]>(initial?.courseIds ?? []);
  const [centreIds, setCentreIds] = useState<number[]>(initial?.centres.map((c) => c.id) ?? []);
  const [testDate, setTestDate] = useState(initial?.testDate ?? '');
  const [startTime, setStartTime] = useState(initial?.startTime ?? '10:00');
  const [endTime, setEndTime] = useState(initial?.endTime ?? '');
  const [duration, setDuration] = useState(String(initial?.durationMinutes ?? 60));
  const [closes, setCloses] = useState(initial?.registrationCloses ?? '');
  const [fee, setFee] = useState(initial ? String(initial.feePaise / 100) : '0');
  const [instructions, setInstructions] = useState(initial?.instructions ?? '');
  const [maxMarks, setMaxMarks] = useState(
    initial && !initial.questionCount ? String(initial.maxMarks) : '',
  );
  const [validUntil, setValidUntil] = useState(initial?.discountValidUntil ?? '');
  const [questions, setQuestions] = useState<PickedQuestion[]>(
    initial?.questions.map((q) => ({
      questionId: q.questionId,
      subjectName: q.subjectName,
      text: q.text,
      marks: q.marks,
      negative: q.negative,
    })) ?? [],
  );
  const [slabs, setSlabs] = useState<SlabDraft[]>(
    initial?.slabs.map((s) => ({
      basis: s.basis,
      threshold: String(s.threshold),
      percentOff: String(s.percentOff),
    })) ?? [
      { basis: 'rank', threshold: '1', percentOff: '50' },
      { basis: 'top_percent', threshold: '10', percentOff: '25' },
      { basis: 'score_percent', threshold: '60', percentOff: '10' },
    ],
  );
  const locked = !!initial && initial.counts.appeared > 0;

  const feePaise = Math.round(Number(fee || 0) * 100);
  const total = questions.reduce((sum, q) => sum + q.marks, 0);

  const save = useSave({
    fn: (body: ScholarshipBody) =>
      initial
        ? api.put<ScholarshipDetail>(`/scholarships/${initial.id}`, body)
        : api.post<ScholarshipDetail>('/scholarships', body),
    success: initial ? 'Scholarship test saved' : 'Scholarship test created',
    invalidate: [key],
    onDone: (s) => {
      onClose();
      if (!initial) void navigate(`/scholarships/${s.id}`);
    },
  });

  const toggle = <T,>(list: T[], item: T) =>
    list.includes(item) ? list.filter((x) => x !== item) : [...list, item];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      name,
      slug: slug || undefined,
      description: description || null,
      mode,
      classLevels,
      courseIds,
      centreIds,
      testDate,
      startTime,
      endTime: mode === 'online' ? endTime || null : null,
      durationMinutes: Number(duration),
      registrationCloses: closes,
      feePaise,
      instructions: instructions || null,
      questions: questions.map((q) => ({
        questionId: q.questionId,
        marks: q.marks,
        negative: q.negative,
      })),
      maxMarks: questions.length ? null : maxMarks ? Number(maxMarks) : null,
      slabs: slabs
        .filter((s) => s.threshold && s.percentOff)
        .map((s) => ({
          basis: s.basis,
          threshold: Number(s.threshold),
          percentOff: Number(s.percentOff),
        })),
      discountValidUntil: validUntil || null,
    });
  };

  const addQuestion = (q: Question) =>
    setQuestions((list) => [
      ...list,
      {
        questionId: q.id,
        subjectName: q.subjectName,
        text: q.text,
        marks: Number(q.marks),
        negative: Number(q.negative),
      },
    ]);

  return (
    <Drawer
      open
      onClose={onClose}
      width="xl"
      title={initial ? `Edit ${initial.name}` : 'New scholarship test'}
      description="It stays a draft until you open registration."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="scholarship-form" loading={save.isPending}>
            {initial ? 'Save changes' : 'Create test'}
          </Button>
        </>
      }
    >
      <form id="scholarship-form" onSubmit={submit} className="space-y-6">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        {locked ? (
          <Alert tone="warning">
            Candidates have already taken this test, so its questions can't change.
          </Alert>
        ) : null}

        <section className="space-y-4">
          <FormGrid>
            <Input
              label="Name"
              required
              value={name}
              maxLength={160}
              placeholder="Talent Hunt 2027"
              onChange={(e) => {
                setName(e.target.value);
                if (!slugTouched) setSlug(slugify(e.target.value));
              }}
              autoFocus
            />
            <Input
              label="Page address"
              value={slug}
              onChange={(e) => {
                setSlug(e.target.value.toLowerCase());
                setSlugTouched(true);
              }}
              hint={slug ? `…/scholarship/${slug}` : 'Made from the name'}
            />
          </FormGrid>
          <Textarea
            label="About the test"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Who can take it and what they can win. Shown at the top of the page."
          />
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">How it is taken</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {(['online', 'centre'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={cn(
                    'rounded-xl border p-3 text-left text-sm transition',
                    mode === m
                      ? 'border-brand-400 bg-brand-50 ring-4 ring-brand-500/10'
                      : 'border-slate-200 hover:border-slate-300',
                  )}
                >
                  <p className="font-medium text-slate-900">{SCHOLARSHIP_MODE_LABELS[m]}</p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {m === 'online'
                      ? 'Children log in with the parent phone and write it in a time window. Marked instantly.'
                      : 'Children come to a centre. You enter the marks here afterwards.'}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">When</h3>
          <FormGrid cols={3}>
            <Input
              label="Test day"
              type="date"
              required
              min={todayIst()}
              value={testDate}
              onChange={(e) => setTestDate(e.target.value)}
            />
            <Input
              label={mode === 'online' ? 'Opens at' : 'Starts at'}
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            />
            {mode === 'online' ? (
              <Input
                label="Last start at"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                hint="Leave empty for a fixed start"
              />
            ) : (
              <Input
                label="Duration (minutes)"
                type="number"
                min={10}
                max={300}
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            )}
          </FormGrid>
          <FormGrid cols={3}>
            {mode === 'online' ? (
              <Input
                label="Duration (minutes)"
                type="number"
                min={10}
                max={300}
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
              />
            ) : null}
            <Input
              label="Registration closes"
              type="date"
              required
              max={testDate || undefined}
              value={closes}
              onChange={(e) => setCloses(e.target.value)}
            />
            <Input
              label="Discount valid until"
              type="date"
              min={testDate || undefined}
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              hint="Last day to join with it"
            />
          </FormGrid>
        </section>

        <section className="space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">Who can take it</h3>
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">Classes</p>
            <div className="flex flex-wrap gap-2">
              {CLASS_CHOICES.map((c) => (
                <Chip
                  key={c}
                  on={classLevels.includes(c)}
                  onClick={() => setClassLevels(toggle(classLevels, c))}
                >
                  {c}
                </Chip>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">None picked means any class.</p>
          </div>
          <div>
            <p className="mb-1.5 text-sm font-medium text-slate-700">Courses the discount is for</p>
            <div className="flex flex-wrap gap-2">
              {(lookups.data?.courses ?? []).map((c) => (
                <Chip
                  key={c.id}
                  on={courseIds.includes(c.id)}
                  onClick={() => setCourseIds(toggle(courseIds, c.id))}
                >
                  {c.name}
                </Chip>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">None picked means any course.</p>
          </div>
          {mode === 'centre' ? (
            <div>
              <p className="mb-1.5 text-sm font-medium text-slate-700">
                Centres<span className="ml-0.5 text-red-500">*</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {(lookups.data?.centres ?? []).map((c) => (
                  <Chip
                    key={c.id}
                    on={centreIds.includes(c.id)}
                    onClick={() => setCentreIds(toggle(centreIds, c.id))}
                  >
                    {c.name}
                  </Chip>
                ))}
              </div>
            </div>
          ) : null}
          <Input
            label="Test fee (₹, before GST)"
            type="number"
            min={0}
            step="1"
            value={fee}
            onChange={(e) => setFee(e.target.value)}
            hint={
              feePaise
                ? `Parents pay ${formatRupees(addGst(feePaise, 18).total)} with 18% GST`
                : 'Free to take'
            }
          />
        </section>

        <section className="space-y-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-900">The paper</h3>
            {questions.length ? (
              <span className="text-sm text-slate-500">
                {questions.length} questions · {total} marks
              </span>
            ) : null}
          </div>
          {questions.length ? (
            <ol className="space-y-2">
              {questions.map((q, i) => (
                <li
                  key={q.questionId}
                  className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm"
                >
                  <span className="tabular mt-0.5 w-6 text-slate-400">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <Badge tone="brand" className="mb-1">
                      {q.subjectName}
                    </Badge>
                    <MathText text={q.text} className="line-clamp-2 text-slate-700" />
                  </div>
                  <input
                    aria-label="Marks"
                    type="number"
                    min={0}
                    step="0.5"
                    disabled={locked}
                    value={q.marks}
                    onChange={(e) =>
                      setQuestions((list) =>
                        list.map((x, j) => (j === i ? { ...x, marks: Number(e.target.value) } : x)),
                      )
                    }
                    className="w-16 rounded-md border border-slate-200 px-2 py-1 text-right"
                  />
                  <input
                    aria-label="Negative marks"
                    type="number"
                    min={0}
                    step="0.25"
                    disabled={locked}
                    value={q.negative}
                    onChange={(e) =>
                      setQuestions((list) =>
                        list.map((x, j) =>
                          j === i ? { ...x, negative: Number(e.target.value) } : x,
                        ),
                      )
                    }
                    className="w-16 rounded-md border border-slate-200 px-2 py-1 text-right text-red-600"
                  />
                  <button
                    type="button"
                    aria-label="Remove question"
                    disabled={locked}
                    className="mt-0.5 text-slate-400 hover:text-red-600"
                    onClick={() => setQuestions((list) => list.filter((_, j) => j !== i))}
                  >
                    <X className="size-4" />
                  </button>
                </li>
              ))}
            </ol>
          ) : mode === 'centre' ? (
            <Input
              label="Maximum marks"
              type="number"
              min={1}
              value={maxMarks}
              onChange={(e) => setMaxMarks(e.target.value)}
              hint="For a paper you set outside the app. Or add questions from the bank below to print it."
            />
          ) : (
            <Alert tone="info">
              Add questions from the bank. Each one shows its marks and negative marks.
            </Alert>
          )}
          {!locked ? (
            <BankPicker pickedIds={questions.map((q) => q.questionId)} onAdd={addQuestion} />
          ) : null}
          <Textarea
            label="Instructions for children"
            rows={3}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            placeholder="Keep a pen and rough paper ready. The test closes by itself when time is up."
          />
        </section>

        <section className="space-y-3">
          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Discount slabs</h3>
            <span className="text-xs text-slate-500">The best slab a child reaches applies</span>
          </div>
          {slabs.map((s, i) => (
            <div key={i} className="flex flex-wrap items-end gap-2 rounded-xl bg-slate-50 p-3">
              <Select
                label="Earned by"
                className="min-w-44 flex-1"
                value={s.basis}
                onChange={(e) =>
                  setSlabs((l) =>
                    l.map((x, j) => (j === i ? { ...x, basis: e.target.value as SlabBasis } : x)),
                  )
                }
                options={SLAB_BASES.map((b) => ({ value: b, label: SLAB_BASIS_LABELS[b] }))}
              />
              <Input
                label={s.basis === 'rank' ? 'Rank' : '%'}
                type="number"
                min={1}
                className="w-24"
                value={s.threshold}
                onChange={(e) =>
                  setSlabs((l) =>
                    l.map((x, j) => (j === i ? { ...x, threshold: e.target.value } : x)),
                  )
                }
              />
              <Input
                label="% off fee"
                type="number"
                min={1}
                max={100}
                className="w-24"
                value={s.percentOff}
                onChange={(e) =>
                  setSlabs((l) =>
                    l.map((x, j) => (j === i ? { ...x, percentOff: e.target.value } : x)),
                  )
                }
              />
              <p className="mb-2.5 min-w-28 text-xs text-slate-500">
                {s.threshold && s.percentOff
                  ? `${slabLabel({ basis: s.basis, threshold: Number(s.threshold), percentOff: 1 })}: ${s.percentOff}% off`
                  : ''}
              </p>
              <button
                type="button"
                aria-label="Remove slab"
                className="mb-2.5 text-slate-400 hover:text-red-600"
                onClick={() => setSlabs((l) => l.filter((_, j) => j !== i))}
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          {slabs.length < 10 ? (
            <Button
              type="button"
              variant="subtle"
              size="sm"
              icon={Plus}
              onClick={() =>
                setSlabs((l) => [...l, { basis: 'score_percent', threshold: '', percentOff: '' }])
              }
            >
              Add slab
            </Button>
          ) : null}
        </section>
      </form>
    </Drawer>
  );
}

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={cn(
        'rounded-full border px-3 py-1 text-sm transition',
        on
          ? 'border-brand-500 bg-brand-600 text-white shadow-sm'
          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300',
      )}
    >
      {children}
    </button>
  );
}

// ---------------- One test ----------------

type Tab = 'candidates' | 'marks' | 'results';

interface Results {
  status: ScholarshipStatus;
  registered: number;
  appeared: number;
  waiting: number;
  maxMarks: number;
  average: number | null;
  highest: number | null;
  slabs: Array<{ label: string; percentOff: number; count: number }>;
  rows: Array<{
    candidateId: number;
    rollNo: string;
    studentName: string;
    classLevel: string | null;
    score: number;
    scorePercent: number;
    rank: number;
    percentile: number;
    percentOff: number | null;
    slabLabel: string | null;
  }>;
}

export function ScholarshipPage() {
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const canSetUp = useCan('fees.manage');
  const [tab, setTab] = useState<Tab>('candidates');
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<'delete' | 'publish' | 'unpublish' | null>(null);
  const detail = useQuery({
    queryKey: [...key, id],
    queryFn: () => api.get<ScholarshipDetail>(`/scholarships/${id}`),
  });

  const status = useSave({
    fn: (next: 'open' | 'draft') => api.post(`/scholarships/${id}/status`, { status: next }),
    success: (r) =>
      (r as Scholarship).status === 'open' ? 'Registration is open' : 'Back to draft',
    invalidate: [key],
  });
  const publish = useSave({
    fn: () => api.post(`/scholarships/${id}/publish`),
    success: 'Results published. Parents are being told.',
    invalidate: [key],
    onDone: () => setConfirm(null),
  });
  const unpublish = useSave({
    fn: () => api.post(`/scholarships/${id}/unpublish`),
    success: 'Results taken back',
    invalidate: [key],
    onDone: () => setConfirm(null),
  });
  const remove = useSave({
    fn: () => api.del(`/scholarships/${id}`),
    success: 'Scholarship test deleted',
    invalidate: [key],
    onDone: () => void navigate('/scholarships'),
  });

  if (detail.isPending) return <Skeleton className="h-96" />;
  if (detail.error) return <Alert tone="danger">{errorMessage(detail.error)}</Alert>;
  const s = detail.data;
  const tabs: Array<{ value: Tab; label: string; count?: number }> = [
    { value: 'candidates', label: 'Candidates', count: s.counts.registered },
    ...(s.mode === 'centre' && s.status !== 'results'
      ? [{ value: 'marks' as const, label: 'Enter marks' }]
      : []),
    { value: 'results', label: s.status === 'results' ? 'Results' : 'Results preview' },
  ];

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link to="/scholarships" className="hover:text-brand-700">
            Scholarship tests
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-3">
            {s.name} <StatusBadge status={s.status} />
          </span>
        }
        description={`${SCHOLARSHIP_MODE_LABELS[s.mode]} · ${formatDate(s.testDate)} at ${formatTime(s.startTime)}`}
        actions={
          <>
            {s.status !== 'draft' ? (
              <>
                <Button variant="secondary" icon={Copy} onClick={() => copyLink(s.slug)}>
                  Copy link
                </Button>
                <ButtonLink
                  variant="secondary"
                  icon={ExternalLink}
                  to={`/scholarship/${s.slug}`}
                  target="_blank"
                >
                  Open page
                </ButtonLink>
              </>
            ) : null}
            {canSetUp && s.status !== 'results' ? (
              <Button variant="secondary" icon={Pencil} onClick={() => setEditing(true)}>
                Edit
              </Button>
            ) : null}
            {canSetUp && s.status === 'draft' ? (
              <Button
                icon={Megaphone}
                loading={status.isPending}
                onClick={() => status.mutate('open')}
              >
                Open registration
              </Button>
            ) : null}
            {canSetUp && s.status === 'open' && !s.counts.registered ? (
              <Button
                variant="ghost"
                loading={status.isPending}
                onClick={() => status.mutate('draft')}
              >
                Back to draft
              </Button>
            ) : null}
            {canSetUp && s.status === 'results' ? (
              <Button variant="secondary" icon={Undo2} onClick={() => setConfirm('unpublish')}>
                Take back results
              </Button>
            ) : null}
            {canSetUp && !s.counts.registered ? (
              <Button variant="ghost" icon={Trash2} onClick={() => setConfirm('delete')}>
                Delete
              </Button>
            ) : null}
          </>
        }
      />
      {status.error ? (
        <div className="mb-4">
          <Alert tone="danger">{errorMessage(status.error)}</Alert>
        </div>
      ) : null}

      <div className="mb-6 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title="At a glance">
          <DescriptionList
            cols={3}
            items={[
              {
                label: 'Classes',
                value: s.classLevels.length ? s.classLevels.join(', ') : 'Any class',
              },
              {
                label: 'Discount on',
                value: s.courseNames.length ? s.courseNames.join(', ') : 'Any course',
              },
              {
                label: 'Fee',
                value: s.feePaise
                  ? `${formatRupees(s.feeTotal)} (${formatRupees(s.feePaise)} + GST)`
                  : 'Free',
              },
              { label: 'Registration closes', value: formatDate(s.registrationCloses) },
              {
                label: 'Paper',
                value: `${s.questionCount ? `${s.questionCount} questions, ` : ''}${s.maxMarks} marks, ${s.durationMinutes} min`,
              },
              {
                label: s.mode === 'online' ? 'Window' : 'Centres',
                value:
                  s.mode === 'online'
                    ? `${formatTime(s.startTime)} to ${formatTime(s.endTime)}`
                    : s.centres.map((c) => c.name).join(', '),
              },
            ]}
          />
        </Card>
        <Card title="Discount slabs">
          {s.slabs.length ? (
            <ul className="space-y-2">
              {s.slabs.map((sl) => (
                <li key={sl.id} className="flex items-center justify-between text-sm">
                  <span className="text-slate-700">{sl.label}</span>
                  <Badge tone="warning">{sl.percentOff}% off</Badge>
                </li>
              ))}
              {s.discountValidUntil ? (
                <li className="pt-1 text-xs text-slate-500">
                  Claim by joining before {formatDate(s.discountValidUntil)}
                </li>
              ) : null}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No slabs, so this test ranks only.</p>
          )}
        </Card>
      </div>

      <Tabs tabs={tabs} value={tab} onChange={setTab} className="mb-4" />
      {tab === 'candidates' ? <CandidatesTab s={s} /> : null}
      {tab === 'marks' ? <MarksTab s={s} /> : null}
      {tab === 'results' ? (
        <ResultsTab s={s} canPublish={canSetUp} onPublish={() => setConfirm('publish')} />
      ) : null}

      {editing ? <ScholarshipDrawer initial={s} onClose={() => setEditing(false)} /> : null}
      <ConfirmDialog
        open={confirm === 'publish'}
        onClose={() => setConfirm(null)}
        onConfirm={() => publish.mutate(undefined)}
        loading={publish.isPending}
        title="Publish results?"
        description={
          <>
            Each parent gets the score, rank and any scholarship on WhatsApp and SMS, and each
            enquiry gets the result with a follow-up for today. Children with no marks are marked
            absent.
            {publish.error ? (
              <div className="mt-3">
                <Alert tone="danger">{errorMessage(publish.error)}</Alert>
              </div>
            ) : null}
          </>
        }
        confirmLabel="Publish and notify"
      />
      <ConfirmDialog
        open={confirm === 'unpublish'}
        onClose={() => setConfirm(null)}
        onConfirm={() => unpublish.mutate(undefined)}
        loading={unpublish.isPending}
        title="Take back results?"
        description="Parents stop seeing them until you publish again. Messages already sent stay sent, and no second message goes out."
        confirmLabel="Take back"
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        onClose={() => setConfirm(null)}
        onConfirm={() => remove.mutate(undefined)}
        loading={remove.isPending}
        danger
        title="Delete this test?"
        description="Nobody has registered yet, so nothing else changes."
        confirmLabel="Delete"
      />
    </div>
  );
}

// ---------------- Candidates ----------------

function CandidatesTab({ s }: { s: ScholarshipDetail }) {
  const canCollect = useCan('fees.collect');
  const [q, setQ] = useState('');
  const [stage, setStage] = useState('');
  const [paying, setPaying] = useState<Candidate | null>(null);
  const [adding, setAdding] = useState(false);
  const [codeFor, setCodeFor] = useState<Candidate | null>(null);
  const [issued, setIssued] = useState<AddedCandidate | null>(null);
  const canAdd = s.status !== 'results';
  const query = { q: q || undefined, stage: stage || undefined };
  const list = useQuery({
    queryKey: [...key, s.id, 'candidates', query],
    queryFn: () => api.get<{ items: Candidate[] }>(`/scholarships/${s.id}/candidates`, query),
  });

  const columns: Column<Candidate>[] = [
    {
      key: 'roll',
      header: 'Roll no.',
      cell: (c) => <span className="tabular font-mono text-xs text-slate-600">{c.rollNo}</span>,
      sort: (c) => c.rollNo,
    },
    {
      key: 'name',
      header: 'Child',
      cell: (c) => (
        <div>
          <p className="font-medium text-slate-900">{c.studentName}</p>
          <p className="text-xs text-slate-500">
            {[c.classLevel, c.school, c.centreName].filter(Boolean).join(' · ')}
          </p>
        </div>
      ),
      sort: (c) => c.studentName,
    },
    {
      key: 'parent',
      header: 'Parent',
      cell: (c) => (
        <div className="text-sm">
          <p className="text-slate-700">{c.parentName ?? '—'}</p>
          <p className="tabular text-xs text-slate-500">{c.phone}</p>
        </div>
      ),
    },
    {
      key: 'fee',
      header: 'Fee',
      cell: (c) =>
        c.feeStatus === 'not_needed' ? (
          <span className="text-xs text-slate-400">Free</span>
        ) : c.feeStatus === 'paid' ? (
          <div className="text-xs">
            <Badge tone="success">Paid</Badge>
            <p className="mt-0.5 text-slate-500">{c.feeReceiptNo}</p>
          </div>
        ) : canCollect ? (
          <Button size="sm" variant="subtle" icon={IndianRupee} onClick={() => setPaying(c)}>
            Collect
          </Button>
        ) : (
          <Badge tone="warning">Due</Badge>
        ),
    },
    {
      key: 'stage',
      header: 'Stage',
      cell: (c) => <Badge tone={STAGE[c.stage].tone}>{STAGE[c.stage].label}</Badge>,
      sort: (c) => c.stage,
    },
    {
      key: 'score',
      header: 'Score',
      align: 'right',
      cell: (c) =>
        c.score === null ? (
          '—'
        ) : (
          <span className="tabular">
            {c.score}
            <span className="text-slate-400">/{s.maxMarks}</span>
          </span>
        ),
      sort: (c) => c.score,
    },
    {
      key: 'rank',
      header: 'Rank',
      align: 'right',
      cell: (c) => (c.rank ? <span className="tabular font-medium">#{c.rank}</span> : '—'),
      sort: (c) => c.rank,
    },
    {
      key: 'award',
      header: 'Scholarship',
      cell: (c) =>
        c.percentOff ? <Badge tone="warning">{c.percentOff}% off</Badge> : <span>—</span>,
      sort: (c) => c.percentOff,
    },
    {
      key: 'next',
      header: '',
      align: 'right',
      cell: (c) => (
        <div className="flex items-center justify-end gap-2">
          {c.studentId ? (
            <Link to={`/students/${c.studentId}`} className="text-xs font-medium text-emerald-700">
              Joined
            </Link>
          ) : c.enquiryId ? (
            <Link
              to={`/enquiries?open=${c.enquiryId}`}
              className="text-xs font-medium text-brand-700 hover:underline"
            >
              Enquiry
            </Link>
          ) : null}
          <IconButton icon={KeyRound} label="New access code" onClick={() => setCodeFor(c)} />
        </div>
      ),
    },
  ];

  return (
    <Card padded={false}>
      <div className="border-b border-slate-100 px-5 pt-4 sm:px-6">
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Name, phone or roll no." />
          <Select
            aria-label="Stage"
            value={stage}
            placeholder="All stages"
            onChange={(e) => setStage(e.target.value)}
            options={Object.entries(STAGE).map(([value, v]) => ({ value, label: v.label }))}
          />
          <div className="ml-auto flex items-center gap-3">
            {s.status !== 'draft' ? (
              <span className="hidden text-xs text-slate-500 md:inline">
                Families sign in on{' '}
                <button
                  className="font-medium text-brand-700 hover:underline"
                  onClick={() => copyLink(s.slug)}
                >
                  the test page
                </button>
              </span>
            ) : null}
            {canAdd ? (
              <Button size="sm" icon={UserPlus} onClick={() => setAdding(true)}>
                Add candidate
              </Button>
            ) : null}
          </div>
        </Toolbar>
      </div>
      <DataTable
        columns={columns}
        rows={list.data?.items}
        rowKey={(c) => c.id}
        loading={list.isPending}
        initialSort={s.status === 'results' ? { key: 'rank', dir: 'asc' } : undefined}
        empty={
          <EmptyState
            icon={UsersRound}
            title="No candidates yet"
            description={
              s.status === 'draft'
                ? 'Add candidates here. Each family gets an access code to sign in on the test page.'
                : 'Add candidates here. Each family gets an access code to sign in on the test page.'
            }
          />
        }
      />
      {paying ? <FeeModal c={paying} s={s} onClose={() => setPaying(null)} /> : null}
      {adding ? (
        <AddCandidateModal
          s={s}
          onClose={() => setAdding(false)}
          onAdded={(r) => {
            setAdding(false);
            setIssued(r);
          }}
        />
      ) : null}
      {codeFor ? (
        <NewCodeConfirm
          c={codeFor}
          onClose={() => setCodeFor(null)}
          onIssued={(r) => {
            setCodeFor(null);
            setIssued(r);
          }}
        />
      ) : null}
      {issued ? <AccessCodeModal r={issued} s={s} onClose={() => setIssued(null)} /> : null}
    </Card>
  );
}

/** The office registers a child; the family signs in on the test page with the access code. */
function AddCandidateModal({
  s,
  onClose,
  onAdded,
}: {
  s: ScholarshipDetail;
  onClose: () => void;
  onAdded: (r: AddedCandidate) => void;
}) {
  const [f, setF] = useState({
    studentName: '',
    parentName: '',
    phone: '',
    email: '',
    classLevel: s.classLevels.length === 1 ? s.classLevels[0]! : '',
    school: '',
    centreId: s.centres.length === 1 ? String(s.centres[0]!.id) : '',
  });
  const save = useSave({
    fn: (body: AddCandidateBody) =>
      api.post<AddedCandidate>(`/scholarships/${s.id}/candidates`, body),
    success: (r) =>
      `${(r as AddedCandidate).studentName} registered as ${(r as AddedCandidate).rollNo}`,
    invalidate: [key],
    onDone: (r) => onAdded(r as AddedCandidate),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  return (
    <Modal
      open
      onClose={onClose}
      title="Add a candidate"
      description="The app makes an access code for the family, shown to you once."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="add-candidate" loading={save.isPending}>
            Add candidate
          </Button>
        </>
      }
    >
      <form
        id="add-candidate"
        className="space-y-4"
        onSubmit={(e: FormEvent) => {
          e.preventDefault();
          save.mutate({
            studentName: f.studentName,
            parentName: f.parentName,
            phone: f.phone,
            email: f.email || null,
            classLevel: f.classLevel,
            school: f.school || null,
            centreId: f.centreId ? Number(f.centreId) : null,
          });
        }}
      >
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <FormGrid>
          <Input
            label="Child's full name"
            required
            value={f.studentName}
            onChange={set('studentName')}
            autoFocus
          />
          <Input label="Parent's name" required value={f.parentName} onChange={set('parentName')} />
          <Input
            label="Parent's mobile"
            required
            type="tel"
            inputMode="tel"
            prefix="+91"
            value={f.phone}
            onChange={set('phone')}
            hint="The family signs in with this number."
          />
          {s.classLevels.length ? (
            <Select
              label="Class"
              required
              value={f.classLevel}
              placeholder="Pick a class"
              onChange={set('classLevel')}
              options={s.classLevels.map((c) => ({ value: c, label: c }))}
            />
          ) : (
            <Input
              label="Class"
              required
              placeholder="Class 10"
              value={f.classLevel}
              onChange={set('classLevel')}
            />
          )}
          <Input label="School" value={f.school} onChange={set('school')} />
          <Input label="Email (optional)" type="email" value={f.email} onChange={set('email')} />
          {s.mode === 'centre' ? (
            <Select
              label="Centre"
              required
              value={f.centreId}
              placeholder="Where will the child sit the test?"
              onChange={set('centreId')}
              options={s.centres.map((c) => ({ value: c.id, label: c.name }))}
            />
          ) : null}
        </FormGrid>
      </form>
    </Modal>
  );
}

function NewCodeConfirm({
  c,
  onClose,
  onIssued,
}: {
  c: Candidate;
  onClose: () => void;
  onIssued: (r: AddedCandidate) => void;
}) {
  const save = useSave({
    fn: () => api.post<AddedCandidate>(`/scholarship-candidates/${c.id}/access-code`, {}),
    onDone: (r) => onIssued(r as AddedCandidate),
  });
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      onConfirm={() => save.mutate(undefined)}
      loading={save.isPending}
      title="Give a new access code?"
      confirmLabel="New access code"
      description={
        <>
          <p className="font-medium text-slate-800">
            {c.studentName}, {c.rollNo}
          </p>
          <p className="mt-1.5">
            The old code for this child stops working. Codes for brothers or sisters on the same
            number keep working.
          </p>
          {save.error ? <p className="mt-2 text-red-600">{errorMessage(save.error)}</p> : null}
        </>
      }
    />
  );
}

function AccessCodeModal({
  r,
  s,
  onClose,
}: {
  r: AddedCandidate;
  s: ScholarshipDetail;
  onClose: () => void;
}) {
  const link = publicLink(s.slug);
  const text = `${s.name}\nRoll no. ${r.rollNo}\nSign in at ${link}\nMobile: ${r.phone.slice(3)}\nAccess code: ${r.accessCode}`;
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Access code for ${r.studentName}`}
      description="Shown only now. Give it to the family; they sign in on the test page with their mobile number and this code."
      footer={
        <>
          <Button
            variant="secondary"
            icon={Copy}
            onClick={() =>
              void navigator.clipboard
                .writeText(text)
                .then(() => toast.success('Copied'))
                .catch(() => toast.error('Could not copy. Select the text and copy it by hand.'))
            }
          >
            Copy details
          </Button>
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <div className="space-y-3 text-center">
        <p className="text-sm text-slate-500">Roll no. {r.rollNo}</p>
        <code className="block rounded-xl bg-slate-50 px-4 py-3 font-mono text-2xl tracking-wider text-slate-900 ring-1 ring-slate-200 select-all">
          {r.accessCode}
        </code>
      </div>
    </Modal>
  );
}

function FeeModal({ c, s, onClose }: { c: Candidate; s: ScholarshipDetail; onClose: () => void }) {
  const [mode, setMode] = useState('cash');
  const [reference, setReference] = useState('');
  const save = useSave({
    fn: () =>
      api.post<Candidate>(`/scholarship-candidates/${c.id}/fee`, {
        mode,
        reference: reference || null,
      }),
    success: (r) => `Fee received. Receipt ${(r as Candidate).feeReceiptNo}`,
    invalidate: [key],
    onDone: onClose,
  });
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Test fee for ${c.studentName}`}
      description={`${formatRupees(s.feeTotal)} with GST, roll no. ${c.rollNo}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate(undefined)}>
            Mark as paid
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="danger">{errorMessage(save.error)}</Alert> : null}
        <Select
          label="Paid by"
          value={mode}
          onChange={(e) => setMode(e.target.value)}
          options={[
            { value: 'cash', label: 'Cash' },
            { value: 'upi', label: 'UPI' },
            { value: 'card', label: 'Card' },
            { value: 'cheque', label: 'Cheque' },
            { value: 'bank_transfer', label: 'Bank transfer' },
          ]}
        />
        {mode !== 'cash' ? (
          <Input
            label="Reference"
            value={reference}
            maxLength={80}
            onChange={(e) => setReference(e.target.value)}
          />
        ) : null}
      </div>
    </Modal>
  );
}

// ---------------- Marks for centre tests ----------------

function MarksTab({ s }: { s: ScholarshipDetail }) {
  const list = useQuery({
    queryKey: [...key, s.id, 'candidates', 'marks'],
    queryFn: () => api.get<{ items: Candidate[] }>(`/scholarships/${s.id}/candidates`),
  });
  const [edits, setEdits] = useState<Record<number, { score: string; absent: boolean }>>({});
  const rows = useMemo(
    () => (list.data?.items ?? []).filter((c) => c.feeStatus !== 'pending'),
    [list.data],
  );
  const value = (c: Candidate) =>
    edits[c.id] ?? { score: c.score === null ? '' : String(c.score), absent: c.absent };
  const save = useSave({
    fn: () =>
      api.put(`/scholarships/${s.id}/marks`, {
        marks: Object.entries(edits).map(([id, v]) => ({
          candidateId: Number(id),
          absent: v.absent,
          score: v.absent || v.score === '' ? null : Number(v.score),
        })),
      }),
    success: 'Marks saved',
    invalidate: [key],
    onDone: () => setEdits({}),
  });
  const done = rows.filter((c) => {
    const v = value(c);
    return v.absent || v.score !== '';
  }).length;

  if (list.isPending) return <Skeleton className="h-64" />;
  return (
    <Card
      title="Enter marks"
      description={`Out of ${s.maxMarks}. Children whose fee is still due are not listed.`}
      actions={
        <Button
          icon={CheckCircle2}
          loading={save.isPending}
          disabled={!Object.keys(edits).length}
          onClick={() => save.mutate(undefined)}
        >
          Save marks
        </Button>
      }
    >
      {save.error ? (
        <div className="mb-4">
          <Alert tone="danger">{errorMessage(save.error)}</Alert>
        </div>
      ) : null}
      <ProgressBar value={percent(done, rows.length || 1)} className="mb-1" />
      <p className="mb-4 text-xs text-slate-500">
        {done} of {rows.length} entered
      </p>
      {!rows.length ? (
        <EmptyState icon={UsersRound} title="Nobody to mark yet" />
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((c) => {
            const v = value(c);
            const over = v.score !== '' && Number(v.score) > s.maxMarks;
            return (
              <li key={c.id} className="flex flex-wrap items-center gap-3 py-2.5">
                <span className="tabular w-24 font-mono text-xs text-slate-500">{c.rollNo}</span>
                <span className="min-w-40 flex-1 text-sm font-medium text-slate-900">
                  {c.studentName}
                  <span className="ml-2 text-xs font-normal text-slate-500">{c.centreName}</span>
                </span>
                <input
                  aria-label={`Marks for ${c.studentName}`}
                  type="number"
                  step="0.25"
                  disabled={v.absent}
                  value={v.score}
                  onChange={(e) =>
                    setEdits((m) => ({ ...m, [c.id]: { ...v, score: e.target.value } }))
                  }
                  className={cn(
                    'w-24 rounded-lg border px-3 py-1.5 text-right text-sm disabled:bg-slate-50',
                    over ? 'border-red-400' : 'border-slate-200',
                  )}
                />
                <Checkbox
                  label="Absent"
                  checked={v.absent}
                  onChange={(e) =>
                    setEdits((m) => ({ ...m, [c.id]: { ...v, absent: e.target.checked } }))
                  }
                />
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

// ---------------- Results ----------------

function ResultsTab({
  s,
  canPublish,
  onPublish,
}: {
  s: ScholarshipDetail;
  canPublish: boolean;
  onPublish: () => void;
}) {
  const res = useQuery({
    queryKey: [...key, s.id, 'results'],
    queryFn: () => api.get<Results>(`/scholarships/${s.id}/results`),
  });
  if (res.isPending) return <Skeleton className="h-64" />;
  if (res.error) return <Alert tone="danger">{errorMessage(res.error)}</Alert>;
  const r = res.data;
  const columns: Column<Results['rows'][number]>[] = [
    {
      key: 'rank',
      header: 'Rank',
      cell: (x) => (
        <span
          className={cn(
            'tabular inline-flex size-8 items-center justify-center rounded-full text-sm font-semibold',
            x.rank === 1
              ? 'bg-amber-100 text-amber-800'
              : x.rank <= 3
                ? 'bg-slate-100 text-slate-800'
                : 'text-slate-600',
          )}
        >
          {x.rank}
        </span>
      ),
      sort: (x) => x.rank,
    },
    {
      key: 'name',
      header: 'Child',
      cell: (x) => (
        <div>
          <p className="font-medium text-slate-900">{x.studentName}</p>
          <p className="text-xs text-slate-500">
            {x.rollNo}
            {x.classLevel ? ` · ${x.classLevel}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'score',
      header: 'Score',
      align: 'right',
      cell: (x) => (
        <span className="tabular">
          {x.score}/{r.maxMarks} <span className="text-xs text-slate-500">({x.scorePercent}%)</span>
        </span>
      ),
      sort: (x) => x.score,
    },
    {
      key: 'percentile',
      header: 'Percentile',
      align: 'right',
      cell: (x) => <span className="tabular">{x.percentile}</span>,
    },
    {
      key: 'award',
      header: 'Scholarship',
      cell: (x) =>
        x.percentOff ? (
          <span className="flex items-center gap-2">
            <Badge tone="warning">{x.percentOff}% off</Badge>
            <span className="text-xs text-slate-500">{x.slabLabel}</span>
          </span>
        ) : (
          '—'
        ),
    },
  ];
  return (
    <div className="space-y-4">
      {s.status !== 'results' ? (
        <Alert tone="info">
          {r.waiting
            ? s.mode === 'online'
              ? `${r.waiting} children are still writing. You can publish once the window closes.`
              : `${r.waiting} children have no marks yet. If you publish now they are marked absent.`
            : 'This is a preview. Parents see nothing until you publish.'}
        </Alert>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Appeared"
          value={`${r.appeared} of ${r.registered}`}
          icon={ClipboardCheck}
          tone="brand"
        />
        <StatCard
          label="Average"
          value={r.average === null ? '—' : `${r.average}/${r.maxMarks}`}
          icon={GraduationCap}
          tone="info"
        />
        <StatCard
          label="Highest"
          value={r.highest === null ? '—' : `${r.highest}/${r.maxMarks}`}
          icon={Trophy}
          tone="warning"
        />
        <StatCard
          label="Scholarships"
          value={r.rows.filter((x) => x.percentOff).length}
          icon={Award}
          tone="success"
          hint={r.slabs.map((x) => `${x.count} × ${x.percentOff}%`).join(', ') || undefined}
        />
      </div>
      <Card
        padded={false}
        title={s.status === 'results' ? 'Merit list' : 'Merit list preview'}
        actions={
          canPublish && s.status === 'open' ? (
            <Button icon={Megaphone} disabled={!r.appeared} onClick={onPublish}>
              Publish results
            </Button>
          ) : s.resultsAt ? (
            <span className="text-xs text-slate-500">Published {formatDateTime(s.resultsAt)}</span>
          ) : null
        }
      >
        <DataTable
          columns={columns}
          rows={r.rows}
          rowKey={(x) => x.candidateId}
          empty={<EmptyState icon={Trophy} title="No scores yet" />}
        />
      </Card>
    </div>
  );
}
