import type { Permission } from '@coaching/types';
import type { ReactElement } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { Layout } from './components/Layout';
import { RequireAuth } from './components/RequireAuth';
import { useBranding } from './lib/branding';
import { AcademicsPage } from './pages/AcademicsPage';
import { AuditPage } from './pages/AuditPage';
import { BatchesPage } from './pages/BatchesPage';
import { DashboardPage } from './pages/DashboardPage';
import { LoginPage } from './pages/LoginPage';
import { MessagesPage } from './pages/MessagesPage';
import { SettingsPage } from './pages/SettingsPage';
import { TimetablePage } from './pages/TimetablePage';
import { UsersPage } from './pages/UsersPage';

/** Pages behind the sign-in. Each feature module adds its routes here. */
export const ROUTES: Array<{ path: string; element: ReactElement; permission?: Permission }> = [
  { path: 'academics', element: <AcademicsPage />, permission: 'batches.manage' },
  { path: 'batches', element: <BatchesPage />, permission: 'timetable.read' },
  { path: 'timetable', element: <TimetablePage />, permission: 'timetable.read' },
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
              element={<RequireAuth permission={r.permission}>{r.element}</RequireAuth>}
            />
          ))}
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
