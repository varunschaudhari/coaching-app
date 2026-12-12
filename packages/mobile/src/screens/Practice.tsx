import type {
  Answer,
  ChapterStat,
  MyPractice,
  PracticeFeedback,
  PracticeSet,
} from '@coaching/types';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useApi } from '../api';
import { ChildSwitcher, useFamily, useForChild, useGet, useWrite } from '../hooks';
import { plainMaths, toggleOption } from '../logic';
import { useNav } from '../nav';
import { ink, radius, space, tones, useTheme } from '../theme';
import {
  Badge,
  Button,
  Card,
  Chip,
  Empty,
  ErrorNote,
  IconTile,
  Notice,
  Progress,
  Row,
  Screen,
  Section,
  Skeleton,
  T,
} from '../ui';
import { NumericAnswer } from './Tests';

function accuracyTone(a: number | null) {
  if (a === null) return 'none' as const;
  return a >= 75 ? ('good' as const) : a >= 60 ? ('warn' as const) : ('bad' as const);
}

/** Weak chapters and a quick way to practise them, for students and parents. */
export function PracticeScreen() {
  const nav = useNav();
  const api = useApi();
  const { childId } = useFamily();
  const q = useGet<MyPractice>('/me/practice');
  const me = useForChild(q.data?.students);
  const [subjectId, setSubjectId] = useState<number | null>(null);
  const subject = subjectId ?? me?.subjects[0]?.id ?? null;
  const open = (set: PracticeSet) =>
    nav.push(set.subjectName, () => <PracticeSetScreen id={set.id} />);
  const start = useWrite(
    (input: { subjectId: number; chapterIds: number[] }) =>
      api.post<PracticeSet>('/me/practice', {
        ...input,
        count: 10,
        ...(childId ? { studentId: childId } : {}),
      }),
    { invalidate: [['/me/practice']], onDone: open },
  );
  const practise = (c: Pick<ChapterStat, 'subjectId' | 'chapterId'>) =>
    start.mutate({ subjectId: c.subjectId, chapterIds: c.chapterId ? [c.chapterId] : [] });

  return (
    <Screen
      title="Practice"
      subtitle="Ten questions at a time, checked as you go"
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      <ChildSwitcher />
      {q.isError ? (
        <ErrorNote message="Couldn't load practice." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <Skeleton />
      ) : !me ? (
        <Empty icon="barbell-outline" title="Nothing to practise yet" />
      ) : (
        <>
          <Section title="Chapters to work on">
            {me.weak.length ? (
              <View style={{ gap: space.sm }}>
                {me.weak.map((c) => (
                  <Card key={`${c.subjectId}:${c.chapterId}`}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <T v="heading" numberOfLines={1}>
                          {c.chapterName}
                        </T>
                        <T v="small">
                          {c.subjectName} · {c.correct} of {c.attempted} right
                        </T>
                      </View>
                      <Badge label={`${c.accuracy}%`} tone={accuracyTone(c.accuracy)} />
                    </Row>
                    <Progress
                      value={(c.accuracy ?? 0) / 100}
                      color={tones[accuracyTone(c.accuracy)].solid}
                    />
                    <Button
                      label="Practise this chapter"
                      icon="barbell-outline"
                      size="md"
                      variant="secondary"
                      loading={start.isPending}
                      onPress={() => practise(c)}
                      style={{ marginTop: space.md }}
                    />
                  </Card>
                ))}
              </View>
            ) : (
              <Notice tone="good" icon="sparkles-outline">
                No weak chapters so far. They show here after online tests and practice.
              </Notice>
            )}
          </Section>

          <Section title="Practise a subject">
            <Card>
              <Row style={{ flexWrap: 'wrap' }} gap={space.sm}>
                {me.subjects.map((s) => (
                  <Chip
                    key={s.id}
                    label={s.name}
                    active={s.id === subject}
                    onPress={() => setSubjectId(s.id)}
                  />
                ))}
              </Row>
              <Button
                label="Start 10 questions"
                icon="play-outline"
                loading={start.isPending}
                disabled={!subject}
                onPress={() => subject && start.mutate({ subjectId: subject, chapterIds: [] })}
                style={{ marginTop: space.md }}
              />
            </Card>
          </Section>

          {me.recent.length ? (
            <Section title="Recent practice">
              <View style={{ gap: space.sm }}>
                {me.recent.map((r) => (
                  <Card
                    key={r.id}
                    onPress={() => nav.push(r.subjectName, () => <PracticeSetScreen id={r.id} />)}
                  >
                    <Row style={{ justifyContent: 'space-between' }}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <T v="heading" numberOfLines={1}>
                          {r.chapterNames.length ? r.chapterNames.join(', ') : r.subjectName}
                        </T>
                        <T v="small">
                          {r.completedAt
                            ? `${r.correct} of ${r.total} right`
                            : `${r.answered} of ${r.total} done · tap to carry on`}
                        </T>
                      </View>
                      <Badge
                        label={
                          r.completedAt ? `${Math.round((r.correct / r.total) * 100)}%` : 'Open'
                        }
                        tone={r.completedAt ? accuracyTone((r.correct / r.total) * 100) : 'info'}
                      />
                    </Row>
                  </Card>
                ))}
              </View>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/** One question at a time; each answer is checked straight away with the solution. */
export function PracticeSetScreen({ id }: { id: number }) {
  const q = useGet<PracticeSet>(`/practice/${id}`);
  if (q.isError)
    return (
      <ErrorNote message="Couldn't load this practice set." onRetry={() => void q.refetch()} />
    );
  if (!q.data) return <Skeleton />;
  return <PracticeRun set={q.data} />;
}

function PracticeRun({ set }: { set: PracticeSet }) {
  const theme = useTheme();
  const api = useApi();
  const nav = useNav();
  const firstOpen = set.questions.findIndex((x) => !x.answered);
  const [index, setIndex] = useState(firstOpen < 0 ? set.questions.length : firstOpen);
  const [answers, setAnswers] = useState<Record<number, Answer>>({});
  const [feedback, setFeedback] = useState<Record<number, PracticeFeedback>>(() =>
    Object.fromEntries(set.questions.filter((x) => x.answered).map((x) => [x.id, x.answered!])),
  );
  const check = useWrite(
    (input: { questionId: number; answer: Answer }) =>
      api.post<PracticeFeedback>(`/practice/${set.id}/answer`, input),
    {
      invalidate: [['/me/practice']],
      onDone: (f) => setFeedback((m) => ({ ...m, [set.questions[index]!.id]: f })),
    },
  );
  const done = Object.values(feedback);
  const right = done.filter((f) => f.correct).length;

  if (index >= set.questions.length) {
    const pct = Math.round((right / set.questions.length) * 100);
    return (
      <Screen title="Done" subtitle={set.chapterNames.join(', ') || set.subjectName}>
        <Card style={{ alignItems: 'center', paddingVertical: space.xl }}>
          <IconTile
            name={pct >= 75 ? 'trophy-outline' : 'barbell-outline'}
            tone={pct >= 75 ? 'good' : 'warn'}
            size={64}
          />
          <T v="display" style={{ marginTop: space.md }}>
            {right} / {set.questions.length}
          </T>
          <T v="small">
            {pct >= 75
              ? 'Well done.'
              : pct >= 50
                ? 'Getting there. Read the solutions you missed.'
                : 'Keep at it. Go through the solutions, then try another set.'}
          </T>
        </Card>
        <Section title="Review">
          <View style={{ gap: space.sm }}>
            {set.questions.map((qn, i) => {
              const f = feedback[qn.id];
              return (
                <Card key={qn.id} onPress={() => setIndex(i)}>
                  <Row>
                    <IconTile
                      name={f?.correct ? 'checkmark' : 'close'}
                      tone={f?.correct ? 'good' : 'bad'}
                    />
                    <T v="small" numberOfLines={2} style={{ flex: 1 }}>
                      {i + 1}. {plainMaths(qn.text)}
                    </T>
                  </Row>
                </Card>
              );
            })}
          </View>
        </Section>
        <Button
          label="Back to practice"
          variant="secondary"
          onPress={() => nav.pop()}
          style={{ marginTop: space.lg }}
        />
      </Screen>
    );
  }

  const qn = set.questions[index]!;
  const f = feedback[qn.id];
  const current = f ? f.answer : answers[qn.id];
  const ready =
    current !== undefined && current !== null && !(Array.isArray(current) && !current.length);
  const optionState = (key: string) => {
    const chosen = Array.isArray(current) && (current as string[]).includes(key);
    if (!f) return chosen ? 'chosen' : 'idle';
    if (f.correctOptions.includes(key as never)) return 'right';
    return chosen ? 'wrong' : 'idle';
  };

  return (
    <Screen
      title={`Question ${index + 1} of ${set.questions.length}`}
      subtitle={qn.chapterName ?? set.subjectName}
    >
      <Progress value={done.length / set.questions.length} color={theme.brand[600]} />
      <Card style={{ marginTop: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="label">{qn.difficulty[0]!.toUpperCase() + qn.difficulty.slice(1)}</T>
          <T v="caption">{right} right so far</T>
        </Row>
        <T v="body" style={{ marginTop: space.md, fontSize: 17, lineHeight: 25 }}>
          {plainMaths(qn.text)}
        </T>
        {qn.type === 'multiple' ? (
          <T v="caption" style={{ marginTop: space.sm }}>
            More than one option can be right.
          </T>
        ) : null}
        <View style={{ marginTop: space.lg, gap: space.sm }}>
          {qn.options.map((o) => {
            const st = optionState(o.key);
            const color = st === 'right' ? tones.good : st === 'wrong' ? tones.bad : null;
            const on = st === 'chosen';
            return (
              <Pressable
                key={o.key}
                disabled={!!f}
                onPress={() =>
                  setAnswers((m) => ({ ...m, [qn.id]: toggleOption(qn.type, current, o.key) }))
                }
                accessibilityRole={qn.type === 'single' ? 'radio' : 'checkbox'}
                accessibilityState={{ checked: on || st === 'wrong' }}
                style={{
                  flexDirection: 'row',
                  gap: space.md,
                  alignItems: 'center',
                  padding: space.md,
                  borderRadius: radius.md,
                  borderWidth: on || color ? 2 : 1,
                  borderColor: color ? color.solid : on ? theme.brand[600] : ink[200],
                  backgroundColor: color ? color.bg : on ? theme.brand[50] : '#fff',
                }}
              >
                <View
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: qn.type === 'single' ? 14 : 6,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: color ? color.solid : on ? theme.brand[600] : ink[100],
                  }}
                >
                  <T
                    v="small"
                    color={color || on ? '#fff' : ink[700]}
                    style={{ fontWeight: '700' }}
                  >
                    {o.key}
                  </T>
                </View>
                <T v="body" style={{ flex: 1 }}>
                  {plainMaths(o.text)}
                </T>
              </Pressable>
            );
          })}
          {qn.type === 'numeric' ? (
            f ? (
              <T v="body">
                Your answer:{' '}
                <T v="body" style={{ fontWeight: '700' }}>
                  {String(f.answer)}
                </T>
              </T>
            ) : (
              <NumericAnswer
                key={qn.id}
                value={typeof current === 'number' ? current : null}
                onChange={(n) => setAnswers((m) => ({ ...m, [qn.id]: n }))}
              />
            )
          ) : null}
        </View>
      </Card>

      {f ? (
        <View style={{ marginTop: space.md, gap: space.md }}>
          <Notice
            tone={f.correct ? 'good' : 'bad'}
            icon={f.correct ? 'checkmark-circle' : 'close-circle'}
          >
            {f.correct
              ? 'Correct.'
              : `Not quite. The answer is ${
                  qn.type === 'numeric' ? f.numericAnswer : f.correctOptions.join(', ')
                }.`}
          </Notice>
          {f.solution ? (
            <Card>
              <T v="label">Solution</T>
              <T v="body" style={{ marginTop: space.sm }}>
                {plainMaths(f.solution)}
              </T>
            </Card>
          ) : null}
          <Button
            label={index + 1 < set.questions.length ? 'Next question' : 'See my score'}
            icon="arrow-forward"
            onPress={() => setIndex(index + 1)}
          />
        </View>
      ) : (
        <Button
          label="Check answer"
          disabled={!ready}
          loading={check.isPending}
          onPress={() => check.mutate({ questionId: qn.id, answer: current! })}
          style={{ marginTop: space.md }}
        />
      )}
    </Screen>
  );
}
