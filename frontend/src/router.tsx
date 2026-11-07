import type { ComponentType } from 'react';
import { Outlet, ScrollRestoration, createBrowserRouter, type RouteObject } from 'react-router';
import { GuestOnly, RequireAuth } from '@/auth/guards';
import { Shell } from '@/components/layout/Shell';
import { FullPageSpinner } from '@/components/QueryState';
import { LandingPage } from '@/pages/LandingPage';
import { NotFoundPage, RouteErrorPage } from '@/pages/ErrorPages';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { ApplyPage } from '@/pages/auth/ApplyPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { PendingPage } from '@/pages/auth/PendingPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';

/** Loads a page module only when its route is first visited, so each role downloads only its own screens. */
function page<M extends Record<string, unknown>>(load: () => Promise<M>, name: keyof M & string) {
  return async () => ({ Component: (await load())[name] as ComponentType });
}

/** Pages for verified students. */
const studentRoutes: RouteObject[] = [
  { path: '/student', lazy: page(() => import('@/pages/student/StudentDashboard'), 'StudentDashboard') },
  { path: '/mentors', lazy: page(() => import('@/pages/student/FindMentorsPage'), 'FindMentorsPage') },
  { path: '/mentors/:id', lazy: page(() => import('@/pages/student/MentorProfilePage'), 'MentorProfilePage') },
  { path: '/student/requests', lazy: page(() => import('@/pages/student/MyRequestsPage'), 'MyRequestsPage') },
];

/** Pages for verified mentors. */
const mentorRoutes: RouteObject[] = [
  { path: '/mentor', lazy: page(() => import('@/pages/mentor/MentorDashboard'), 'MentorDashboard') },
  { path: '/mentor/requests', lazy: page(() => import('@/pages/mentor/MentorInboxPage'), 'MentorInboxPage') },
];

/** Pages both participants share. */
const participantRoutes: RouteObject[] = [
  { path: '/mentorships', lazy: page(() => import('@/pages/mentorship/MentorshipsPage'), 'MentorshipsPage') },
  { path: '/mentorships/:id', lazy: page(() => import('@/pages/mentorship/MentorshipPage'), 'MentorshipPage') },
];

/** Admin pages. */
const adminRoutes: RouteObject[] = [
  { path: '/admin', lazy: page(() => import('@/pages/admin/AdminInsightsPage'), 'AdminInsightsPage') },
  { path: '/admin/verification', lazy: page(() => import('@/pages/admin/AdminVerificationPage'), 'AdminVerificationPage') },
  { path: '/admin/users', lazy: page(() => import('@/pages/admin/AdminUsersPage'), 'AdminUsersPage') },
  { path: '/admin/reports', lazy: page(() => import('@/pages/admin/AdminReportsPage'), 'AdminReportsPage') },
  { path: '/admin/tags', lazy: page(() => import('@/pages/admin/AdminTagsPage'), 'AdminTagsPage') },
  { path: '/admin/settings', lazy: page(() => import('@/pages/admin/AdminSettingsPage'), 'AdminSettingsPage') },
  { path: '/admin/audit-log', lazy: page(() => import('@/pages/admin/AdminAuditLogPage'), 'AdminAuditLogPage') },
];

/** Profile pages, open to unverified users so they can fix and resubmit (D-11). */
const profileRoutes: RouteObject[] = [
  {
    element: <RequireAuth roles={['STUDENT']} verified={false} />,
    children: [{ path: '/student/profile', lazy: page(() => import('@/pages/student/StudentProfilePage'), 'StudentProfilePage') }],
  },
  {
    element: <RequireAuth roles={['MENTOR']} verified={false} />,
    children: [{ path: '/mentor/profile', lazy: page(() => import('@/pages/mentor/MentorProfileEditPage'), 'MentorProfileEditPage') }],
  },
];

function Root() {
  return (
    <>
      <ScrollRestoration />
      <Outlet />
    </>
  );
}

export const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageSpinner />,
    children: [
      { path: '/', element: <LandingPage /> },
      {
        element: <GuestOnly />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
          { path: '/apply', element: <ApplyPage /> },
        ],
      },
      {
        element: <RequireAuth verified={false} />,
        children: [
          {
            element: <Shell />,
            children: [
              { path: '/pending', element: <PendingPage /> },
              { path: '/notifications', element: <NotificationsPage /> },
              ...profileRoutes,
              { element: <RequireAuth roles={['STUDENT']} />, children: studentRoutes },
              { element: <RequireAuth roles={['MENTOR']} />, children: mentorRoutes },
              { element: <RequireAuth roles={['STUDENT', 'MENTOR']} />, children: participantRoutes },
              { element: <RequireAuth roles={['ADMIN']} />, children: adminRoutes },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
