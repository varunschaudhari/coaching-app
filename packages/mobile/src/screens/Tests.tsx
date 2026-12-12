import type { Answer, Attempt, MyTests, PaperQuestion, StudentTestResult } from '@coaching/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { errorMessage, useApi } from '../api';
import { ChildSwitcher, useForChild, useGet } from '../hooks';
import {
  countdown,
  formatDate,
  formatTime,
  paperSummary,
  parseNumeric,
  plainMaths,
  questionState,
  relativeDay,
  todayIst,
  toggleOption,
  type QuestionState,
} from '../logic';
import { useNav } from '../nav';
import { ink, radius, space, tones, useTheme } from '../theme';
import {
  Badge,
  Button,
  Card,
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
  Skeleton,
  Stat,
  T,
} from '../ui';

function percentTone(p: number | null) {
  if (p === null) return 'none' as const;
  if (p >= 75) return 'good' as const;
  if (p >= 40) return 'warn' as const;
  return 'bad' as const;
}

export function TestsScreen({ canAttempt }: { canAttempt: boolean }) {
  const q = useGet<MyTests>('/me/tests');
  const me = useForChild(q.data?.students);
  const nav = useNav();
  const qc = useQueryClient();
  const api = useApi();
  const today = todayIst();
  const [starting, setStarting] = useState<number | null>(null);

  const start = async (testId: number, name: string) => {
    setStarting(testId);
    try {
      const a = await api.post<Attempt>(`/tests/${testId}/attempt`);
      await qc.invalidateQueries({ queryKey: ['/me/tests'] });
      nav.push(name, () => <AttemptScreen id={a.id} />);
    } catch (e) {
      Alert.alert('Could not open the test', errorMessage(e));
    } finally {
      setStarting(null);
    }
  };

  const upcoming = me?.upcoming ?? [];
  const results = me?.results ?? [];
  return (
    <Screen title="Tests" onRefresh={() => void q.refetch()} refreshing={q.isRefetching}>
      <ChildSwitcher />
      {q.isError ? (
        <ErrorNote message="Couldn't load tests." onRetry={() => void q.refetch()} />
      ) : null}
      {q.isPending ? (
        <Skeleton height={140} />
      ) : (
        <>
          <Section title="Coming up">
            {!upcoming.length ? (
              <Card>
                <Empty icon="calendar-clear-outline" title="No tests scheduled" />
              </Card>
            ) : (
              <View style={{ gap: space.md }}>
                {upcoming.map((t) => (
                  <Card key={t.id}>
                    <Row style={{ alignItems: 'flex-start' }}>
                      <IconTile
                        name={
                          t.mode === 'online' ? 'phone-portrait-outline' : 'document-text-outline'
                        }
                        tone="brand"
                      />
                      <View style={{ flex: 1 }}>
                        <T v="heading">{t.name}</T>
                        <T v="small">
                          {relativeDay(t.date, today)}
                          {t.startTime ? `, ${formatTime(t.startTime)}` : ''} · {t.durationMinutes}{' '}
                          min · {t.maxMarks} marks
                        </T>
                        <T v="caption">{t.subjects.map((s) => s.subjectName).join(', ')}</T>
                      </View>
                      <Badge
                        label={t.mode === 'online' ? 'Online' : 'In class'}
                        tone={t.mode === 'online' ? 'info' : 'none'}
                      />
                    </Row>
                    {t.mode === 'online' && canAttempt ? (
                      t.submitted ? (
                        <Notice tone="good" icon="checkmark-circle">
                          Submitted. Results show here once your teacher publishes them.
                        </Notice>
                      ) : t.open ? (
                        <Button
                          label={t.attemptId ? 'Resume test' : 'Start test'}
                          icon="play"
                          style={{ marginTop: space.md }}
                          loading={starting === t.id}
                          disabled={starting !== null}
                          onPress={() =>
                            t.attemptId
                              ? nav.push(t.name, () => <AttemptScreen id={t.attemptId!} />)
                              : Alert.alert(
                                  'Start the test?',
                                  `You will have ${t.durationMinutes} minutes. The timer keeps running even if you close the app.`,
                                  [
                                    { text: 'Not yet', style: 'cancel' },
                                    { text: 'Start', onPress: () => void start(t.id, t.name) },
                                  ],
                                )
                          }
                        />
                      ) : (
                        <T v="caption" style={{ marginTop: space.md }}>
                          You can start it here when it opens.
                        </T>
                      )
                    ) : null}
                  </Card>
                ))}
              </View>
            )}
          </Section>
          <Section title="Results">
            {!results.length ? (
              <Card>
                <Empty icon="ribbon-outline" title="No results yet" />
              </Card>
            ) : (
              <Card padded={false}>
                {results.map((r, i) => (
                  <View key={r.testId}>
                    {i ? (
                      <View
                        style={{ height: 1, backgroundColor: ink[100], marginLeft: space.lg }}
                      />
                    ) : null}
                    <Pressable
                      onPress={() => nav.push(r.name, () => <ResultScreen r={r} />)}
                      style={({ pressed }) => [
                        { padding: space.lg, backgroundColor: pressed ? ink[50] : undefined },
                      ]}
                    >
                      <Row>
                        <View style={{ flex: 1 }}>
                          <T v="body" style={{ fontWeight: '600' }} numberOfLines={1}>
                            {r.name}
                          </T>
                          <T v="caption">
                            {formatDate(r.date)}
                            {r.rank ? ` · Rank ${r.rank} of ${r.outOf}` : ''}
                          </T>
                        </View>
                        {r.absent ? (
                          <Badge label="Absent" tone="bad" />
                        ) : (
                          <View style={{ alignItems: 'flex-end' }}>
                            <T v="heading" color={tones[percentTone(r.percent)].fg}>
                              {r.percent === null ? '-' : `${Math.round(r.percent)}%`}
                            </T>
                            <T v="caption">
                              {r.total ?? '-'} / {r.maxMarks}
                            </T>
                          </View>
                        )}
                      </Row>
                    </Pressable>
                  </View>
                ))}
              </Card>
            )}
          </Section>
        </>
      )}
    </Screen>
  );
}

export function ResultScreen({ r }: { r: StudentTestResult }) {
  const tone = percentTone(r.percent);
  return (
    <Screen>
      <Card style={{ alignItems: 'center' }}>
        <T v="caption">{formatDate(r.date)}</T>
        <T v="display" color={tones[tone].fg} style={{ marginTop: space.sm }}>
          {r.absent ? 'Absent' : r.percent === null ? '-' : `${Math.round(r.percent)}%`}
        </T>
        {!r.absent ? (
          <T v="body">
            {r.total ?? '-'} out of {r.maxMarks}
          </T>
        ) : null}
      </Card>
      {!r.absent ? (
        <Row style={{ marginTop: space.md }}>
          <Stat label="Rank" value={r.rank ? `${r.rank} / ${r.outOf}` : '-'} />
          <Stat
            label="Class average"
            value={r.classAverage === null ? '-' : `${Math.round(r.classAverage)}%`}
          />
        </Row>
      ) : null}
      <Section title="By subject">
        <Card>
          {r.subjects.map((s, i) => {
            const pct = s.marks === null || !s.maxMarks ? null : (s.marks / s.maxMarks) * 100;
            return (
              <View key={s.subjectId}>
                {i ? <Divider /> : null}
                <Row style={{ justifyContent: 'space-between', marginBottom: 6 }}>
                  <T v="body" style={{ fontWeight: '600' }}>
                    {s.subjectName}
                  </T>
                  <T v="body">
                    {s.marks ?? '-'} / {s.maxMarks}
                  </T>
                </Row>
                <Progress value={pct ?? 0} color={tones[percentTone(pct)].solid} />
              </View>
            );
          })}
        </Card>
      </Section>
    </Screen>
  );
}

// ---------------- Taking an online test ----------------

const PALETTE: Record<QuestionState, { bg: string; fg: string; border: string }> = {
  answered: { bg: tones.good.solid, fg: '#fff', border: tones.good.solid },
  answeredReview: { bg: '#7c3aed', fg: '#fff', border: '#7c3aed' },
  review: { bg: '#ede9fe', fg: '#5b21b6', border: '#c4b5fd' },
  skipped: { bg: '#fff', fg: ink[700], border: ink[300] },
};

export function AttemptScreen({ id }: { id: number }) {
  const q = useGet<Attempt>(`/attempts/${id}`);
  if (q.isError) {
    return (
      <Screen>
        <ErrorNote message="Couldn't open the test." onRetry={() => void q.refetch()} />
      </Screen>
    );
  }
  if (!q.data) {
    return (
      <Screen>
        <Skeleton height={320} />
      </Screen>
    );
  }
  return <Paper attempt={q.data} />;
}

function Paper({ attempt }: { attempt: Attempt }) {
  const api = useApi();
  const qc = useQueryClient();
  const nav = useNav();
  const theme = useTheme();
  const [answers, setAnswers] = useState<Record<number, Answer>>(attempt.answers);
  const [review, setReview] = useState<number[]>(attempt.review);
  const [index, setIndex] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(!!attempt.submittedAt);
  const dirty = useRef(new Set<number>());
  const latest = useRef({ answers, review });

  const endsAt = Date.parse(attempt.endsAt);
  const left = endsAt - now;
  const questions = attempt.questions;
  const qn: PaperQuestion | undefined = questions[index];

  const flush = async () => {
    if (!dirty.current.size) return true;
    const ids = [...dirty.current];
    dirty.current.clear();
    setSaving('saving');
    try {
      await api.put(`/attempts/${attempt.id}/answers`, {
        answers: ids.map((qid) => ({
          questionId: qid,
          answer: latest.current.answers[qid] ?? null,
          review: latest.current.review.includes(qid),
        })),
      });
      setSaving('saved');
      return true;
    } catch {
      for (const qid of ids) dirty.current.add(qid);
      setSaving('offline');
      return false;
    }
  };
  const flushRef = useRef(flush);

  const submit = async () => {
    setSubmitting(true);
    try {
      await flushRef.current();
      await api.post(`/attempts/${attempt.id}/submit`);
      await qc.invalidateQueries({ queryKey: ['/me/tests'] });
      setDone(true);
    } catch (e) {
      Alert.alert('Could not submit', `${errorMessage(e)} Your answers are saved; try again.`);
    } finally {
      setSubmitting(false);
    }
  };
  const submitRef = useRef(submit);
  // The timer reads these, so they always point at this render's values.
  useEffect(() => {
    latest.current = { answers, review };
    flushRef.current = flush;
    submitRef.current = submit;
  });

  // One clock: ticks the timer, saves every few seconds and submits when time is up.
  useEffect(() => {
    if (done) return;
    let ticks = 0;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      ticks++;
      if (t >= endsAt) {
        clearInterval(timer);
        void submitRef.current();
      } else if (ticks % 5 === 0) {
        void flushRef.current();
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      void flushRef.current();
    };
  }, [done, endsAt]);

  if (done) {
    return (
      <Screen>
        <Card style={{ alignItems: 'center', paddingVertical: space.xxl }}>
          <IconTile name="checkmark-done" tone="good" size={64} />
          <T v="title" style={{ marginTop: space.lg }}>
            Test submitted
          </T>
          <T v="body" style={{ textAlign: 'center', marginTop: space.sm }}>
            Your answers are in. Your score shows under Results once your teacher publishes it.
          </T>
          <Button
            label="Back to tests"
            style={{ marginTop: space.xl, alignSelf: 'stretch' }}
            onPress={nav.pop}
          />
        </Card>
      </Screen>
    );
  }
  if (!qn)
    return (
      <Screen>
        <Empty icon="alert-circle-outline" title="This test has no questions" />
      </Screen>
    );

  const set = (a: Answer) => {
    setAnswers((cur) => ({ ...cur, [qn.questionId]: a }));
    dirty.current.add(qn.questionId);
  };
  const toggleReview = () => {
    setReview((cur) =>
      cur.includes(qn.questionId)
        ? cur.filter((x) => x !== qn.questionId)
        : [...cur, qn.questionId],
    );
    dirty.current.add(qn.questionId);
  };
  const confirmSubmit = () => {
    const s = paperSummary(questions, answers, review);
    Alert.alert(
      'Submit the test?',
      `Answered ${s.answered} of ${questions.length}.${s.skipped ? ` ${s.skipped} not answered.` : ''}${s.review ? ` ${s.review} marked for review.` : ''} You can't change answers after submitting.`,
      [
        { text: 'Keep going', style: 'cancel' },
        { text: 'Submit', style: 'destructive', onPress: () => void submit() },
      ],
    );
  };

  const current = answers[qn.questionId];
  const low = left < 5 * 60_000;
  const marked = review.includes(qn.questionId);

  return (
    <Screen
      scroll
      footer={
        <Row>
          <Button
            label="Back"
            variant="secondary"
            size="md"
            icon="chevron-back"
            style={{ flex: 1 }}
            disabled={index === 0}
            onPress={() => setIndex((i) => i - 1)}
          />
          {index < questions.length - 1 ? (
            <Button
              label="Next"
              size="md"
              style={{ flex: 1 }}
              onPress={() => setIndex((i) => i + 1)}
            />
          ) : (
            <Button
              label="Submit"
              size="md"
              icon="send"
              style={{ flex: 1 }}
              loading={submitting}
              onPress={confirmSubmit}
            />
          )}
        </Row>
      }
    >
      <Card
        style={{
          backgroundColor: low ? tones.bad.bg : theme.brand[50],
          borderColor: low ? tones.bad.solid : theme.brand[100],
        }}
      >
        <Row style={{ justifyContent: 'space-between' }}>
          <View>
            <T v="caption">Time left</T>
            <T
              v="title"
              color={low ? tones.bad.fg : theme.brand[700]}
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {countdown(left)}
            </T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <T v="caption">
              {saving === 'saving'
                ? 'Saving…'
                : saving === 'saved'
                  ? 'All answers saved'
                  : saving === 'offline'
                    ? 'Offline, will retry'
                    : ' '}
            </T>
            <Button label="Submit" variant="ghost" size="md" onPress={confirmSubmit} />
          </View>
        </Row>
      </Card>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ marginVertical: space.md }}
        contentContainerStyle={{ gap: space.sm }}
      >
        {questions.map((x, i) => {
          const st = PALETTE[questionState(x, answers, review)];
          const active = i === index;
          return (
            <Pressable
              key={x.questionId}
              onPress={() => setIndex(i)}
              accessibilityLabel={`Question ${i + 1}`}
              style={{
                width: 36,
                height: 36,
                borderRadius: radius.sm,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: st.bg,
                borderWidth: active ? 2 : 1,
                borderColor: active ? theme.brand[600] : st.border,
              }}
            >
              <T v="small" color={st.fg} style={{ fontWeight: '700' }}>
                {i + 1}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <T v="label">
            Question {index + 1} of {questions.length} · {qn.subjectName}
          </T>
          <T v="caption">
            +{qn.marks}
            {qn.negative ? ` / −${qn.negative}` : ''}
          </T>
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
          {qn.type === 'single' || qn.type === 'multiple'
            ? qn.options.map((o) => {
                const on = Array.isArray(current) && (current as string[]).includes(o.key);
                return (
                  <Pressable
                    key={o.key}
                    onPress={() => set(toggleOption(qn.type, current, o.key))}
                    accessibilityRole={qn.type === 'single' ? 'radio' : 'checkbox'}
                    accessibilityState={{ checked: on }}
                    style={{
                      flexDirection: 'row',
                      gap: space.md,
                      alignItems: 'center',
                      padding: space.md,
                      borderRadius: radius.md,
                      borderWidth: on ? 2 : 1,
                      borderColor: on ? theme.brand[600] : ink[200],
                      backgroundColor: on ? theme.brand[50] : '#fff',
                    }}
                  >
                    <View
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: qn.type === 'single' ? 14 : 6,
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: on ? theme.brand[600] : ink[100],
                      }}
                    >
                      <T
                        v="small"
                        color={on ? theme.onBrand : ink[700]}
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
              })
            : null}
          {qn.type === 'numeric' ? (
            <NumericAnswer
              key={qn.questionId}
              value={typeof current === 'number' ? current : null}
              onChange={(n) => set(n)}
            />
          ) : null}
          {qn.type === 'subjective' ? (
            <Notice>Write this answer on paper. Your teacher marks it separately.</Notice>
          ) : null}
        </View>

        <Row style={{ marginTop: space.lg, justifyContent: 'space-between' }}>
          <Button
            label={marked ? 'Marked for review' : 'Mark for review'}
            icon={marked ? 'flag' : 'flag-outline'}
            variant="ghost"
            size="md"
            onPress={toggleReview}
          />
          {current !== undefined &&
          current !== null &&
          !(Array.isArray(current) && !current.length) ? (
            <Button label="Clear" variant="ghost" size="md" onPress={() => set(null)} />
          ) : null}
        </Row>
      </Card>
      <Row gap={space.lg} style={{ marginTop: space.md, flexWrap: 'wrap' }}>
        {(
          [
            ['answered', 'Answered'],
            ['review', 'For review'],
            ['answeredReview', 'Answered, for review'],
            ['skipped', 'Not answered'],
          ] as const
        ).map(([k, label]) => (
          <Row key={k} gap={6}>
            <View
              style={{
                width: 12,
                height: 12,
                borderRadius: 3,
                backgroundColor: PALETTE[k].bg,
                borderWidth: 1,
                borderColor: PALETTE[k].border,
              }}
            />
            <T v="caption">{label}</T>
          </Row>
        ))}
      </Row>
    </Screen>
  );
}

export function NumericAnswer({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (n: number | null) => void;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  return (
    <Field
      label="Your answer"
      placeholder="Type a number"
      keyboardType="numbers-and-punctuation"
      value={text}
      onChangeText={(t) => {
        setText(t);
        onChange(parseNumeric(t));
      }}
      error={text.trim() && parseNumeric(text) === null ? 'Enter a number, like 12.5 or -3' : null}
    />
  );
}
