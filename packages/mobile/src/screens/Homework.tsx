import {
  GRADES,
  SUBMISSION_STATUS_LABELS,
  type FileRef,
  type Grade,
  type Homework,
  type HomeworkDetail,
  type MyHomework,
  type Submission,
} from '@coaching/types';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi } from '../api';
import { ChildSwitcher, useForChild, useGet, useWrite } from '../hooks';
import {
  canSubmit,
  dueLabel,
  formatDate,
  homeworkState,
  todayIst,
  type HomeworkState,
} from '../logic';
import { useNav } from '../nav';
import { ink, space, tones, type Tone } from '../theme';
import {
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  Empty,
  ErrorNote,
  Field,
  IconTile,
  Notice,
  Progress,
  Row,
  Screen,
  Section,
  Segmented,
  Skeleton,
  T,
} from '../ui';
import { AttachButton, FileList } from './Files';

const STATE: Record<HomeworkState, { label: string; tone: Tone }> = {
  todo: { label: 'To do', tone: 'info' },
  overdue: { label: 'Late', tone: 'bad' },
  submitted: { label: 'Handed in', tone: 'warn' },
  checked: { label: 'Checked', tone: 'good' },
  redo: { label: 'Redo', tone: 'bad' },
};

function SubjectDot({ color }: { color: string | null }) {
  return (
    <View
      style={{
        width: 10,
        height: 10,
        borderRadius: 5,
        backgroundColor: color ?? ink[300],
        marginTop: 6,
      }}
    />
  );
}

// ---------------- Students and parents ----------------

export function MyHomeworkScreen() {
  const q = useGet<MyHomework>('/me/homework');
  const me = useForChild(q.data?.students);
  const nav = useNav();
  const today = todayIst();
  const [view, setView] = useState<'todo' | 'done'>('todo');
  const items = (me?.items ?? []).map((h) => ({ h, state: homeworkState(h, h.submission, today) }));
  const todo = items
    .filter((x) => x.state === 'todo' || x.state === 'overdue' || x.state === 'redo')
    .sort((a, b) => a.h.dueDate.localeCompare(b.h.dueDate));
  const done = items.filter((x) => x.state === 'submitted' || x.state === 'checked');
  const shown = view === 'todo' ? todo : done;

  return (
    <Screen
      title="Homework"
      subtitle={todo.length ? `${todo.length} to do` : 'All caught up'}
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <ChildSwitcher />
      <View style={{ marginVertical: space.md }}>
        <Segmented
          value={view}
          onChange={setView}
          options={[
            { value: 'todo', label: `To do${todo.length ? ` (${todo.length})` : ''}` },
            { value: 'done', label: 'Done' },
          ]}
        />
      </View>
      {q.isError ? (
        <ErrorNote message="Couldn't load homework." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <>
          <Skeleton />
          <Skeleton />
        </>
      ) : !shown.length ? (
        <Empty
          icon={view === 'todo' ? 'checkmark-done-circle-outline' : 'book-outline'}
          title={view === 'todo' ? 'Nothing to do' : 'Nothing handed in yet'}
          body={view === 'todo' ? 'New homework shows up here as soon as it is set.' : undefined}
        />
      ) : (
        <View style={{ gap: space.md }}>
          {shown.map(({ h, state }) => (
            <Card
              key={h.id}
              onPress={() =>
                nav.push(h.subjectName, () => (
                  <HomeworkDetailScreen id={h.id} studentId={me?.id ?? null} />
                ))
              }
            >
              <Row style={{ alignItems: 'flex-start' }}>
                <SubjectDot color={h.subjectColor} />
                <View style={{ flex: 1 }}>
                  <T v="caption">{h.subjectName}</T>
                  <T v="heading" numberOfLines={2}>
                    {h.title}
                  </T>
                  <Row gap={space.sm} style={{ marginTop: space.sm, flexWrap: 'wrap' }}>
                    <Badge label={STATE[state].label} tone={STATE[state].tone} />
                    <T v="caption" color={state === 'overdue' ? tones.bad.fg : undefined}>
                      {state === 'checked' || state === 'submitted'
                        ? `Due ${formatDate(h.dueDate)}`
                        : dueLabel(h.dueDate, today)}
                    </T>
                    {h.files.length ? <T v="caption">· {h.files.length} attached</T> : null}
                  </Row>
                </View>
                {h.submission.grade || h.submission.marks !== null ? (
                  <T v="heading" color={tones.good.fg}>
                    {h.submission.grade ?? `${h.submission.marks}/${h.maxMarks ?? '-'}`}
                  </T>
                ) : null}
              </Row>
            </Card>
          ))}
        </View>
      )}
    </Screen>
  );
}

export function HomeworkDetailScreen({ id, studentId }: { id: number; studentId: number | null }) {
  const q = useGet<MyHomework>('/me/homework');
  const student = q.data?.students.find((s) => s.id === studentId) ?? q.data?.students[0];
  const h = student?.items.find((x) => x.id === id);
  const today = todayIst();
  const api = useApi();
  const [text, setText] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);
  const [editing, setEditing] = useState(false);
  const submit = useWrite(
    () =>
      api.post(`/homework/${id}/submit`, {
        studentId: student?.id,
        text: text.trim() || null,
        fileIds: files.map((f) => f.id),
      }),
    {
      invalidate: [['/me/homework'], ['/dashboard']],
      onDone: () => {
        setEditing(false);
        setText('');
        setFiles([]);
      },
    },
  );

  if (q.isError)
    return (
      <Screen>
        <ErrorNote message="Couldn't load this homework." onRetry={() => void q.refetch()} />
      </Screen>
    );
  if (!h)
    return (
      <Screen>
        <Skeleton height={240} />
      </Screen>
    );
  const sub = h.submission;
  const state = homeworkState(h, sub, today);
  const allowed = canSubmit(h, sub, today);
  const showForm =
    allowed && (editing || state === 'todo' || state === 'overdue' || state === 'redo');
  const late = h.dueDate < today;

  return (
    <Screen
      footer={
        showForm ? (
          <Button
            label={sub.status === 'pending' ? 'Hand in' : 'Hand in again'}
            icon="send"
            loading={submit.isPending}
            disabled={!text.trim() && !files.length}
            onPress={() => submit.mutate(undefined)}
          />
        ) : undefined
      }
    >
      <Card>
        <Row style={{ alignItems: 'flex-start' }}>
          <IconTile name="book-outline" tone="brand" />
          <View style={{ flex: 1 }}>
            <T v="caption">{h.subjectName}</T>
            <T v="title">{h.title}</T>
          </View>
        </Row>
        <Row gap={space.sm} style={{ marginTop: space.md, flexWrap: 'wrap' }}>
          <Badge label={STATE[state].label} tone={STATE[state].tone} />
          <T v="small">Due {formatDate(h.dueDate)}</T>
          {h.maxMarks ? <T v="small">· {h.maxMarks} marks</T> : null}
        </Row>
        {h.description ? (
          <>
            <Divider />
            <T v="body">{h.description}</T>
          </>
        ) : null}
        {h.files.length ? (
          <View style={{ marginTop: space.md }}>
            <FileList files={h.files} />
          </View>
        ) : null}
        {h.createdByName ? (
          <T v="caption" style={{ marginTop: space.md }}>
            Set by {h.createdByName} on {formatDate(h.assignedOn)}
          </T>
        ) : null}
      </Card>

      {sub.status !== 'pending' ? (
        <Section title="Your work">
          <Card>
            <Row style={{ justifyContent: 'space-between' }}>
              <Badge label={SUBMISSION_STATUS_LABELS[sub.status]} tone={STATE[state].tone} />
              {sub.submittedAt ? (
                <T v="caption">{formatDate(sub.submittedAt.slice(0, 10))}</T>
              ) : null}
            </Row>
            {sub.text ? (
              <T v="body" style={{ marginTop: space.md }}>
                {sub.text}
              </T>
            ) : null}
            {sub.files.length ? (
              <View style={{ marginTop: space.md }}>
                <FileList files={sub.files} />
              </View>
            ) : null}
            {sub.checkedAt ? (
              <View
                style={{
                  marginTop: space.lg,
                  padding: space.md,
                  borderRadius: 12,
                  backgroundColor: tones.good.bg,
                }}
              >
                <Row style={{ justifyContent: 'space-between' }}>
                  <T v="label" color={tones.good.fg}>
                    {sub.status === 'returned' ? 'Sent back to redo' : 'Teacher feedback'}
                  </T>
                  {sub.grade || sub.marks !== null ? (
                    <T v="heading" color={tones.good.fg}>
                      {sub.grade ?? `${sub.marks} / ${h.maxMarks ?? '-'}`}
                    </T>
                  ) : null}
                </Row>
                {sub.remark ? (
                  <T v="body" style={{ marginTop: 6 }}>
                    {sub.remark}
                  </T>
                ) : null}
                {sub.checkedByName ? (
                  <T v="caption" style={{ marginTop: 6 }}>
                    {sub.checkedByName}
                  </T>
                ) : null}
              </View>
            ) : null}
            {allowed && !showForm && state === 'submitted' ? (
              <Button
                label="Change my answer"
                variant="ghost"
                size="md"
                style={{ marginTop: space.md }}
                onPress={() => setEditing(true)}
              />
            ) : null}
          </Card>
        </Section>
      ) : null}

      {showForm ? (
        <Section title={sub.status === 'returned' ? 'Hand in again' : 'Hand in'}>
          <Card>
            {late ? (
              <Notice tone="warn">The due date has passed, so this will show as late.</Notice>
            ) : null}
            <Field
              label="Your answer"
              placeholder="Write your answer, or attach photos of your work"
              multiline
              value={text}
              onChangeText={setText}
              style={{ minHeight: 110, textAlignVertical: 'top' }}
              maxLength={5000}
            />
            <View style={{ marginTop: space.md, gap: space.md }}>
              <FileList
                files={files}
                onRemove={(fid) => setFiles((f) => f.filter((x) => x.id !== fid))}
              />
              <AttachButton
                disabled={files.length >= 10}
                onAdded={(more) => setFiles((f) => [...f, ...more].slice(0, 10))}
              />
            </View>
          </Card>
        </Section>
      ) : !allowed && sub.status === 'pending' ? (
        <Notice tone="bad">
          The due date has passed and late work is not accepted for this homework.
        </Notice>
      ) : null}
    </Screen>
  );
}

// ---------------- Teachers ----------------

export function TeacherHomeworkScreen() {
  const [when, setWhen] = useState<'open' | 'past'>('open');
  const q = useGet<{ items: Homework[] }>(`/homework?when=${when}`);
  const nav = useNav();
  const today = todayIst();
  const items = q.data?.items ?? [];
  return (
    <Screen
      title="Homework"
      subtitle="Set new homework from the web admin"
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <View style={{ marginBottom: space.md }}>
        <Segmented
          value={when}
          onChange={setWhen}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'past', label: 'Past' },
          ]}
        />
      </View>
      {q.isError ? (
        <ErrorNote message="Couldn't load homework." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <Skeleton />
      ) : !items.length ? (
        <Empty
          icon="book-outline"
          title={when === 'open' ? 'No open homework' : 'No past homework'}
        />
      ) : (
        <View style={{ gap: space.md }}>
          {items.map((h) => {
            const toCheck = h.counts.submitted + h.counts.late - h.counts.checked;
            return (
              <Card
                key={h.id}
                onPress={() => nav.push('Check homework', () => <CheckHomeworkScreen id={h.id} />)}
              >
                <Row style={{ alignItems: 'flex-start' }}>
                  <SubjectDot color={h.subjectColor} />
                  <View style={{ flex: 1 }}>
                    <T v="caption">
                      {h.subjectName} · {h.batches.map((b) => b.name).join(', ')}
                    </T>
                    <T v="heading" numberOfLines={2}>
                      {h.title}
                    </T>
                    <T v="caption">{dueLabel(h.dueDate, today)}</T>
                  </View>
                  {toCheck > 0 ? <Badge label={`${toCheck} to check`} tone="warn" /> : null}
                </Row>
                <View style={{ marginTop: space.md, gap: 6 }}>
                  <Progress
                    value={
                      h.counts.students
                        ? ((h.counts.submitted + h.counts.late) / h.counts.students) * 100
                        : 0
                    }
                  />
                  <T v="caption">
                    {h.counts.submitted + h.counts.late} of {h.counts.students} handed in ·{' '}
                    {h.counts.checked} checked
                  </T>
                </View>
              </Card>
            );
          })}
        </View>
      )}
    </Screen>
  );
}

interface Draft {
  grade: Grade | null;
  marks: string;
  remark: string;
}

export function CheckHomeworkScreen({ id }: { id: number }) {
  const q = useGet<HomeworkDetail>(`/homework/${id}`);
  const api = useApi();
  const [filter, setFilter] = useState<'toCheck' | 'all'>('toCheck');
  const [open, setOpen] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>({ grade: null, marks: '', remark: '' });
  const check = useWrite(
    (input: { studentId: number; returned: boolean }) =>
      api.post(`/homework/${id}/check`, {
        entries: [
          {
            studentId: input.studentId,
            grade: draft.grade,
            marks: draft.marks.trim() ? Number(draft.marks) : null,
            remark: draft.remark.trim() || null,
            returned: input.returned,
          },
        ],
        notify: true,
      }),
    {
      invalidate: [[`/homework/${id}`], ['/homework?when=open'], ['/homework?when=past']],
      onDone: () => setOpen(null),
    },
  );
  const h = q.data;
  if (q.isError)
    return (
      <Screen>
        <ErrorNote message="Couldn't load this homework." onRetry={() => void q.refetch()} />
      </Screen>
    );
  if (!h)
    return (
      <Screen>
        <Skeleton height={240} />
      </Screen>
    );

  const handedIn = (s: Submission) => s.status === 'submitted' || s.status === 'late';
  const rows = h.submissions.filter((s) => (filter === 'toCheck' ? handedIn(s) : true));
  const startCheck = (s: Submission) => {
    setOpen(s.studentId);
    setDraft({
      grade: s.grade,
      marks: s.marks === null ? '' : String(s.marks),
      remark: s.remark ?? '',
    });
  };
  const marksBad =
    draft.marks.trim() !== '' &&
    (!Number.isFinite(Number(draft.marks)) ||
      Number(draft.marks) < 0 ||
      (h.maxMarks !== null && Number(draft.marks) > h.maxMarks));

  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <Card>
        <T v="caption">
          {h.subjectName} · due {formatDate(h.dueDate)}
        </T>
        <T v="title">{h.title}</T>
        <Row gap={space.lg} style={{ marginTop: space.md }}>
          <T v="small">{h.counts.submitted + h.counts.late} handed in</T>
          <T v="small">{h.counts.checked} checked</T>
          <T v="small">{h.submissions.filter((s) => s.status === 'pending').length} not yet</T>
        </Row>
        {h.files.length ? (
          <View style={{ marginTop: space.md }}>
            <FileList files={h.files} />
          </View>
        ) : null}
      </Card>
      <View style={{ marginTop: space.lg }}>
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'toCheck', label: `To check (${h.submissions.filter(handedIn).length})` },
            { value: 'all', label: 'Everyone' },
          ]}
        />
      </View>
      <View style={{ gap: space.md, marginTop: space.md }}>
        {!rows.length ? (
          <Empty icon="checkmark-done-outline" title="Nothing waiting to be checked" />
        ) : null}
        {rows.map((s) => (
          <Card key={s.studentId}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ flex: 1 }}>
                <T v="body" style={{ fontWeight: '600' }}>
                  {s.studentName}
                </T>
                <T v="caption">
                  {s.admissionNo} · {s.batchName}
                </T>
              </View>
              <Badge
                label={SUBMISSION_STATUS_LABELS[s.status]}
                tone={
                  s.status === 'checked'
                    ? 'good'
                    : s.status === 'pending'
                      ? 'none'
                      : s.status === 'returned'
                        ? 'bad'
                        : 'warn'
                }
              />
            </Row>
            {s.text ? (
              <T v="body" style={{ marginTop: space.sm }}>
                {s.text}
              </T>
            ) : null}
            {s.files.length ? (
              <View style={{ marginTop: space.sm }}>
                <FileList files={s.files} />
              </View>
            ) : null}
            {s.status === 'checked' && open !== s.studentId ? (
              <T v="small" style={{ marginTop: space.sm }} color={tones.good.fg}>
                {[s.grade, s.marks !== null ? `${s.marks}/${h.maxMarks ?? '-'}` : null, s.remark]
                  .filter(Boolean)
                  .join(' · ')}
              </T>
            ) : null}
            {s.status !== 'pending' && open !== s.studentId ? (
              <Button
                label={s.status === 'checked' ? 'Change' : 'Check'}
                variant={s.status === 'checked' ? 'ghost' : 'secondary'}
                size="md"
                style={{ marginTop: space.md }}
                onPress={() => startCheck(s)}
              />
            ) : null}
            {open === s.studentId ? (
              <View style={{ marginTop: space.md, gap: space.md }}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {GRADES.map((g) => (
                    <Chip
                      key={g}
                      label={g}
                      active={draft.grade === g}
                      onPress={() => setDraft((d) => ({ ...d, grade: d.grade === g ? null : g }))}
                    />
                  ))}
                </View>
                {h.maxMarks !== null ? (
                  <Field
                    label={`Marks out of ${h.maxMarks}`}
                    keyboardType="decimal-pad"
                    value={draft.marks}
                    onChangeText={(v) => setDraft((d) => ({ ...d, marks: v }))}
                    error={marksBad ? `Enter 0 to ${h.maxMarks}` : null}
                  />
                ) : null}
                <Field
                  label="Remark"
                  placeholder="Well done, check step 3…"
                  value={draft.remark}
                  onChangeText={(v) => setDraft((d) => ({ ...d, remark: v }))}
                  maxLength={500}
                />
                <Row>
                  <Button
                    label="Send back"
                    variant="ghost"
                    size="md"
                    style={{ flex: 1 }}
                    disabled={check.isPending}
                    onPress={() => check.mutate({ studentId: s.studentId, returned: true })}
                  />
                  <Button
                    label="Save"
                    size="md"
                    style={{ flex: 1 }}
                    loading={check.isPending}
                    disabled={marksBad}
                    onPress={() => check.mutate({ studentId: s.studentId, returned: false })}
                  />
                </Row>
              </View>
            ) : null}
          </Card>
        ))}
      </View>
    </Screen>
  );
}
