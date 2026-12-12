import {
  PTM_MODE_LABELS,
  type PtmEvent,
  type PtmFamilyEvent,
  type PtmSlot,
  type PtmTeacherDay,
} from '@coaching/types';
import { useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { errorMessage, useApi } from '../api';
import { useGet, useWrite } from '../hooks';
import { formatDate, formatTime, nowHhmm, todayIst } from '../logic';
import { useNav } from '../nav';
import { ink, space } from '../theme';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  Empty,
  ErrorNote,
  Field,
  Icon,
  IconTile,
  ListItem,
  Notice,
  Row,
  Screen,
  Section,
  Segmented,
  Skeleton,
  T,
} from '../ui';

const FAMILY = '/me/ptm';
const SCHEDULE = '/me/ptm/schedule';

function WhenWhere({ e }: { e: PtmEvent }) {
  const video = e.mode === 'video';
  const link = video && e.location?.startsWith('https://') ? e.location : null;
  return (
    <View style={{ gap: 6 }}>
      <Row>
        <Icon name="calendar-outline" size={16} color={ink[500]} />
        <T v="small">
          {formatDate(e.date)}, {formatTime(e.startTime)} to {formatTime(e.endTime)}
        </T>
      </Row>
      <Row>
        <Icon name={video ? 'videocam-outline' : 'location-outline'} size={16} color={ink[500]} />
        <T v="small" style={{ flex: 1 }}>
          {link ? PTM_MODE_LABELS.video : (e.location ?? PTM_MODE_LABELS[e.mode])}
        </T>
        {link ? <Chip label="Join call" onPress={() => void Linking.openURL(link)} /> : null}
      </Row>
    </View>
  );
}

// ---------------- Parents ----------------

function FamilyEventCard({ e }: { e: PtmFamilyEvent }) {
  const api = useApi();
  const [studentId, setStudentId] = useState(e.students[0]?.id ?? 0);
  const student = e.students.find((s) => s.id === studentId);
  const mine = e.bookings.filter((b) => b.studentId === studentId);
  const book = useWrite(
    (slotId: number) => api.post<PtmSlot>('/me/ptm/bookings', { slotId, studentId }),
    {
      invalidate: [[FAMILY]],
      onDone: (s) =>
        Alert.alert(
          'Booked',
          `${s.teacherName} at ${formatTime(s.startTime)} on ${formatDate(e.date)}. We'll remind you the evening before.`,
        ),
    },
  );
  const release = useWrite((slotId: number) => api.post(`/ptm/slots/${slotId}/release`), {
    invalidate: [[FAMILY]],
  });
  const busyTimes = new Set(mine.map((b) => b.startTime));

  const confirmBook = (teacher: string, slotId: number, start: string) =>
    Alert.alert(
      `Book ${formatTime(start)}?`,
      `With ${teacher}, about ${student?.name ?? 'your child'}.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Book', onPress: () => book.mutate(slotId) },
      ],
    );
  const confirmCancel = (b: PtmSlot) =>
    Alert.alert(
      'Cancel this meeting?',
      `Your ${formatTime(b.startTime)} time with ${b.teacherName} becomes free for other parents.`,
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Cancel meeting', style: 'destructive', onPress: () => release.mutate(b.id) },
      ],
    );

  return (
    <Card>
      <T v="heading">{e.title}</T>
      <View style={{ marginTop: space.sm }}>
        <WhenWhere e={e} />
      </View>
      {e.notes ? (
        <View style={{ marginTop: space.md }}>
          <Notice>{e.notes}</Notice>
        </View>
      ) : null}
      {e.students.length > 1 ? (
        <View style={{ marginTop: space.md }}>
          <Segmented
            value={String(studentId)}
            onChange={(v) => setStudentId(Number(v))}
            options={e.students.map((s) => ({ value: String(s.id), label: s.name.split(' ')[0]! }))}
          />
        </View>
      ) : null}

      {e.teachers.map((t) => {
        const booked = mine.find((b) => b.teacherId === t.id);
        const free = t.slots.filter(
          (s) =>
            s.free &&
            !busyTimes.has(s.startTime) &&
            (e.date > todayIst() || s.startTime > nowHhmm()),
        );
        return (
          <View key={t.id} style={{ marginTop: space.lg }}>
            <Divider />
            <Row style={{ marginTop: space.md }}>
              <Avatar name={t.name} size={36} />
              <View style={{ flex: 1 }}>
                <T v="body" style={{ fontWeight: '600' }}>
                  {t.name}
                </T>
                {t.subjects.length ? <T v="caption">{t.subjects.join(', ')}</T> : null}
              </View>
              {booked ? <Badge label={formatTime(booked.startTime)} tone="good" /> : null}
            </Row>
            {booked ? (
              <Row style={{ marginTop: space.sm, justifyContent: 'space-between' }}>
                <T v="small" color={ink[600]}>
                  Booked for {booked.studentName}
                </T>
                <Chip label="Cancel" tone="bad" onPress={() => confirmCancel(booked)} />
              </Row>
            ) : free.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: space.sm }}>
                {free.map((s) => (
                  <Chip
                    key={s.id}
                    label={formatTime(s.startTime)}
                    onPress={() => confirmBook(t.name, s.id, s.startTime)}
                  />
                ))}
              </View>
            ) : (
              <T v="small" color={ink[500]} style={{ marginTop: space.sm }}>
                No free times left with {t.name.split(' ')[0]}. Call the office if you need one.
              </T>
            )}
          </View>
        );
      })}
    </Card>
  );
}

export function ParentMeetingsScreen() {
  const q = useGet<PtmFamilyEvent[]>(FAMILY);
  return (
    <Screen
      title="Parent meetings"
      subtitle="Book a time with each teacher"
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      {q.isError ? (
        <ErrorNote message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton height={260} />
      ) : !q.data.length ? (
        <Empty
          icon="people-outline"
          title="No meetings to book"
          body="When the institute sets up a parent-teacher meeting, you'll get a message and can pick times here."
        />
      ) : (
        <View style={{ gap: space.md }}>
          {q.data.map((e) => (
            <FamilyEventCard key={e.id} e={e} />
          ))}
        </View>
      )}
    </Screen>
  );
}

// ---------------- Teachers ----------------

function OutcomeScreen({ slot, date }: { slot: PtmSlot; date: string }) {
  const api = useApi();
  const nav = useNav();
  const [attended, setAttended] = useState(slot.attended ?? true);
  const [outcome, setOutcome] = useState(slot.outcome ?? '');
  const save = useWrite(
    () => api.put(`/ptm/slots/${slot.id}/outcome`, { attended, outcome: outcome.trim() || null }),
    { invalidate: [[SCHEDULE]], onDone: () => nav.pop() },
  );
  return (
    <Screen
      title={slot.studentName ?? 'Meeting'}
      subtitle={`${formatDate(date)} at ${formatTime(slot.startTime)}`}
      footer={
        <Button
          label="Save notes"
          icon="checkmark"
          loading={save.isPending}
          onPress={() => save.mutate(undefined)}
        />
      }
    >
      {slot.note ? (
        <Card>
          <T v="caption">The parent wanted to talk about</T>
          <T v="body" style={{ marginTop: 4 }}>
            {slot.note}
          </T>
        </Card>
      ) : null}
      <Section title="Did they come?">
        <Segmented
          value={attended ? 'yes' : 'no'}
          onChange={(v) => setAttended(v === 'yes')}
          options={[
            { value: 'yes', label: 'Yes, we met' },
            { value: 'no', label: "They didn't come" },
          ]}
        />
      </Section>
      <Section title="What you discussed">
        <Field
          value={outcome}
          onChangeText={setOutcome}
          multiline
          numberOfLines={6}
          maxLength={2000}
          placeholder="Strengths, what to work on, and what you agreed"
          style={{ minHeight: 140, textAlignVertical: 'top' }}
          hint="Only staff see these notes."
        />
      </Section>
    </Screen>
  );
}

function TeacherSlotRow({ slot, e }: { slot: PtmSlot; e: PtmTeacherDay }) {
  const api = useApi();
  const nav = useNav();
  const block = useWrite(
    () => api.put(`/ptm/slots/${slot.id}/block`, { blocked: slot.status !== 'blocked' }),
    { invalidate: [[SCHEDULE]] },
  );
  const started = e.date < todayIst() || (e.date === todayIst() && slot.startTime <= nowHhmm());
  const editable = e.status === 'published' && e.date >= todayIst();

  if (slot.status !== 'booked')
    return (
      <ListItem
        left={
          <IconTile
            name={slot.status === 'blocked' ? 'cafe-outline' : 'time-outline'}
            tone={slot.status === 'blocked' ? 'none' : 'info'}
          />
        }
        title={formatTime(slot.startTime)}
        subtitle={slot.status === 'blocked' ? 'Break' : 'Free'}
        right={
          editable && !started ? (
            <Chip
              label={slot.status === 'blocked' ? 'Open' : 'Break'}
              onPress={block.isPending ? undefined : () => block.mutate(undefined)}
            />
          ) : undefined
        }
      />
    );
  return (
    <ListItem
      left={<IconTile name="person-outline" tone="brand" />}
      title={`${formatTime(slot.startTime)} · ${slot.studentName ?? ''}`}
      subtitle={
        slot.outcome ??
        [slot.batchName, slot.note ? `“${slot.note}”` : null].filter(Boolean).join(' · ')
      }
      right={
        slot.attended === null ? undefined : (
          <Badge label={slot.attended ? 'Met' : 'Missed'} tone={slot.attended ? 'good' : 'warn'} />
        )
      }
      onPress={
        started && e.status !== 'cancelled'
          ? () => nav.push('Meeting notes', () => <OutcomeScreen slot={slot} date={e.date} />)
          : undefined
      }
    />
  );
}

export function TeacherMeetingsScreen() {
  const q = useGet<PtmTeacherDay[]>(SCHEDULE);
  return (
    <Screen
      title="Parent meetings"
      subtitle="Your times with parents"
      onRefresh={() => void q.refetch()}
      refreshing={q.isRefetching}
    >
      {q.isError ? (
        <ErrorNote message={errorMessage(q.error)} onRetry={() => void q.refetch()} />
      ) : !q.data ? (
        <Skeleton height={260} />
      ) : !q.data.length ? (
        <Empty
          icon="people-outline"
          title="No parent meetings"
          body="When the office sets up a meeting day with you, parents' bookings show here."
        />
      ) : (
        q.data.map((e) => {
          const booked = e.slots.filter((s) => s.status === 'booked').length;
          return (
            <Section key={e.id} title={e.title}>
              <Card>
                <WhenWhere e={e} />
                {e.status === 'cancelled' ? (
                  <View style={{ marginTop: space.md }}>
                    <Notice tone="bad" icon="close-circle">
                      Cancelled{e.cancelReason ? `: ${e.cancelReason}` : ''}
                    </Notice>
                  </View>
                ) : (
                  <T v="caption" style={{ marginTop: space.sm }}>
                    {booked} of {e.slots.length} times booked. Tap a meeting once it starts to note
                    how it went.
                  </T>
                )}
              </Card>
              <Card padded={false} style={{ marginTop: space.sm }}>
                {e.slots.map((s, i) => (
                  <View key={s.id}>
                    {i ? <Divider /> : null}
                    <TeacherSlotRow slot={s} e={e} />
                  </View>
                ))}
              </Card>
            </Section>
          );
        })
      )}
    </Screen>
  );
}
