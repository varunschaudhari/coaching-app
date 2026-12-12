import {
  GENDERS,
  GUARDIAN_RELATIONS,
  type AdmissionBody,
  type Batch,
  type EnquiryDetail,
  type GuardianRelation,
  type NewLogin,
  type Student,
} from '@coaching/types';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Layers,
  Plus,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  Alert,
  Button,
  Card,
  Checkbox,
  FormGrid,
  Input,
  PageHeader,
  ProgressBar,
  Select,
  Skeleton,
  Textarea,
  Toggle,
  cn,
} from '../components/ui';
import { NewLoginsDialog } from '../components/NewLogins';
import { api } from '../lib/api';
import { errorMessage } from '../lib/errors';
import { formatDate, todayIst } from '../lib/format';
import { useLookups, useSave } from '../lib/hooks';

const RELATION_LABEL: Record<GuardianRelation, string> = {
  father: 'Father',
  mother: 'Mother',
  guardian: 'Guardian',
};
const GENDER_LABEL = { male: 'Male', female: 'Female', other: 'Other' } as const;

interface GuardianDraft {
  name: string;
  phone: string;
  relation: GuardianRelation;
  email: string;
  occupation: string;
  isPrimary: boolean;
}

const emptyGuardian = (relation: GuardianRelation, isPrimary = false): GuardianDraft => ({
  name: '',
  phone: '',
  relation,
  email: '',
  occupation: '',
  isPrimary,
});

const STEPS: Array<{ title: string; icon: LucideIcon }> = [
  { title: 'Student', icon: UserRound },
  { title: 'Parents', icon: Users },
  { title: 'Batches', icon: Layers },
  { title: 'Consent and review', icon: ShieldCheck },
];

/** Waits for the enquiry (when admitting from one) so the wizard starts prefilled. */
/** The admission response also carries the logins it made, with one-time passwords. */
type AdmittedStudent = Student & { logins: NewLogin[] };

export function AdmissionPage() {
  const [params] = useSearchParams();
  const enquiryId = Number(params.get('enquiry')) || null;
  const lookups = useLookups();
  const enquiry = useQuery({
    queryKey: ['enquiries', 'detail', enquiryId],
    queryFn: () => api.get<EnquiryDetail>(`/enquiries/${enquiryId}`),
    enabled: !!enquiryId,
  });
  if (enquiryId && (enquiry.isLoading || lookups.isLoading)) {
    return <Skeleton className="h-96" />;
  }
  const e = enquiry.data;
  const firstBatch = e?.courseId
    ? lookups.data?.batches.find((b) => b.courseId === e.courseId)
    : undefined;
  return (
    <>
      {enquiryId && enquiry.isError ? (
        <div className="mb-4">
          <Alert tone="warning">The enquiry could not be loaded. You can still admit.</Alert>
        </div>
      ) : null}
      <AdmissionWizard
        key={enquiryId ?? 0}
        enquiry={e ?? null}
        initialStudent={{
          ...EMPTY_STUDENT,
          name: e?.studentName ?? '',
          classLevel: e?.classLevel ?? '',
          school: e?.school ?? '',
        }}
        initialGuardians={[
          {
            ...emptyGuardian('father', true),
            name: e?.parentName ?? '',
            phone: e?.phone.replace(/^\+91/, '') ?? '',
            email: e?.email ?? '',
          },
        ]}
        initialBatchIds={firstBatch ? [firstBatch.id] : []}
      />
    </>
  );
}

const EMPTY_STUDENT = {
  name: '',
  phone: '',
  dob: '',
  gender: '',
  classLevel: '',
  school: '',
  board: '',
  address: '',
  city: '',
  pincode: '',
  bloodGroup: '',
  medicalNotes: '',
};

function AdmissionWizard({
  enquiry: loaded,
  initialStudent,
  initialGuardians,
  initialBatchIds,
}: {
  enquiry: EnquiryDetail | null;
  initialStudent: typeof EMPTY_STUDENT;
  initialGuardians: GuardianDraft[];
  initialBatchIds: number[];
}) {
  const navigate = useNavigate();
  const enquiryId = loaded?.id ?? null;
  const batches = useQuery({
    queryKey: ['batches'],
    queryFn: () => api.get<{ items: Batch[] }>('/batches'),
  });

  const [step, setStep] = useState(0);
  const [student, setStudent] = useState(initialStudent);
  const [guardians, setGuardians] = useState<GuardianDraft[]>(initialGuardians);
  const [batchIds, setBatchIds] = useState<number[]>(initialBatchIds);
  const [joinedOn, setJoinedOn] = useState(todayIst());
  const [consents, setConsents] = useState({ whatsapp: true, photo: false, dataProcessing: false });
  const [sendWelcome, setSendWelcome] = useState(true);
  const [allowOver, setAllowOver] = useState(false);
  const [stepError, setStepError] = useState<string | null>(null);

  const [admitted, setAdmitted] = useState<AdmittedStudent | null>(null);
  const admit = useSave({
    fn: (body: AdmissionBody) => api.post<AdmittedStudent>('/admissions', body),
    success: (s: AdmittedStudent) => `${s.name} admitted as ${s.admissionNo}`,
    invalidate: [['students'], ['enquiries'], ['batches'], ['users']],
    // New student and parent accounts come with one-time passwords to hand over first.
    onDone: (s) => (s.logins.length ? setAdmitted(s) : navigate(`/students/${s.id}?welcome=1`)),
  });

  function validate(i: number): string | null {
    if (i === 0) {
      if (!student.name.trim()) return "Enter the student's name.";
      if (student.phone && student.phone.replace(/\D/g, '').length !== 10)
        return "The student's mobile needs 10 digits, or leave it empty.";
    }
    if (i === 1) {
      if (guardians.some((g) => !g.name.trim() || g.phone.replace(/\D/g, '').length !== 10))
        return 'Each parent needs a name and a 10-digit mobile.';
      const phones = guardians.map((g) => g.phone.replace(/\D/g, ''));
      if (new Set(phones).size !== phones.length) return 'Each parent needs a different number.';
      if (student.phone && phones.includes(student.phone.replace(/\D/g, '')))
        return "The student's own number must differ from the parents'.";
    }
    if (i === 3 && !consents.dataProcessing) return 'The parent needs to agree to data use first.';
    return null;
  }

  function next() {
    const err = validate(step);
    setStepError(err);
    if (!err) setStep((s) => Math.min(s + 1, STEPS.length - 1));
  }

  function submit() {
    const err = validate(3);
    setStepError(err);
    if (err) return;
    admit.mutate({
      student: {
        ...student,
        dob: student.dob || null,
        gender: (student.gender || null) as (typeof GENDERS)[number] | null,
      },
      guardians: guardians.map((g) => ({ ...g, phone: g.phone.replace(/\D/g, '') })),
      batchIds,
      joinedOn,
      enquiryId,
      consents: { ...consents, dataProcessing: true },
      allowOverCapacity: allowOver,
      sendWelcome,
    });
  }

  const setS = (k: keyof typeof student) => (e: { target: { value: string } }) =>
    setStudent((p) => ({ ...p, [k]: e.target.value }));
  const chosen = (batches.data?.items ?? []).filter((b) => batchIds.includes(b.id));
  const full = chosen.filter((b) => b.studentCount >= b.capacity);

  return (
    <>
      {admitted ? (
        <NewLoginsDialog
          title={`${admitted.name} is admitted`}
          logins={admitted.logins}
          onClose={() => navigate(`/students/${admitted.id}?welcome=1`)}
        />
      ) : null}
      <PageHeader
        eyebrow="Front desk"
        title="New admission"
        description={
          loaded
            ? `From ${loaded.studentName}'s enquiry. Check the details, then admit.`
            : 'Four short steps. You can fill the rest of the profile later.'
        }
      />

      <div className="grid gap-6 lg:grid-cols-[240px_1fr]">
        <nav aria-label="Steps" className="lg:sticky lg:top-6 lg:self-start">
          <ol className="flex gap-2 overflow-x-auto lg:flex-col lg:gap-1">
            {STEPS.map((s, i) => {
              const done = i < step;
              const current = i === step;
              return (
                <li key={s.title}>
                  <button
                    type="button"
                    onClick={() => (i < step ? setStep(i) : undefined)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm whitespace-nowrap transition',
                      current &&
                        'bg-white font-medium text-slate-900 shadow-card ring-1 ring-slate-200/80',
                      !current && 'text-slate-500',
                      done && 'cursor-pointer hover:text-slate-800',
                    )}
                  >
                    <span
                      className={cn(
                        'flex size-7 shrink-0 items-center justify-center rounded-full text-xs',
                        done
                          ? 'bg-emerald-500 text-white'
                          : current
                            ? 'bg-brand-600 text-white'
                            : 'bg-slate-100 text-slate-500',
                      )}
                    >
                      {done ? <Check className="size-4" /> : i + 1}
                    </span>
                    {s.title}
                  </button>
                </li>
              );
            })}
          </ol>
          <ProgressBar value={((step + 1) / STEPS.length) * 100} className="mt-4 hidden lg:block" />
        </nav>

        <Card
          title={STEPS[step]!.title}
          description={
            [
              'Who is joining. Only the name is needed.',
              'Parents sign in to the parent app with these numbers. A brother or sister already here shares the same login.',
              'Pick one or more batches and the joining date.',
              'Read this out to the parent, then confirm.',
            ][step]
          }
        >
          <div className="space-y-5">
            {stepError ? <Alert tone="warning">{stepError}</Alert> : null}
            {admit.error ? <Alert tone="danger">{errorMessage(admit.error)}</Alert> : null}

            {step === 0 ? (
              <>
                <FormGrid>
                  <Input
                    label="Full name"
                    required
                    value={student.name}
                    onChange={setS('name')}
                    autoFocus
                  />
                  <Input
                    label="Student's own mobile"
                    hint="Leave empty if they use a parent's phone."
                    inputMode="numeric"
                    prefix="+91"
                    value={student.phone}
                    onChange={setS('phone')}
                  />
                  <Input
                    label="Date of birth"
                    type="date"
                    value={student.dob}
                    onChange={setS('dob')}
                  />
                  <Select
                    label="Gender"
                    value={student.gender}
                    onChange={setS('gender')}
                    placeholder="Prefer not to say"
                    options={GENDERS.map((g) => ({ value: g, label: GENDER_LABEL[g] }))}
                  />
                  <Input
                    label="Class"
                    value={student.classLevel}
                    onChange={setS('classLevel')}
                    placeholder="e.g. 11"
                  />
                  <Input
                    label="Board"
                    value={student.board}
                    onChange={setS('board')}
                    placeholder="CBSE, State, ICSE"
                  />
                  <Input label="School" value={student.school} onChange={setS('school')} />
                  <Input
                    label="Blood group"
                    value={student.bloodGroup}
                    onChange={setS('bloodGroup')}
                  />
                </FormGrid>
                <FormGrid cols={3}>
                  <Input
                    label="Address"
                    value={student.address}
                    onChange={setS('address')}
                    className="sm:col-span-1"
                  />
                  <Input label="City" value={student.city} onChange={setS('city')} />
                  <Input
                    label="PIN code"
                    inputMode="numeric"
                    value={student.pincode}
                    onChange={setS('pincode')}
                  />
                </FormGrid>
                <Textarea
                  label="Medical notes"
                  hint="Allergies or anything teachers should know."
                  rows={2}
                  value={student.medicalNotes}
                  onChange={setS('medicalNotes')}
                />
              </>
            ) : null}

            {step === 1 ? (
              <div className="space-y-4">
                {guardians.map((g, i) => (
                  <div key={i} className="rounded-xl border border-slate-200 p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <div className="flex gap-1">
                        {GUARDIAN_RELATIONS.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() =>
                              setGuardians((list) =>
                                list.map((x, j) => (j === i ? { ...x, relation: r } : x)),
                              )
                            }
                            className={cn(
                              'rounded-full px-3 py-1 text-xs ring-1',
                              g.relation === r
                                ? 'bg-brand-50 text-brand-700 ring-brand-300'
                                : 'text-slate-600 ring-slate-200',
                            )}
                          >
                            {RELATION_LABEL[r]}
                          </button>
                        ))}
                      </div>
                      <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
                        <input
                          type="radio"
                          name="primary"
                          checked={g.isPrimary}
                          onChange={() =>
                            setGuardians((list) =>
                              list.map((x, j) => ({ ...x, isPrimary: j === i })),
                            )
                          }
                          className="accent-brand-600"
                        />
                        Main contact
                      </label>
                      {guardians.length > 1 ? (
                        <button
                          type="button"
                          aria-label="Remove"
                          onClick={() =>
                            setGuardians((list) => {
                              const rest = list.filter((_, j) => j !== i);
                              if (!rest.some((x) => x.isPrimary))
                                rest[0] = { ...rest[0]!, isPrimary: true };
                              return rest;
                            })
                          }
                          className="rounded-lg p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      ) : null}
                    </div>
                    <FormGrid>
                      {(
                        [
                          ['name', 'Name', true],
                          ['phone', 'Mobile', true],
                          ['email', 'Email', false],
                          ['occupation', 'Occupation', false],
                        ] as const
                      ).map(([k, label, required]) => (
                        <Input
                          key={k}
                          label={label}
                          required={required}
                          prefix={k === 'phone' ? '+91' : undefined}
                          inputMode={k === 'phone' ? 'numeric' : undefined}
                          type={k === 'email' ? 'email' : 'text'}
                          value={g[k]}
                          onChange={(e) =>
                            setGuardians((list) =>
                              list.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)),
                            )
                          }
                        />
                      ))}
                    </FormGrid>
                  </div>
                ))}
                {guardians.length < 3 ? (
                  <Button
                    variant="secondary"
                    icon={Plus}
                    onClick={() =>
                      setGuardians((list) => [
                        ...list,
                        emptyGuardian(list.length === 1 ? 'mother' : 'guardian'),
                      ])
                    }
                  >
                    Add another parent
                  </Button>
                ) : null}
              </div>
            ) : null}

            {step === 2 ? (
              <>
                <Input
                  label="Joins on"
                  type="date"
                  value={joinedOn}
                  onChange={(e) => setJoinedOn(e.target.value)}
                  className="max-w-xs"
                />
                <div className="grid gap-3 sm:grid-cols-2">
                  {(batches.data?.items ?? [])
                    .filter((b) => b.isActive)
                    .map((b) => {
                      const on = batchIds.includes(b.id);
                      const isFull = b.studentCount >= b.capacity;
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() =>
                            setBatchIds((ids) =>
                              on ? ids.filter((x) => x !== b.id) : [...ids, b.id],
                            )
                          }
                          className={cn(
                            'rounded-xl border p-4 text-left transition',
                            on
                              ? 'border-brand-400 bg-brand-50/60 ring-4 ring-brand-500/10'
                              : 'border-slate-200 hover:border-slate-300',
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="font-medium text-slate-900">{b.name}</p>
                              <p className="text-xs text-slate-500">
                                {b.courseName} · {b.centreName}
                              </p>
                            </div>
                            <span
                              className={cn(
                                'flex size-5 shrink-0 items-center justify-center rounded-md border',
                                on
                                  ? 'border-brand-600 bg-brand-600 text-white'
                                  : 'border-slate-300',
                              )}
                            >
                              {on ? <Check className="size-3.5" /> : null}
                            </span>
                          </div>
                          <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                            <ProgressBar
                              value={(b.studentCount / b.capacity) * 100}
                              tone={
                                isFull
                                  ? 'danger'
                                  : b.studentCount / b.capacity > 0.85
                                    ? 'warning'
                                    : 'brand'
                              }
                            />
                            <span className="tabular shrink-0">
                              {b.studentCount}/{b.capacity}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                </div>
                {full.length ? (
                  <Alert tone="warning" title={`${full.map((b) => b.name).join(', ')} is full`}>
                    <Checkbox
                      className="mt-2"
                      label="Admit over capacity anyway"
                      checked={allowOver}
                      onChange={(e) => setAllowOver(e.target.checked)}
                    />
                  </Alert>
                ) : null}
                {batchIds.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    You can admit without a batch and add one later from the student's profile.
                  </p>
                ) : null}
              </>
            ) : null}

            {step === 3 ? (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Summary icon={GraduationCap} title={student.name || '—'}>
                    {[
                      student.classLevel && `Class ${student.classLevel}`,
                      student.school,
                      student.phone && `+91 ${student.phone}`,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'No other details'}
                  </Summary>
                  <Summary
                    icon={Users}
                    title={`${guardians.length} parent${guardians.length > 1 ? 's' : ''}`}
                  >
                    {guardians
                      .map(
                        (g) =>
                          `${g.name} (${RELATION_LABEL[g.relation]}${g.isPrimary ? ', main' : ''})`,
                      )
                      .join(', ')}
                  </Summary>
                  <Summary
                    icon={Layers}
                    title={chosen.length ? chosen.map((b) => b.name).join(', ') : 'No batch yet'}
                  >
                    Joins {formatDate(joinedOn)}
                  </Summary>
                </div>
                <div className="space-y-3 rounded-xl bg-slate-50 p-4">
                  <Checkbox
                    label="The parent agrees that we keep this information to run classes, share progress and collect fees"
                    description="Required under the Digital Personal Data Protection Act, 2023."
                    checked={consents.dataProcessing}
                    onChange={(e) =>
                      setConsents((c) => ({ ...c, dataProcessing: e.target.checked }))
                    }
                  />
                  <Checkbox
                    label="Messages on WhatsApp"
                    description="Attendance, fee reminders and results. Without this we use SMS."
                    checked={consents.whatsapp}
                    onChange={(e) => setConsents((c) => ({ ...c, whatsapp: e.target.checked }))}
                  />
                  <Checkbox
                    label="Photos in brochures and social media"
                    checked={consents.photo}
                    onChange={(e) => setConsents((c) => ({ ...c, photo: e.target.checked }))}
                  />
                </div>
                <Toggle
                  checked={sendWelcome}
                  onChange={setSendWelcome}
                  label="Send a welcome message"
                  description="With how to download the app and sign in."
                />
              </>
            ) : null}

            <div className="flex items-center justify-between border-t border-slate-100 pt-5">
              <Button
                variant="ghost"
                icon={ChevronLeft}
                onClick={() => (step === 0 ? navigate(-1) : setStep((s) => s - 1))}
              >
                {step === 0 ? 'Cancel' : 'Back'}
              </Button>
              {step < STEPS.length - 1 ? (
                <Button onClick={next}>
                  Continue <ChevronRight className="size-4" />
                </Button>
              ) : (
                <Button icon={Check} loading={admit.isPending} onClick={submit}>
                  Admit student
                </Button>
              )}
            </div>
          </div>
        </Card>
      </div>
    </>
  );
}

function Summary({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-3 rounded-xl border border-slate-200 p-4">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-slate-900">{title}</p>
        <p className="text-xs text-slate-500">{children}</p>
      </div>
    </div>
  );
}
