import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ApiProvider, createMobileApi, useApi } from './api';
import { FamilyProvider, useFamily, useGet } from './hooks';
import type { AppRole } from './logic';
import { Navigator, useNav, type Tab } from './nav';
import { registerPush } from './push';
import { SessionProvider, useSession } from './session';
import { ink, ThemeProvider } from './theme';
import { Loading } from './ui';
import type { Doubt, MyDoubts } from '@coaching/types';
import { AttendanceScreen } from './screens/Attendance';
import { MyDoubtsScreen, TeacherDoubtsScreen } from './screens/Doubts';
import { FeesScreen } from './screens/Fees';
import { FamilyHomeScreen } from './screens/Home';
import { MyHomeworkScreen, TeacherHomeworkScreen } from './screens/Homework';
import { LibraryScreen } from './screens/Library';
import { LoginScreen } from './screens/Login';
import { LeaderboardScreen } from './screens/Leaderboard';
import { ScanQrScreen } from './screens/Qr';
import { ParentMeetingsScreen, TeacherMeetingsScreen } from './screens/Meetings';
import { TeacherPayScreen } from './screens/Pay';
import { MoreScreen, type MoreLink } from './screens/More';
import { NoticesScreen, useNotices } from './screens/Notices';
import { SyllabusScreen } from './screens/Syllabus';
import { MarkAttendanceScreen, TeacherSyllabusScreen, TodayScreen } from './screens/Teacher';
import { PracticeScreen } from './screens/Practice';
import { TestsScreen } from './screens/Tests';
import { TimetableScreen } from './screens/Timetable';

/** Screens a home card can jump to: a tab where the app has one, otherwise pushed on top. */
const SCREENS: Record<string, { title: string; render: () => ReactNode }> = {
  timetable: { title: 'Timetable', render: () => <TimetableScreen /> },
  attendance: { title: 'Attendance', render: () => <AttendanceScreen /> },
  fees: { title: 'Fees', render: () => <FeesScreen /> },
  homework: { title: 'Homework', render: () => <MyHomeworkScreen /> },
  tests: { title: 'Tests', render: () => <TestsScreen canAttempt={false} /> },
  notices: { title: 'Notices', render: () => <NoticesScreen /> },
  library: { title: 'Study material', render: () => <LibraryScreen /> },
  doubts: { title: 'Doubts', render: () => <MyDoubtsScreen /> },
  practice: { title: 'Practice', render: () => <PracticeScreen /> },
};

function Home({ role, tabKeys }: { role: AppRole; tabKeys: string[] }) {
  const nav = useNav();
  const goTo = (key: string) => {
    if (tabKeys.includes(key)) return nav.setTab(key);
    const s = SCREENS[key];
    if (s) nav.push(s.title, s.render);
  };
  return <FamilyHomeScreen role={role} goTo={goTo} />;
}

function FamilySyllabus() {
  const { children, childId } = useFamily();
  const child = children.find((c) => c.id === childId);
  return <SyllabusScreen batches={child?.batches ?? []} canMark={false} title="" />;
}

function useTabs(role: AppRole): Tab[] {
  const notices = useNotices();
  const unread = notices.data?.unread ?? 0;
  // Answered doubts wait on the family; open ones wait on the teacher.
  const family = useGet<MyDoubts>('/me/doubts', { enabled: role !== 'teacher' });
  const inbox = useGet<{ items: Doubt[] }>('/doubts', { enabled: role === 'teacher' });
  const answered =
    family.data?.students.reduce(
      (n, s) => n + s.items.filter((d) => d.status === 'answered').length,
      0,
    ) ?? 0;
  const waiting = inbox.data?.items.filter((d) => d.status === 'open').length ?? 0;
  return useMemo(() => {
    const libraryLink: MoreLink = {
      label: 'Study material',
      icon: 'folder-open-outline',
      render: () => <LibraryScreen />,
    };
    const practiceLink: MoreLink = {
      label: 'Practice',
      icon: 'barbell-outline',
      render: () => <PracticeScreen />,
    };
    const leaderboardLink: MoreLink = {
      label: 'Leaderboard and badges',
      icon: 'trophy-outline',
      render: () => <LeaderboardScreen />,
    };
    const scanQrLink: MoreLink = {
      label: 'Scan class QR',
      icon: 'qr-code-outline',
      render: () => <ScanQrScreen />,
    };
    const doubtsLink: MoreLink = {
      label: 'Doubts',
      icon: 'help-buoy-outline',
      render: () => <MyDoubtsScreen />,
      badge: answered,
    };
    const noticeLink: MoreLink = {
      label: 'Notices',
      icon: 'megaphone-outline',
      render: () => <NoticesScreen />,
      badge: unread,
    };
    const more = (links: MoreLink[]): Tab => ({
      key: 'more',
      label: 'More',
      icon: 'menu-outline',
      iconActive: 'menu',
      badge: unread + (role === 'teacher' ? 0 : answered),
      render: () => <MoreScreen role={role} links={links} />,
    });
    if (role === 'teacher') {
      return [
        {
          key: 'today',
          label: 'Today',
          icon: 'today-outline',
          iconActive: 'today',
          render: () => <TodayScreen />,
        },
        {
          key: 'timetable',
          label: 'Timetable',
          icon: 'calendar-outline',
          iconActive: 'calendar',
          render: () => <TeacherTimetable />,
        },
        {
          key: 'homework',
          label: 'Homework',
          icon: 'book-outline',
          iconActive: 'book',
          render: () => <TeacherHomeworkScreen />,
        },
        {
          key: 'doubts',
          label: 'Doubts',
          icon: 'help-buoy-outline',
          iconActive: 'help-buoy',
          badge: waiting,
          render: () => <TeacherDoubtsScreen />,
        },
        more([
          { label: 'Syllabus', icon: 'library-outline', render: () => <TeacherSyllabusScreen /> },
          {
            label: 'Parent meetings',
            icon: 'people-circle-outline',
            render: () => <TeacherMeetingsScreen />,
          },
          { label: 'My pay', icon: 'wallet-outline', render: () => <TeacherPayScreen /> },
          noticeLink,
        ]),
      ];
    }
    if (role === 'student') {
      const keys = ['home', 'timetable', 'homework', 'tests', 'more'];
      return [
        {
          key: 'home',
          label: 'Home',
          icon: 'home-outline',
          iconActive: 'home',
          render: () => <Home role={role} tabKeys={keys} />,
        },
        {
          key: 'timetable',
          label: 'Timetable',
          icon: 'calendar-outline',
          iconActive: 'calendar',
          render: () => <TimetableScreen />,
        },
        {
          key: 'homework',
          label: 'Homework',
          icon: 'book-outline',
          iconActive: 'book',
          render: () => <MyHomeworkScreen />,
        },
        {
          key: 'tests',
          label: 'Tests',
          icon: 'ribbon-outline',
          iconActive: 'ribbon',
          render: () => <TestsScreen canAttempt />,
        },
        more([
          scanQrLink,
          libraryLink,
          practiceLink,
          leaderboardLink,
          doubtsLink,
          {
            label: 'Attendance',
            icon: 'checkmark-circle-outline',
            render: () => <AttendanceScreen />,
          },
          { label: 'Fees and receipts', icon: 'wallet-outline', render: () => <FeesScreen /> },
          { label: 'Syllabus', icon: 'library-outline', render: () => <FamilySyllabus /> },
          noticeLink,
        ]),
      ];
    }
    const keys = ['home', 'attendance', 'fees', 'tests', 'more'];
    return [
      {
        key: 'home',
        label: 'Home',
        icon: 'home-outline',
        iconActive: 'home',
        render: () => <Home role={role} tabKeys={keys} />,
      },
      {
        key: 'attendance',
        label: 'Attendance',
        icon: 'checkmark-circle-outline',
        iconActive: 'checkmark-circle',
        render: () => <AttendanceScreen />,
      },
      {
        key: 'fees',
        label: 'Fees',
        icon: 'wallet-outline',
        iconActive: 'wallet',
        render: () => <FeesScreen />,
      },
      {
        key: 'tests',
        label: 'Results',
        icon: 'ribbon-outline',
        iconActive: 'ribbon',
        render: () => <TestsScreen canAttempt={false} />,
      },
      more([
        {
          label: 'Parent meetings',
          icon: 'people-circle-outline',
          render: () => <ParentMeetingsScreen />,
        },
        libraryLink,
        practiceLink,
        leaderboardLink,
        doubtsLink,
        { label: 'Timetable', icon: 'calendar-outline', render: () => <TimetableScreen /> },
        { label: 'Homework', icon: 'book-outline', render: () => <MyHomeworkScreen /> },
        { label: 'Syllabus', icon: 'library-outline', render: () => <FamilySyllabus /> },
        noticeLink,
      ]),
    ];
  }, [role, unread, answered, waiting]);
}

function TeacherTimetable() {
  const nav = useNav();
  return (
    <TimetableScreen
      onOpen={(s) =>
        s.status === 'cancelled'
          ? undefined
          : nav.push(`${s.subjectName} · ${s.batchName}`, () => (
              <MarkAttendanceScreen sessionId={s.id} />
            ))
      }
    />
  );
}

function SignedIn({ role }: { role: AppRole }) {
  const api = useApi();
  const tabs = useTabs(role);
  useEffect(() => {
    void registerPush(api);
  }, [api]);
  return <Navigator tabs={tabs} />;
}

function Root({ role }: { role: AppRole }) {
  const { status } = useSession();
  if (status === 'loading') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: ink[50] }}>
        <Loading />
      </View>
    );
  }
  if (status === 'signedOut') return <LoginScreen role={role} />;
  return role === 'teacher' ? (
    <SignedIn role={role} />
  ) : (
    <FamilyProvider>
      <SignedIn role={role} />
    </FamilyProvider>
  );
}

/** Refetches what is on screen when the app comes back to the front. */
function useRefreshOnFocus(qc: QueryClient) {
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void qc.invalidateQueries();
    });
    return () => sub.remove();
  }, [qc]);
}

/** The whole app for one role. Each of the three Expo apps renders just this. */
export function CoachingApp({ role, apiUrl }: { role: AppRole; apiUrl: string }) {
  const [qc] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
          mutations: { retry: 0 },
        },
      }),
  );
  const api = useMemo(() => createMobileApi(apiUrl), [apiUrl]);
  useRefreshOnFocus(qc);
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={qc}>
        <ApiProvider api={api}>
          <ThemeProvider>
            <SessionProvider role={role}>
              <StatusBar style="dark" />
              <Root role={role} />
            </SessionProvider>
          </ThemeProvider>
        </ApiProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
