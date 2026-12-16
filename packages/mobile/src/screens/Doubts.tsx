import {
  DOUBT_STATUS_LABELS,
  type Doubt,
  type DoubtDetail,
  type DoubtMessage,
  type DoubtStatus,
  type FileRef,
  type MyDoubts,
  type SimilarDoubt,
  type SyllabusProgress,
} from '@coaching/types';
import { useQueries } from '@tanstack/react-query';
import { useState } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { errorMessage, useApi } from '../api';
import { ChildSwitcher, useFamily, useForChild, useGet, useWrite } from '../hooks';
import { doubtsInboxPath } from '../logic';
import { useNav } from '../nav';
import { useUser } from '../session';
import { ink, radius, space, tones, useTheme, type Tone } from '../theme';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  Empty,
  ErrorNote,
  Field,
  Notice,
  Row,
  Screen,
  Section,
  Segmented,
  Skeleton,
  T,
} from '../ui';
import { AttachButton } from './Files';
import { Attachments, VoiceRecorder } from './Media';

const MINE = '/me/doubts';

const STATUS_TONE: Record<DoubtStatus, Tone> = { open: 'warn', answered: 'info', resolved: 'good' };

function ago(iso: string): string {
  const mins = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const h = Math.round(mins / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

function SubjectDot({ color }: { color: string | null }) {
  return (
    <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color ?? ink[400] }} />
  );
}

function DoubtCard({ d, onPress, staff }: { d: Doubt; onPress: () => void; staff?: boolean }) {
  return (
    <Card onPress={onPress}>
      <View style={{ gap: space.sm }}>
        <Row>
          <SubjectDot color={d.subjectColor} />
          <T v="caption" style={{ flex: 1 }} numberOfLines={1}>
            {[staff ? d.studentName : null, d.subjectName, d.chapterName]
              .filter(Boolean)
              .join(' · ')}
          </T>
          <Badge label={DOUBT_STATUS_LABELS[d.status]} tone={STATUS_TONE[d.status]} />
        </Row>
        <T v="body" numberOfLines={3}>
          {d.text}
        </T>
        <T v="caption">
          {[
            d.status === 'open' ? `Asked ${ago(d.createdAt)}` : `Updated ${ago(d.lastActivityAt)}`,
            d.hasFiles ? 'with photo' : null,
            d.messages > 1 ? `${d.messages} messages` : null,
            !staff && d.assignedToName ? d.assignedToName : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </T>
      </View>
    </Card>
  );
}

// ---------------- Students and parents ----------------

export function MyDoubtsScreen() {
  const nav = useNav();
  const q = useGet<MyDoubts>(MINE, { refetchInterval: 60_000 });
  const student = useForChild(q.data?.students);
  const items = student?.items ?? [];
  const waiting = items.filter((d) => d.status === 'open').length;
  const answered = items.filter((d) => d.status === 'answered').length;
  const openThread = (d: Doubt) =>
    nav.push(d.subjectName, () => <DoubtThreadScreen id={d.id} staff={false} />);

  return (
    <Screen
      title="Doubts"
      subtitle="Ask your teacher, with a photo of your working or a voice note."
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <ChildSwitcher />
      <Button
        label="Ask a doubt"
        icon="add-circle-outline"
        onPress={() => nav.push('Ask a doubt', () => <AskDoubtScreen />)}
      />
      {answered ? (
        <Notice tone="info" icon="chatbubble-ellipses-outline">
          {answered === 1
            ? 'Your teacher answered a doubt. Open it, and mark it resolved once it makes sense.'
            : `Your teachers answered ${answered} doubts. Open each, and mark it resolved once it makes sense.`}
        </Notice>
      ) : null}
      {q.isError ? (
        <ErrorNote message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <Skeleton />
      ) : items.length ? (
        <Section title={waiting ? `${waiting} waiting for an answer` : 'Your doubts'}>
          <View style={{ gap: space.md }}>
            {items.map((d) => (
              <DoubtCard key={d.id} d={d} onPress={() => openThread(d)} />
            ))}
          </View>
        </Section>
      ) : (
        <Empty
          icon="help-buoy-outline"
          title="No doubts yet"
          body="Stuck on a question? Ask here. It goes to the teacher who takes that subject in your batch."
        />
      )}
    </Screen>
  );
}

interface SubjectOption {
  id: number;
  name: string;
  color: string | null;
  chapters: Array<{ id: number; name: string }>;
}

function mergeSubjects(results: Array<{ data?: SyllabusProgress; isPending: boolean }>) {
  const map = new Map<number, SubjectOption>();
  for (const r of results) {
    for (const s of r.data?.subjects ?? []) {
      const cur = map.get(s.subjectId) ?? {
        id: s.subjectId,
        name: s.subjectName,
        color: s.subjectColor,
        chapters: [],
      };
      for (const c of s.chapters) {
        if (!cur.chapters.some((x) => x.id === c.id)) cur.chapters.push({ id: c.id, name: c.name });
      }
      map.set(s.subjectId, cur);
    }
  }
  return {
    subjects: [...map.values()].sort((a, b) => a.name.localeCompare(b.name)),
    loading: results.some((r) => r.isPending),
  };
}

/** Subjects and chapters of the student's batches, from the syllabus they already see. */
function useSubjects(batchIds: number[]): { subjects: SubjectOption[]; loading: boolean } {
  const api = useApi();
  return useQueries({
    queries: batchIds.map((id) => ({
      queryKey: [`/batches/${id}/syllabus`],
      queryFn: () => api.get<SyllabusProgress>(`/batches/${id}/syllabus`),
    })),
    combine: mergeSubjects,
  });
}

export function AskDoubtScreen() {
  const api = useApi();
  const nav = useNav();
  const theme = useTheme();
  const { children, childId } = useFamily();
  const user = useUser();
  const child = children.find((c) => c.id === childId);
  const { subjects, loading } = useSubjects((child?.batches ?? []).map((b) => b.id));
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const [chapterId, setChapterId] = useState<number | null>(null);
  const [text, setText] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);
  const [similar, setSimilar] = useState<SimilarDoubt[] | null>(null);
  const subject = subjects.find((s) => s.id === subjectId);

  const check = useWrite(
    () =>
      api.post<{ items: SimilarDoubt[] }>('/doubts/similar', {
        subjectId: subjectId!,
        chapterId,
        text: text.trim(),
      }),
    { onDone: (r) => setSimilar(r.items) },
  );
  const ask = useWrite(
    () =>
      api.post<DoubtDetail>('/doubts', {
        studentId: user.role === 'parent' ? (childId ?? undefined) : undefined,
        subjectId: subjectId!,
        chapterId,
        text: text.trim(),
        fileIds: files.map((f) => f.id),
      }),
    {
      invalidate: [[MINE]],
      onDone: (d) => {
        nav.pop();
        nav.push(d.subjectName, () => <DoubtThreadScreen id={d.id} staff={false} />);
      },
    },
  );

  const ready = subjectId !== null && text.trim().length >= 3;
  const submit = () => {
    if (similar === null && text.trim().length >= 3) return check.mutate(undefined);
    ask.mutate(undefined);
  };

  return (
    <Screen>
      {children.length > 1 ? <ChildSwitcher /> : null}
      <Section title="Subject">
        {loading ? (
          <Skeleton height={40} />
        ) : subjects.length ? (
          <Row style={{ flexWrap: 'wrap' }}>
            {subjects.map((s) => (
              <Chip
                key={s.id}
                label={s.name}
                active={s.id === subjectId}
                onPress={() => {
                  setSubjectId(s.id);
                  setChapterId(null);
                  setSimilar(null);
                }}
              />
            ))}
          </Row>
        ) : (
          <T v="small">You need to be in a batch to ask a doubt.</T>
        )}
      </Section>
      {subject?.chapters.length ? (
        <Section title="Chapter (if you know it)">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: space.sm }}
          >
            {subject.chapters.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                active={c.id === chapterId}
                onPress={() => {
                  setChapterId(c.id === chapterId ? null : c.id);
                  setSimilar(null);
                }}
              />
            ))}
          </ScrollView>
        </Section>
      ) : null}
      <Field
        label="Your doubt"
        placeholder="Write the question and where you got stuck."
        multiline
        value={text}
        onChangeText={(v) => {
          setText(v);
          setSimilar(null);
        }}
        style={{ minHeight: 120, textAlignVertical: 'top' }}
        maxLength={2000}
      />
      <Attachments files={files} />
      {files.length ? (
        <Button
          label="Remove attachments"
          icon="trash-outline"
          variant="ghost"
          onPress={() => setFiles([])}
        />
      ) : null}
      <Row style={{ flexWrap: 'wrap' }}>
        <AttachButton
          disabled={files.length >= 5}
          onAdded={(f) => setFiles((cur) => [...cur, ...f].slice(0, 5))}
        />
        <VoiceRecorder
          disabled={files.length >= 5}
          onAdded={(f) => setFiles((cur) => [...cur, f].slice(0, 5))}
        />
      </Row>

      {similar?.length ? (
        <Section title="Answered before">
          <T v="small">These look like your doubt. If one answers it, you don’t need to wait.</T>
          <View style={{ gap: space.md, marginTop: space.sm }}>
            {similar.map((s) => (
              <Card key={s.id}>
                <T v="small" style={{ fontWeight: '600', color: ink[800] }}>
                  {s.text}
                </T>
                {s.answer ? (
                  <View
                    style={{
                      marginTop: space.sm,
                      padding: space.md,
                      borderRadius: radius.md,
                      backgroundColor: theme.brand[50],
                    }}
                  >
                    <T v="small" color={theme.brand[800]}>
                      {s.answer}
                    </T>
                    {s.answeredByName ? <T v="caption">{s.answeredByName}</T> : null}
                  </View>
                ) : (
                  <T v="caption">Answered with a photo or voice note.</T>
                )}
              </Card>
            ))}
          </View>
        </Section>
      ) : similar ? (
        <T v="caption">No answered doubts look like this one, so your teacher will answer it.</T>
      ) : null}

      <Button
        label={
          similar === null
            ? 'Continue'
            : similar.length
              ? 'Still ask my teacher'
              : 'Send to my teacher'
        }
        icon={similar === null ? 'arrow-forward' : 'send'}
        loading={check.isPending || ask.isPending}
        disabled={!ready}
        onPress={submit}
      />
    </Screen>
  );
}

// ---------------- The conversation ----------------

function Bubble({ m, mine }: { m: DoubtMessage; mine: boolean }) {
  const theme = useTheme();
  return (
    <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}>
      <View
        style={{
          maxWidth: '88%',
          padding: space.md,
          gap: space.sm,
          borderRadius: radius.lg,
          borderTopRightRadius: mine ? 4 : radius.lg,
          borderTopLeftRadius: mine ? radius.lg : 4,
          backgroundColor: mine ? theme.brand[600] : '#fff',
          borderWidth: mine ? 0 : 1,
          borderColor: ink[200],
        }}
      >
        {m.body ? (
          <T v="body" color={mine ? '#fff' : ink[800]}>
            {m.body}
          </T>
        ) : null}
        <Attachments files={m.files} light={mine} />
      </View>
      <T v="caption">
        {m.authorName} · {ago(m.createdAt)}
      </T>
    </View>
  );
}

export function DoubtThreadScreen({ id, staff }: { id: number; staff: boolean }) {
  const api = useApi();
  const nav = useNav();
  const user = useUser();
  const q = useGet<DoubtDetail>(`/doubts/${id}`, { refetchInterval: 30_000 });
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<FileRef[]>([]);
  const lists = [[`/doubts/${id}`], [MINE], [doubtsInboxPath(user.role)]];

  const reply = useWrite(
    () =>
      api.post<DoubtDetail>(`/doubts/${id}/reply`, {
        body: body.trim() || null,
        fileIds: files.map((f) => f.id),
      }),
    {
      invalidate: lists,
      onDone: () => {
        setBody('');
        setFiles([]);
      },
    },
  );
  const resolve = useWrite(() => api.post<DoubtDetail>(`/doubts/${id}/resolve`, {}), {
    invalidate: lists,
  });
  const withdraw = useWrite(() => api.del(`/doubts/${id}`), {
    invalidate: lists,
    onDone: () => nav.pop(),
  });

  if (q.isError) {
    return (
      <Screen>
        <ErrorNote message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      </Screen>
    );
  }
  const d = q.data;
  if (!d) {
    return (
      <Screen>
        <Skeleton />
        <Skeleton />
      </Screen>
    );
  }

  const confirmWithdraw = () =>
    Alert.alert('Take back this doubt?', 'Your teacher will no longer see it.', [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Take it back', style: 'destructive', onPress: () => withdraw.mutate(undefined) },
    ]);

  return (
    <Screen onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <View style={{ gap: space.xs }}>
        <Row>
          <Badge label={DOUBT_STATUS_LABELS[d.status]} tone={STATUS_TONE[d.status]} />
          <T v="caption" style={{ flex: 1 }} numberOfLines={1}>
            {[d.subjectName, d.chapterName].filter(Boolean).join(' · ')}
          </T>
        </Row>
        {staff ? (
          <Row>
            <Avatar name={d.studentName} size={28} />
            <T v="small">
              {d.studentName}
              {d.batchName ? ` · ${d.batchName}` : ''}
            </T>
          </Row>
        ) : d.assignedToName ? (
          <T v="small">With {d.assignedToName}</T>
        ) : null}
      </View>

      <View style={{ gap: space.lg }}>
        {d.thread.map((m) => (
          <Bubble key={m.id} m={m} mine={staff ? m.fromStaff : !m.fromStaff} />
        ))}
      </View>

      {staff && d.similar?.length ? (
        <Section title="Answered before">
          <View style={{ gap: space.sm }}>
            {d.similar.slice(0, 3).map((s) => (
              <Card key={s.id}>
                <T v="small" numberOfLines={2} style={{ fontWeight: '600', color: ink[800] }}>
                  {s.text}
                </T>
                {s.answer ? (
                  <>
                    <T v="small" numberOfLines={3}>
                      {s.answer}
                    </T>
                    <Button
                      label="Use this answer"
                      variant="ghost"
                      icon="copy-outline"
                      onPress={() => setBody(s.answer!)}
                    />
                  </>
                ) : null}
              </Card>
            ))}
          </View>
        </Section>
      ) : null}

      {!staff && d.status === 'answered' ? (
        <Card style={{ backgroundColor: tones.good.bg, borderColor: tones.good.bg }}>
          <T v="label" color={tones.good.fg}>
            Does this answer your doubt?
          </T>
          <Row style={{ marginTop: space.sm }}>
            <Button
              label="Yes, resolved"
              icon="checkmark-circle"
              loading={resolve.isPending}
              onPress={() => resolve.mutate(undefined)}
            />
          </Row>
          <T v="caption" style={{ marginTop: space.sm }}>
            Not yet? Write what is still unclear below.
          </T>
        </Card>
      ) : null}

      {d.status !== 'resolved' || staff ? (
        <Card>
          <View style={{ gap: space.md }}>
            <Field
              placeholder={staff ? 'Write your answer' : 'Add more detail or ask again'}
              multiline
              value={body}
              onChangeText={setBody}
              style={{ minHeight: 90, textAlignVertical: 'top' }}
              maxLength={4000}
            />
            <Attachments files={files} />
            <Row style={{ flexWrap: 'wrap' }}>
              <AttachButton
                disabled={files.length >= 5}
                onAdded={(f) => setFiles((cur) => [...cur, ...f].slice(0, 5))}
              />
              <VoiceRecorder
                disabled={files.length >= 5}
                onAdded={(f) => setFiles((cur) => [...cur, f].slice(0, 5))}
              />
            </Row>
            <Button
              label={staff ? 'Send answer' : 'Send'}
              icon="send"
              loading={reply.isPending}
              disabled={!body.trim() && !files.length}
              onPress={() => reply.mutate(undefined)}
            />
          </View>
        </Card>
      ) : (
        <T v="caption">Resolved. Ask a new doubt if something else comes up.</T>
      )}

      {staff && d.status !== 'resolved' ? (
        <Button
          label="Mark resolved"
          variant="ghost"
          icon="checkmark-done"
          loading={resolve.isPending}
          onPress={() => resolve.mutate(undefined)}
        />
      ) : null}
      {!staff &&
      d.status === 'open' &&
      d.thread.every((m) => !m.fromStaff) &&
      d.thread[0]?.authorId === user.id ? (
        <Button
          label="Take back this doubt"
          variant="ghost"
          icon="trash-outline"
          loading={withdraw.isPending}
          onPress={confirmWithdraw}
        />
      ) : null}
    </Screen>
  );
}

// ---------------- Teachers ----------------

export function TeacherDoubtsScreen() {
  const nav = useNav();
  const user = useUser();
  const [status, setStatus] = useState<DoubtStatus>('open');
  const q = useGet<{ items: Doubt[] }>(doubtsInboxPath(user.role), { refetchInterval: 60_000 });
  const items = q.data?.items ?? [];
  const shown = items.filter((d) => d.status === status);
  const count = (s: DoubtStatus) => items.filter((d) => d.status === s).length;
  return (
    <Screen
      title="Doubts"
      subtitle={
        user.role === 'teacher'
          ? 'Oldest first. Each one is from a student in your batches.'
          : 'Oldest first. Every doubt from every batch.'
      }
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <Segmented<DoubtStatus>
        value={status}
        onChange={setStatus}
        options={[
          { value: 'open', label: `Waiting ${count('open') || ''}`.trim() },
          { value: 'answered', label: 'Answered' },
          { value: 'resolved', label: 'Resolved' },
        ]}
      />
      {q.isError ? (
        <ErrorNote message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : q.isPending ? (
        <>
          <Skeleton />
          <Skeleton />
        </>
      ) : shown.length ? (
        <View style={{ gap: space.md }}>
          {shown.map((d) => (
            <DoubtCard
              key={d.id}
              d={d}
              staff
              onPress={() => nav.push(d.studentName, () => <DoubtThreadScreen id={d.id} staff />)}
            />
          ))}
        </View>
      ) : (
        <Empty
          icon="checkmark-done-circle-outline"
          title={status === 'open' ? 'All caught up' : 'Nothing here yet'}
          body={status === 'open' ? 'New doubts from your students show up here.' : undefined}
        />
      )}
    </Screen>
  );
}
