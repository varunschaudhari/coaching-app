import type { Permission } from '@coaching/types';
import { lazy, Suspense, type ReactElement } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { RequireAuth } from './components/RequireAuth';
import { Skeleton } from './components/ui';
import { useBranding } from './lib/branding';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';

// Each page loads on first visit, so the first screen stays fast.
const AcademicsPage = lazy(() =>
  import('./pages/AcademicsPage').then((m) => ({ default: m.AcademicsPage })),
);
const AdmissionPage = lazy(() =>
  import('./pages/AdmissionPage').then((m) => ({ default: m.AdmissionPage })),
);
const AttendancePage = lazy(() =>
  import('./pages/AttendancePage').then((m) => ({ default: m.AttendancePage })),
);
const MarkAttendancePage = lazy(() =>
  import('./pages/AttendancePage').then((m) => ({ default: m.MarkAttendancePage })),
);
const AuditPage = lazy(() => import('./pages/AuditPage').then((m) => ({ default: m.AuditPage })));
const ScholarshipsPage = lazy(() =>
  import('./pages/ScholarshipsPage').then((m) => ({ default: m.ScholarshipsPage })),
);
const ScholarshipPage = lazy(() =>
  import('./pages/ScholarshipsPage').then((m) => ({ default: m.ScholarshipPage })),
);
const PublicScholarshipPage = lazy(() =>
  import('./pages/PublicScholarshipPage').then((m) => ({ default: m.PublicScholarshipPage })),
);
const BatchesPage = lazy(() =>
  import('./pages/BatchesPage').then((m) => ({ default: m.BatchesPage })),
);
const EnquiriesPage = lazy(() =>
  import('./pages/EnquiriesPage').then((m) => ({ default: m.EnquiriesPage })),
);
const FeesPage = lazy(() => import('./pages/FeesPage').then((m) => ({ default: m.FeesPage })));
const QuestionsPage = lazy(() =>
  import('./pages/QuestionsPage').then((m) => ({ default: m.QuestionsPage })),
);
const TestsPage = lazy(() => import('./pages/TestsPage').then((m) => ({ default: m.TestsPage })));
const TestPage = lazy(() => import('./pages/TestPage').then((m) => ({ default: m.TestPage })));
const ReportCardPage = lazy(() =>
  import('./pages/ReportCardPage').then((m) => ({ default: m.ReportCardPage })),
);
const RefundsPage = lazy(() =>
  import('./pages/FeesPage').then((m) => ({ default: m.RefundsPage })),
);
const LeaderboardPage = lazy(() =>
  import('./pages/LeaderboardPage').then((m) => ({ default: m.LeaderboardPage })),
);
const MeetingsPage = lazy(() =>
  import('./pages/MeetingsPage').then((m) => ({ default: m.MeetingsPage })),
);
const CentresPage = lazy(() =>
  import('./pages/CentresPage').then((m) => ({ default: m.CentresPage })),
);
const PayrollPage = lazy(() =>
  import('./pages/PayrollPage').then((m) => ({ default: m.PayrollPage })),
);
const PayrollRunPage = lazy(() =>
  import('./pages/PayrollPage').then((m) => ({ default: m.PayrollRunPage })),
);
const PayslipPrintPage = lazy(() =>
  import('./pages/PayslipPrintPage').then((m) => ({ default: m.PayslipPrintPage })),
);
const ReceiptPage = lazy(() =>
  import('./pages/ReceiptPage').then((m) => ({ default: m.ReceiptPage })),
);
const HomeworkPage = lazy(() =>
  import('./pages/HomeworkPage').then((m) => ({ default: m.HomeworkPage })),
);
const HomeworkDetailPage = lazy(() =>
  import('./pages/HomeworkPage').then((m) => ({ default: m.HomeworkDetailPage })),
);
const LibraryPage = lazy(() =>
  import('./pages/LibraryPage').then((m) => ({ default: m.LibraryPage })),
);
const LivePage = lazy(() => import('./pages/LivePage').then((m) => ({ default: m.LivePage })));
const PapersPage = lazy(() =>
  import('./pages/PapersPage').then((m) => ({ default: m.PapersPage })),
);
const PaperPrintPage = lazy(() =>
  import('./pages/PaperPrintPage').then((m) => ({ default: m.PaperPrintPage })),
);
const ChaptersPage = lazy(() =>
  import('./pages/ChaptersPage').then((m) => ({ default: m.ChaptersPage })),
);
const DoubtsPage = lazy(() =>
  import('./pages/DoubtsPage').then((m) => ({ default: m.DoubtsPage })),
);
const DoubtPage = lazy(() => import('./pages/DoubtsPage').then((m) => ({ default: m.DoubtPage })));
const SyllabusPage = lazy(() =>
  import('./pages/SyllabusPage').then((m) => ({ default: m.SyllabusPage })),
);
const BatchSyllabusPage = lazy(() =>
  import('./pages/SyllabusPage').then((m) => ({ default: m.BatchSyllabusPage })),
);
const NoticesPage = lazy(() =>
  import('./pages/NoticesPage').then((m) => ({ default: m.NoticesPage })),
);
const ReportsPage = lazy(() =>
  import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
const MessagesPage = lazy(() =>
  import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const StudentPage = lazy(() =>
  import('./pages/StudentsPage').then((m) => ({ default: m.StudentPage })),
);
const StudentsPage = lazy(() =>
  import('./pages/StudentsPage').then((m) => ({ default: m.StudentsPage })),
);
const TimetablePage = lazy(() =>
  import('./pages/TimetablePage').then((m) => ({ default: m.TimetablePage })),
);
const UsersPage = lazy(() => import('./pages/UsersPage').then((m) => ({ default: m.UsersPage })));

/** Pages behind the sign-in. Each feature module adds its routes here. */
export const ROUTES: Array<{ path: string; element: ReactElement; permission?: Permission }> = [
  { path: 'enquiries', element: <EnquiriesPage />, permission: 'enquiries.manage' },
  { path: 'scholarships', element: <ScholarshipsPage />, permission: 'enquiries.manage' },
  { path: 'scholarships/:id', element: <ScholarshipPage />, permission: 'enquiries.manage' },
  { path: 'admissions/new', element: <AdmissionPage />, permission: 'admissions.manage' },
  { path: 'students', element: <StudentsPage />, permission: 'users.read' },
  // Teachers, parents and students may open a profile they are linked to; the API checks.
  { path: 'students/:id', element: <StudentPage /> },
  { path: 'fees', element: <FeesPage />, permission: 'fees.collect' },
  { path: 'refunds', element: <RefundsPage />, permission: 'fees.collect' },
  { path: 'payroll', element: <PayrollPage />, permission: 'payroll.manage' },
  { path: 'centres', element: <CentresPage />, permission: 'reports.view' },
  { path: 'leaderboard', element: <LeaderboardPage />, permission: 'users.read' },
  { path: 'meetings', element: <MeetingsPage />, permission: 'ptm.manage' },
  { path: 'payroll/:id', element: <PayrollRunPage />, permission: 'payroll.manage' },
  { path: 'academics', element: <AcademicsPage />, permission: 'batches.manage' },
  { path: 'batches', element: <BatchesPage />, permission: 'timetable.read' },
  { path: 'timetable', element: <TimetablePage />, permission: 'timetable.read' },
  { path: 'attendance', element: <AttendancePage />, permission: 'attendance.mark' },
  { path: 'attendance/:sessionId', element: <MarkAttendancePage />, permission: 'attendance.mark' },
  { path: 'questions', element: <QuestionsPage />, permission: 'tests.manage' },
  { path: 'tests', element: <TestsPage />, permission: 'tests.manage' },
  { path: 'tests/:id', element: <TestPage />, permission: 'tests.manage' },
  { path: 'homework', element: <HomeworkPage />, permission: 'homework.manage' },
  { path: 'homework/:id', element: <HomeworkDetailPage />, permission: 'homework.manage' },
  { path: 'library', element: <LibraryPage />, permission: 'materials.manage' },
  { path: 'doubts', element: <DoubtsPage />, permission: 'doubts.answer' },
  { path: 'doubts/:id', element: <DoubtPage />, permission: 'doubts.answer' },
  { path: 'live', element: <LivePage />, permission: 'attendance.mark' },
  { path: 'papers', element: <PapersPage />, permission: 'tests.manage' },
  { path: 'chapters', element: <ChaptersPage />, permission: 'tests.manage' },
  { path: 'syllabus', element: <SyllabusPage />, permission: 'timetable.read' },
  { path: 'syllabus/:batchId', element: <BatchSyllabusPage />, permission: 'timetable.read' },
  { path: 'notices', element: <NoticesPage />, permission: 'notices.send' },
  { path: 'reports', element: <ReportsPage />, permission: 'reports.view' },
  { path: 'users', element: <UsersPage />, permission: 'users.read' },
  { path: 'settings', element: <SettingsPage />, permission: 'settings.manage' },
  { path: 'audit', element: <AuditPage />, permission: 'audit.read' },
  { path: 'messages', element: <MessagesPage />, permission: 'notices.send' },
];

export function App() {
  // Applies the brand colours as soon as the public settings load.
  useBranding();
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        {/* The scholarship test page is public: parents sign in with a code sent to their phone. */}
        <Route
          path="/scholarship/:slug"
          element={
            <Suspense fallback={null}>
              <PublicScholarshipPage />
            </Suspense>
          }
        />
        {/* Receipts print on a page of their own, without the sidebar. */}
        <Route
          path="/receipts/:id"
          element={
            <RequireAuth>
              <Suspense fallback={null}>
                <ReceiptPage />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          path="/print/paper"
          element={
            <RequireAuth>
              <Suspense fallback={null}>
                <PaperPrintPage />
              </Suspense>
            </RequireAuth>
          }
        />
        {/* Payslips too: the owner, or the teacher once the month is approved. */}
        <Route
          path="/payslips/:id"
          element={
            <RequireAuth>
              <Suspense fallback={null}>
                <PayslipPrintPage />
              </Suspense>
            </RequireAuth>
          }
        />
        {/* Report cards print the same way; the API decides who may see one. */}
        <Route
          path="/report-cards/:id"
          element={
            <RequireAuth>
              <Suspense fallback={null}>
                <ReportCardPage />
              </Suspense>
            </RequireAuth>
          }
        />
        <Route
          element={
            <RequireAuth>
              <Layout />
            </RequireAuth>
          }
        >
          <Route index element={<DashboardPage />} />
          {ROUTES.map((r) => (
            <Route
              key={r.path}
              path={r.path}
              element={
                <RequireAuth permission={r.permission}>
                  <Suspense fallback={<Skeleton className="h-96" />}>{r.element}</Suspense>
                </RequireAuth>
              }
            />
          ))}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
