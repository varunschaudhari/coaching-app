import type {
  ClassSession,
  MyAttendance,
  MyDoubts,
  MyPractice,
  MyFees,
  MyHomework,
  MyLibrary,
  MyTests,
} from '@coaching/types';
import { View } from 'react-native';
import { ChildSwitcher, useFamily, useForChild, useGet } from '../hooks';
import {
  attendanceHeadroom,
  dueLabel,
  formatTime,
  greeting,
  homeworkState,
  nextClass,
  nowHhmm,
  relativeDay,
  rupees,
  todayIst,
  type AppRole,
} from '../logic';
import { useNav } from '../nav';
import { useUser } from '../session';
import { radius, space, tones, useTheme } from '../theme';
import { Badge, Card, IconTile, ListItem, Row, Screen, Section, Skeleton, T } from '../ui';
import { AttendanceSummary } from './Attendance';
import { HomeworkDetailScreen } from './Homework';
import { NoticeCard, NoticeScreen, useNotices } from './Notices';
import { LiveJoinButton } from './Live';
import { ResultScreen } from './Tests';

/** The first screen for students and parents: what matters today for the child picked. */
export function FamilyHomeScreen({ role, goTo }: { role: AppRole; goTo: (tab: string) => void }) {
  const user = useUser();
  const theme = useTheme();
  const nav = useNav();
  const today = todayIst();
  const { children, childId } = useFamily();
  const child = children.find((c) => c.id === childId);

  const sessions = useGet<{ items: ClassSession[] }>(`/me/sessions?from=${today}&to=${today}`);
  const att = useGet<MyAttendance>('/me/attendance');
  const fees = useGet<MyFees>('/me/fees');
  const hw = useGet<MyHomework>('/me/homework');
  const tests = useGet<MyTests>('/me/tests');
  const library = useGet<MyLibrary>('/me/library');
  const doubts = useGet<MyDoubts>('/me/doubts');
  const practice = useGet<MyPractice>('/me/practice');
  const notices = useNotices();

  const myAtt = useForChild(att.data?.students);
  const myFees = useForChild(fees.data?.students);
  const myHw = useForChild(hw.data?.students);
  const myTests = useForChild(tests.data?.students);
  const myLibrary = useForChild(library.data?.students)?.items ?? [];
  const myDoubts = useForChild(doubts.data?.students)?.items ?? [];
  const toWatch = myLibrary.filter((m) => m.kind === 'video' && !m.progress?.completed).length;
  const answeredDoubts = myDoubts.filter((d) => d.status === 'answered').length;
  const weakCount = useForChild(practice.data?.students)?.weak.length ?? 0;

  const batchIds = new Set(child?.batches.map((b) => b.id) ?? []);
  const todays = (sessions.data?.items ?? []).filter(
    (s) => !batchIds.size || batchIds.has(s.batchId),
  );
  const next = nextClass(todays, today, nowHhmm());
  const pending = (myHw?.items ?? [])
    .filter((h) => ['todo', 'overdue', 'redo'].includes(homeworkState(h, h.submission, today)))
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const latest = myTests?.results[0];
  const upcomingTest = myTests?.upcoming[0];
  const unread = (notices.data?.items ?? []).filter((n) => !n.read).slice(0, 2);
  const headroom = myAtt ? attendanceHeadroom(myAtt.counts, 75) : null;
  const refreshing =
    sessions.isRefetching || att.isRefetching || fees.isRefetching || hw.isRefetching;
  const refresh = () => {
    void sessions.refetch();
    void att.refetch();
    void fees.refetch();
    void hw.refetch();
    void tests.refetch();
    void notices.refetch();
  };
  const name = role === 'parent' ? (child?.name.split(' ')[0] ?? '') : '';

  return (
    <Screen
      onRefresh={refresh}
      refreshing={refreshing}
      header={
        <View
          style={{
            backgroundColor: theme.brand[600],
            padding: space.xl,
            paddingTop: space.xxl * 2,
            borderBottomLeftRadius: radius.xl,
            borderBottomRightRadius: radius.xl,
            marginHorizontal: -space.lg,
            marginBottom: space.lg,
          }}
        >
          <T v="small" color={theme.onBrand} style={{ opacity: 0.85 }}>
            {greeting(new Date())},
          </T>
          <T v="display" color={theme.onBrand}>
            {user.name.split(' ')[0]}
          </T>
          <T v="small" color={theme.onBrand} style={{ opacity: 0.85, marginTop: 4 }}>
            {role === 'parent' && child
              ? `Here's how ${name} is doing`
              : (child?.batches.map((b) => b.name).join(', ') ?? theme.appName)}
          </T>
        </View>
      }
    >
      <ChildSwitcher />

      {sessions.isPending ? (
        <Skeleton />
      ) : next ? (
        <Card onPress={() => goTo('timetable')} style={{ borderColor: theme.brand[200] }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T v="label">{next.live ? 'In class now' : 'Next class'}</T>
            <Badge
              label={`${formatTime(next.session.startTime)} to ${formatTime(next.session.endTime)}`}
              tone={next.live ? 'good' : 'info'}
            />
          </Row>
          <T v="title" style={{ marginTop: 4 }}>
            {next.session.subjectName}
          </T>
          <T v="small">
            {[next.session.teacherName, next.session.live ? 'Online' : next.session.roomName]
              .filter(Boolean)
              .join(' · ')}
          </T>
          <LiveJoinButton session={next.session} />
        </Card>
      ) : (
        <Card onPress={() => goTo('timetable')}>
          <Row>
            <IconTile name="sunny-outline" tone="brand" />
            <View style={{ flex: 1 }}>
              <T v="heading">No more classes today</T>
              <T v="small">See the week's timetable</T>
            </View>
          </Row>
        </Card>
      )}

      {myFees && myFees.dueNow > 0 ? (
        <Card
          onPress={() => goTo('fees')}
          style={{
            marginTop: space.md,
            borderColor: tones.warn.solid,
            backgroundColor: tones.warn.bg,
          }}
        >
          <Row>
            <IconTile name="wallet-outline" tone="warn" />
            <View style={{ flex: 1 }}>
              <T v="heading">{rupees(myFees.dueNow)} due</T>
              <T v="small">
                {fees.data?.onlineEnabled ? 'Tap to pay online' : 'Pay at the front desk'}
              </T>
            </View>
          </Row>
        </Card>
      ) : null}

      {myAtt ? (
        <Section
          title="Attendance, last 30 days"
          action="Details"
          onAction={() => goTo('attendance')}
        >
          <AttendanceSummary counts={myAtt.counts} compact />
          {headroom && 'mustAttend' in headroom ? (
            <T v="small" color={tones.bad.fg} style={{ marginTop: space.sm }}>
              {name || 'You'} need{name ? 's' : ''} to attend the next {headroom.mustAttend} classes
              to get back to 75%.
            </T>
          ) : null}
        </Section>
      ) : null}

      <Section title="Homework" action="All" onAction={() => goTo('homework')}>
        <Card padded={false}>
          {!pending.length ? (
            <ListItem
              left={<IconTile name="checkmark-done" tone="good" />}
              title="All caught up"
              subtitle="Nothing due right now"
            />
          ) : (
            pending.slice(0, 3).map((h) => {
              const late = h.dueDate < today;
              return (
                <ListItem
                  key={h.id}
                  left={<IconTile name="book-outline" tone={late ? 'bad' : 'brand'} />}
                  title={h.title}
                  subtitle={`${h.subjectName} · ${dueLabel(h.dueDate, today)}`}
                  onPress={() =>
                    nav.push(h.subjectName, () => (
                      <HomeworkDetailScreen id={h.id} studentId={myHw?.id ?? null} />
                    ))
                  }
                />
              );
            })
          )}
        </Card>
      </Section>

      {latest || upcomingTest ? (
        <Section title="Tests" action="All" onAction={() => goTo('tests')}>
          <Card padded={false}>
            {upcomingTest ? (
              <ListItem
                left={<IconTile name="calendar-outline" tone="info" />}
                title={upcomingTest.name}
                subtitle={`${relativeDay(upcomingTest.date, today)}${upcomingTest.startTime ? `, ${formatTime(upcomingTest.startTime)}` : ''} · ${upcomingTest.maxMarks} marks`}
                onPress={() => goTo('tests')}
              />
            ) : null}
            {latest ? (
              <ListItem
                left={<IconTile name="ribbon-outline" tone="good" />}
                title={latest.name}
                subtitle={
                  latest.absent
                    ? 'Absent'
                    : `${latest.total ?? '-'} / ${latest.maxMarks}${latest.rank ? ` · rank ${latest.rank} of ${latest.outOf}` : ''}`
                }
                right={
                  latest.percent !== null ? (
                    <T v="heading">{Math.round(latest.percent)}%</T>
                  ) : undefined
                }
                onPress={() => nav.push(latest.name, () => <ResultScreen r={latest} />)}
              />
            ) : null}
          </Card>
        </Section>
      ) : null}

      <Row>
        <View style={{ flex: 1 }}>
          <Card onPress={() => goTo('library')}>
            <IconTile name="folder-open-outline" tone="brand" />
            <T v="label" style={{ marginTop: space.sm }}>
              Study material
            </T>
            <T v="caption">
              {toWatch
                ? `${toWatch} lecture${toWatch === 1 ? '' : 's'} to watch`
                : `${myLibrary.length} shared`}
            </T>
          </Card>
        </View>
        <View style={{ flex: 1 }}>
          <Card onPress={() => goTo('doubts')}>
            <IconTile name="help-buoy-outline" tone="info" />
            <T v="label" style={{ marginTop: space.sm }}>
              Doubts
            </T>
            <T v="caption">{answeredDoubts ? `${answeredDoubts} answered` : 'Ask your teacher'}</T>
          </Card>
        </View>
      </Row>

      <Card onPress={() => goTo('practice')} style={{ marginTop: space.md }}>
        <Row>
          <IconTile name="barbell-outline" tone={weakCount ? 'warn' : 'good'} />
          <View style={{ flex: 1 }}>
            <T v="heading">Practice</T>
            <T v="small">
              {weakCount
                ? `${weakCount} chapter${weakCount === 1 ? '' : 's'} to work on`
                : 'Ten quick questions, checked as you go'}
            </T>
          </View>
        </Row>
      </Card>

      {unread.length ? (
        <Section title="New notices" action="All" onAction={() => goTo('notices')}>
          <View style={{ gap: space.sm }}>
            {unread.map((n) => (
              <NoticeCard
                key={n.id}
                n={n}
                onPress={() => nav.push('Notice', () => <NoticeScreen n={n} />)}
              />
            ))}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}
