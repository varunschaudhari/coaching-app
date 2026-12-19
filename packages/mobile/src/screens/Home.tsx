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
  homeworkState,
  nextClass,
  nowHhmm,
  relativeDay,
  rupees,
  todayIst,
  type AppRole,
} from '../logic';
import { helloKey, plural, useT } from '../i18n';
import { useNav } from '../nav';
import { useUser } from '../session';
import { space, tones, useTheme } from '../theme';
import {
  Badge,
  Card,
  HeroHeader,
  IconTile,
  ListItem,
  QuickActions,
  Row,
  Screen,
  Section,
  Skeleton,
  T,
} from '../ui';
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
  const t = useT();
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
        <HeroHeader
          eyebrow={`${t(helloKey(new Date()))},`}
          title={user.name.split(' ')[0] ?? user.name}
          subtitle={
            role === 'parent' && child
              ? t('mobile.childDoing', { name })
              : (child?.batches.map((b) => b.name).join(', ') ?? theme.appName)
          }
        />
      }
    >
      <ChildSwitcher />

      <QuickActions
        actions={[
          {
            label: t('mobile.timetable'),
            icon: 'calendar-outline',
            tone: 'violet',
            onPress: () => goTo('timetable'),
          },
          {
            label: t('mobile.homework'),
            icon: 'book-outline',
            tone: 'green',
            onPress: () => goTo('homework'),
          },
          {
            label: t('mobile.tests'),
            icon: 'ribbon-outline',
            tone: 'amber',
            onPress: () => goTo('tests'),
          },
          {
            label: t('mobile.fees'),
            icon: 'wallet-outline',
            tone: 'sky',
            onPress: () => goTo('fees'),
          },
        ]}
      />

      {sessions.isPending ? (
        <Skeleton />
      ) : next ? (
        <Card onPress={() => goTo('timetable')} style={{ borderColor: theme.brand[200] }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T v="label">{t(next.live ? 'mobile.inClassNow' : 'mobile.nextClass')}</T>
            <Badge
              label={t('mobile.timeRange', {
                start: formatTime(next.session.startTime),
                end: formatTime(next.session.endTime),
              })}
              tone={next.live ? 'good' : 'info'}
            />
          </Row>
          <T v="title" style={{ marginTop: 4 }}>
            {next.session.subjectName}
          </T>
          <T v="small">
            {[
              next.session.teacherName,
              next.session.live ? t('mobile.online') : next.session.roomName,
            ]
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
              <T v="heading">{t('mobile.noMoreClasses')}</T>
              <T v="small">{t('mobile.seeWeek')}</T>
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
              <T v="heading">{t('mobile.amountDue', { amount: rupees(myFees.dueNow) })}</T>
              <T v="small">
                {t(fees.data?.onlineEnabled ? 'mobile.tapToPay' : 'mobile.payAtDesk')}
              </T>
            </View>
          </Row>
        </Card>
      ) : null}

      {myAtt ? (
        <Section
          title={t('mobile.attendance30')}
          action={t('mobile.details')}
          onAction={() => goTo('attendance')}
        >
          <AttendanceSummary counts={myAtt.counts} compact />
          {headroom && 'mustAttend' in headroom ? (
            <T v="small" color={tones.bad.fg} style={{ marginTop: space.sm }}>
              {name
                ? t('mobile.mustAttendChild', { name, count: headroom.mustAttend })
                : t('mobile.mustAttendYou', { count: headroom.mustAttend })}
            </T>
          ) : null}
        </Section>
      ) : null}

      <Section
        title={t('mobile.homework')}
        action={t('mobile.all')}
        onAction={() => goTo('homework')}
      >
        <Card padded={false}>
          {!pending.length ? (
            <ListItem
              left={<IconTile name="checkmark-done" tone="good" />}
              title={t('mobile.caughtUp')}
              subtitle={t('mobile.nothingDue')}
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
        <Section title={t('mobile.tests')} action={t('mobile.all')} onAction={() => goTo('tests')}>
          <Card padded={false}>
            {upcomingTest ? (
              <ListItem
                left={<IconTile name="calendar-outline" tone="info" />}
                title={upcomingTest.name}
                subtitle={`${relativeDay(upcomingTest.date, today)}${upcomingTest.startTime ? `, ${formatTime(upcomingTest.startTime)}` : ''} · ${t('mobile.marks', { count: upcomingTest.maxMarks })}`}
                onPress={() => goTo('tests')}
              />
            ) : null}
            {latest ? (
              <ListItem
                left={<IconTile name="ribbon-outline" tone="good" />}
                title={latest.name}
                subtitle={
                  latest.absent
                    ? t('mobile.absent')
                    : `${latest.total ?? '-'} / ${latest.maxMarks}${latest.rank ? ` · ${t('mobile.rank', { rank: latest.rank, outOf: latest.outOf })}` : ''}`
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
              {t('mobile.library')}
            </T>
            <T v="caption">
              {toWatch
                ? plural(t, toWatch, 'mobile.lecturesOne', 'mobile.lecturesMany')
                : t('mobile.shared', { count: myLibrary.length })}
            </T>
          </Card>
        </View>
        <View style={{ flex: 1 }}>
          <Card onPress={() => goTo('doubts')}>
            <IconTile name="help-buoy-outline" tone="info" />
            <T v="label" style={{ marginTop: space.sm }}>
              {t('mobile.doubts')}
            </T>
            <T v="caption">
              {answeredDoubts
                ? t('mobile.answered', { count: answeredDoubts })
                : t('mobile.askTeacher')}
            </T>
          </Card>
        </View>
      </Row>

      <Card onPress={() => goTo('practice')} style={{ marginTop: space.md }}>
        <Row>
          <IconTile name="barbell-outline" tone={weakCount ? 'warn' : 'good'} />
          <View style={{ flex: 1 }}>
            <T v="heading">{t('mobile.practice')}</T>
            <T v="small">
              {weakCount
                ? plural(t, weakCount, 'mobile.chaptersOne', 'mobile.chaptersMany')
                : t('mobile.practiceHint')}
            </T>
          </View>
        </Row>
      </Card>

      {unread.length ? (
        <Section
          title={t('mobile.newNotices')}
          action={t('mobile.all')}
          onAction={() => goTo('notices')}
        >
          <View style={{ gap: space.sm }}>
            {unread.map((n) => (
              <NoticeCard
                key={n.id}
                n={n}
                onPress={() => nav.push(t('mobile.notice'), () => <NoticeScreen n={n} />)}
              />
            ))}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}
