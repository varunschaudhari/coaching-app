import {
  ATTENDANCE_LABELS,
  type AttendanceStatus,
  type Batch,
  type ClassSession,
  type Homework,
  type SessionAttendance,
} from '@coaching/types';
import { useMemo, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';
import { useApi } from '../api';
import { useGet, useWrite } from '../hooks';
import { helloKey, plural, useT } from '../i18n';
import { addDays, formatDate, formatTime, nextClass, nowHhmm, todayIst } from '../logic';
import { useNav } from '../nav';
import { TeacherQrScreen } from './Qr';
import { useUser } from '../session';
import { ink, space, tones, useTheme, type Tone } from '../theme';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  HeroHeader,
  Notice,
  QuickActions,
  Row,
  Screen,
  Section,
  Skeleton,
  Stat,
  T,
} from '../ui';
import { CheckHomeworkScreen } from './Homework';
import { LiveJoinButton } from './Live';
import { SyllabusScreen } from './Syllabus';
import { SessionCard } from './Timetable';

const CHOICES: Array<{ status: AttendanceStatus; short: string; tone: Tone }> = [
  { status: 'present', short: 'P', tone: 'good' },
  { status: 'absent', short: 'A', tone: 'bad' },
  { status: 'late', short: 'L', tone: 'warn' },
  { status: 'excused', short: 'E', tone: 'info' },
];

/** The batches a teacher has taught or will teach around now, from their own classes. */
export function useTeacherBatches() {
  const user = useUser();
  const today = todayIst();
  // A teacher's batches come from their classes; the super admin or owner sees every running batch.
  const teacher = user.role === 'teacher';
  const q = useGet<{ items: ClassSession[] }>(
    `/me/sessions?from=${addDays(today, -45)}&to=${addDays(today, 30)}`,
    { enabled: teacher },
  );
  const all = useGet<{ items: Batch[] }>('/batches?active=true', { enabled: !teacher });
  const batches = useMemo(() => {
    const m = new Map<number, string>();
    if (teacher) for (const s of q.data?.items ?? []) m.set(s.batchId, s.batchName);
    else for (const b of all.data?.items ?? []) m.set(b.id, b.name);
    return [...m.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [teacher, q.data, all.data]);
  return { batches, loading: teacher ? q.isPending : all.isPending };
}

export function TodayScreen() {
  const user = useUser();
  const t = useT();
  const theme = useTheme();
  const nav = useNav();
  const today = todayIst();
  const q = useGet<{ items: ClassSession[] }>(`/me/sessions?from=${today}&to=${today}`);
  const hw = useGet<{ items: Homework[] }>('/homework?when=open');
  const sessions = (q.data?.items ?? [])
    .slice()
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
  const now = nowHhmm();
  const next = nextClass(sessions, today, now);
  const toCheck = (hw.data?.items ?? []).filter(
    (h) => h.counts.submitted + h.counts.late > h.counts.checked,
  );
  const live = sessions.filter((s) => s.status !== 'cancelled');
  const open = (s: ClassSession) =>
    nav.push(`${s.subjectName} · ${s.batchName}`, () => <MarkAttendanceScreen sessionId={s.id} />);

  return (
    <Screen
      onRefresh={() => {
        void q.refetch();
        void hw.refetch();
      }}
      refreshing={q.isRefetching}
      header={
        <HeroHeader
          eyebrow={`${t(helloKey(new Date()))},`}
          title={user.name.split(' ')[0] ?? user.name}
          subtitle={
            live.length
              ? plural(t, live.length, 'mobile.classesOne', 'mobile.classesMany')
              : t('mobile.noClasses')
          }
        />
      }
    >
      <QuickActions
        actions={[
          {
            label: t('mobile.timetable'),
            icon: 'calendar-outline',
            tone: 'violet',
            onPress: () => nav.setTab('timetable'),
          },
          {
            label: t('mobile.homework'),
            icon: 'book-outline',
            tone: 'green',
            onPress: () => nav.setTab('homework'),
          },
          {
            label: t('mobile.doubts'),
            icon: 'help-buoy-outline',
            tone: 'amber',
            onPress: () => nav.setTab('doubts'),
          },
          {
            label: t('mobile.syllabus'),
            icon: 'library-outline',
            tone: 'teal',
            onPress: () => nav.push(t('mobile.syllabus'), () => <TeacherSyllabusScreen />),
          },
        ]}
      />
      {next ? (
        <Card style={{ borderColor: theme.brand[200] }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T v="label">{next.live ? 'Happening now' : 'Next class'}</T>
            <T v="small">
              {formatTime(next.session.startTime)} to {formatTime(next.session.endTime)}
            </T>
          </Row>
          <T v="title" style={{ marginTop: 4 }}>
            {next.session.subjectName}
          </T>
          <T v="small">
            {[next.session.batchName, next.session.live ? 'Online' : next.session.roomName]
              .filter(Boolean)
              .join(' · ')}
          </T>
          <LiveJoinButton session={next.session} />
          <Button
            label="Take attendance"
            icon="checkbox-outline"
            style={{ marginTop: space.md }}
            onPress={() => open(next.session)}
          />
        </Card>
      ) : null}

      <Section title="Today's classes">
        {q.isError ? (
          <ErrorNote message="Couldn't load today's classes." onRetry={() => void q.refetch()} />
        ) : null}
        {q.isPending ? (
          <Skeleton />
        ) : !sessions.length ? (
          <Card>
            <Empty icon="sunny-outline" title="Nothing scheduled today" />
          </Card>
        ) : (
          <View style={{ gap: space.sm }}>
            {sessions.map((s) => (
              <SessionCard
                key={s.id}
                s={s}
                onPress={s.status === 'cancelled' ? undefined : () => open(s)}
                right={s.status === 'completed' ? <Badge label="Marked" tone="good" /> : undefined}
              />
            ))}
          </View>
        )}
      </Section>

      {toCheck.length ? (
        <Section title="Homework to check">
          <View style={{ gap: space.sm }}>
            {toCheck.slice(0, 3).map((h) => (
              <Card
                key={h.id}
                onPress={() => nav.push('Check homework', () => <CheckHomeworkScreen id={h.id} />)}
              >
                <Row style={{ justifyContent: 'space-between' }}>
                  <View style={{ flex: 1 }}>
                    <T v="body" style={{ fontWeight: '600' }} numberOfLines={1}>
                      {h.title}
                    </T>
                    <T v="caption">
                      {h.subjectName} · due {formatDate(h.dueDate)}
                    </T>
                  </View>
                  <Badge
                    label={`${h.counts.submitted + h.counts.late - h.counts.checked} new`}
                    tone="warn"
                  />
                </Row>
              </Card>
            ))}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}

export function MarkAttendanceScreen({ sessionId }: { sessionId: number }) {
  const q = useGet<SessionAttendance>(`/attendance/sessions/${sessionId}`);
  const api = useApi();
  const nav = useNav();
  const [marks, setMarks] = useState<Record<number, AttendanceStatus>>({});
  const [loaded, setLoaded] = useState<SessionAttendance | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [noteFor, setNoteFor] = useState<number | null>(null);

  // Start from what was saved, again whenever fresh data comes in.
  if (q.data && q.data !== loaded) {
    setLoaded(q.data);
    setMarks(
      Object.fromEntries(
        q.data.students.filter((s) => s.status).map((s) => [s.studentId, s.status!]),
      ),
    );
    setNotes(
      Object.fromEntries(q.data.students.filter((s) => s.note).map((s) => [s.studentId, s.note!])),
    );
  }

  const save = useWrite(
    () =>
      api.put(`/attendance/sessions/${sessionId}`, {
        entries: (q.data?.students ?? [])
          .filter((s) => marks[s.studentId])
          .map((s) => ({
            studentId: s.studentId,
            status: marks[s.studentId],
            note: notes[s.studentId]?.trim() || null,
          })),
      }),
    {
      invalidate: [
        [`/attendance/sessions/${sessionId}`],
        [`/me/sessions?from=${todayIst()}&to=${todayIst()}`],
      ],
      onDone: () => {
        Alert.alert('Attendance saved', 'Parents of absent students are told by SMS or WhatsApp.');
        nav.pop();
      },
    },
  );

  const a = q.data;
  if (q.isError)
    return (
      <Screen>
        <ErrorNote message="Couldn't load the class." onRetry={() => void q.refetch()} />
      </Screen>
    );
  if (!a)
    return (
      <Screen>
        <Skeleton height={300} />
      </Screen>
    );

  const counts = { present: 0, absent: 0, late: 0, excused: 0 };
  for (const st of Object.values(marks)) counts[st]++;
  const unmarked = a.students.length - Object.keys(marks).length;
  const allPresent = () =>
    setMarks(
      Object.fromEntries(a.students.map((s) => [s.studentId, marks[s.studentId] ?? 'present'])),
    );

  return (
    <Screen
      footer={
        a.editable ? (
          <Button
            label={
              unmarked
                ? `Save (${unmarked} not marked)`
                : a.markedAt
                  ? 'Save changes'
                  : 'Save attendance'
            }
            icon="checkmark"
            loading={save.isPending}
            disabled={!Object.keys(marks).length}
            onPress={() => save.mutate(undefined)}
          />
        ) : undefined
      }
    >
      <Card>
        <T v="caption">
          {formatDate(a.session.date)} · {formatTime(a.session.startTime)} to{' '}
          {formatTime(a.session.endTime)}
        </T>
        <T v="heading">
          {a.session.subjectName} · {a.session.batchName}
        </T>
        {a.markedAt ? (
          <T v="caption" style={{ marginTop: 4 }}>
            Marked{a.markedByName ? ` by ${a.markedByName}` : ''}
          </T>
        ) : null}
        <Row style={{ marginTop: space.md }}>
          <Stat label="Present" value={String(counts.present + counts.late)} tone="good" />
          <Stat
            label="Absent"
            value={String(counts.absent)}
            tone={counts.absent ? 'bad' : undefined}
          />
          <Stat label="Not marked" value={String(unmarked)} />
        </Row>
      </Card>
      {a.editable && a.session.date === todayIst() ? (
        <Button
          label="Show QR code for students to scan"
          icon="qr-code-outline"
          variant="secondary"
          size="md"
          style={{ marginTop: space.md }}
          onPress={() =>
            nav.push('QR attendance', () => (
              <TeacherQrScreen
                sessionId={sessionId}
                title={`${a.session.subjectName} · ${a.session.batchName}`}
              />
            ))
          }
        />
      ) : null}
      {!a.editable ? (
        <Notice tone="warn">
          This class is too old to change. Ask the office if something is wrong.
        </Notice>
      ) : null}
      {a.editable && unmarked ? (
        <Button
          label="Mark everyone else present"
          icon="people"
          variant="secondary"
          size="md"
          style={{ marginTop: space.md }}
          onPress={allPresent}
        />
      ) : null}

      <View style={{ gap: space.sm, marginTop: space.md }}>
        {!a.students.length ? (
          <Empty icon="people-outline" title="No students in this batch" />
        ) : null}
        {a.students.map((s) => {
          const st = marks[s.studentId];
          return (
            <Card key={s.studentId}>
              <Row>
                <Avatar name={s.name} size={36} />
                <Pressable
                  style={{ flex: 1 }}
                  onPress={() => setNoteFor(noteFor === s.studentId ? null : s.studentId)}
                  disabled={!a.editable}
                >
                  <T v="body" style={{ fontWeight: '600' }} numberOfLines={1}>
                    {s.name}
                  </T>
                  <T
                    v="caption"
                    color={s.percent30 !== null && s.percent30 < 75 ? tones.bad.fg : undefined}
                  >
                    {s.admissionNo}
                    {s.percent30 !== null ? ` · ${Math.round(s.percent30)}% this month` : ''}
                    {notes[s.studentId] ? ' · note' : ''}
                  </T>
                </Pressable>
                <Row gap={6}>
                  {CHOICES.map((c) => {
                    const on = st === c.status;
                    return (
                      <Pressable
                        key={c.status}
                        disabled={!a.editable}
                        onPress={() => setMarks((m) => ({ ...m, [s.studentId]: c.status }))}
                        accessibilityRole="radio"
                        accessibilityLabel={`${s.name} ${ATTENDANCE_LABELS[c.status]}`}
                        accessibilityState={{ checked: on }}
                        hitSlop={4}
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 17,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: on ? tones[c.tone].solid : '#fff',
                          borderWidth: 1,
                          borderColor: on ? tones[c.tone].solid : ink[200],
                        }}
                      >
                        <T v="small" color={on ? '#fff' : ink[500]} style={{ fontWeight: '700' }}>
                          {c.short}
                        </T>
                      </Pressable>
                    );
                  })}
                </Row>
              </Row>
              {noteFor === s.studentId ? (
                <View style={{ marginTop: space.md }}>
                  <Field
                    placeholder="Note, for example: left early for a doctor's visit"
                    value={notes[s.studentId] ?? ''}
                    onChangeText={(v) => setNotes((n) => ({ ...n, [s.studentId]: v }))}
                    maxLength={200}
                  />
                </View>
              ) : null}
            </Card>
          );
        })}
      </View>
      {a.demos.length ? (
        <Section title="Demo students">
          <Card>
            {a.demos.map((d) => (
              <T key={d.id} v="small">
                {d.name} · {d.status}
              </T>
            ))}
          </Card>
        </Section>
      ) : null}
      <T v="caption" style={{ marginTop: space.lg, textAlign: 'center' }}>
        P present · A absent · L late · E on leave. Tap a name to add a note.
      </T>
    </Screen>
  );
}

export function TeacherSyllabusScreen() {
  const { batches, loading } = useTeacherBatches();
  if (loading)
    return (
      <Screen title="Syllabus">
        <Skeleton height={200} />
      </Screen>
    );
  return <SyllabusScreen batches={batches} canMark />;
}
