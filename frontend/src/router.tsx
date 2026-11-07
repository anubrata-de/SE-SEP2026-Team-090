import { Outlet, ScrollRestoration, createBrowserRouter, type RouteObject } from 'react-router';
import { GuestOnly, RequireAuth } from '@/auth/guards';
import { Shell } from '@/components/layout/Shell';
import { LandingPage } from '@/pages/LandingPage';
import { NotFoundPage, RouteErrorPage } from '@/pages/ErrorPages';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { ApplyPage } from '@/pages/auth/ApplyPage';
import { LoginPage } from '@/pages/auth/LoginPage';
import { PendingPage } from '@/pages/auth/PendingPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { MentorDashboard } from '@/pages/mentor/MentorDashboard';
import { MentorInboxPage } from '@/pages/mentor/MentorInboxPage';
import { MentorProfileEditPage } from '@/pages/mentor/MentorProfileEditPage';
import { MentorshipPage } from '@/pages/mentorship/MentorshipPage';
import { MentorshipsPage } from '@/pages/mentorship/MentorshipsPage';
import { FindMentorsPage } from '@/pages/student/FindMentorsPage';
import { MentorProfilePage } from '@/pages/student/MentorProfilePage';
import { MyRequestsPage } from '@/pages/student/MyRequestsPage';
import { StudentDashboard } from '@/pages/student/StudentDashboard';
import { StudentProfilePage } from '@/pages/student/StudentProfilePage';

/** Pages for verified students. */
const studentRoutes: RouteObject[] = [
  { path: '/student', element: <StudentDashboard /> },
  { path: '/mentors', element: <FindMentorsPage /> },
  { path: '/mentors/:id', element: <MentorProfilePage /> },
  { path: '/student/requests', element: <MyRequestsPage /> },
];

/** Pages for verified mentors. */
const mentorRoutes: RouteObject[] = [
  { path: '/mentor', element: <MentorDashboard /> },
  { path: '/mentor/requests', element: <MentorInboxPage /> },
];

/** Pages both participants share. */
const participantRoutes: RouteObject[] = [
  { path: '/mentorships', element: <MentorshipsPage /> },
  { path: '/mentorships/:id', element: <MentorshipPage /> },
];

/** Admin pages. */
const adminRoutes: RouteObject[] = [];

/** Profile pages, open to unverified users so they can fix and resubmit (D-11). */
const profileRoutes: RouteObject[] = [
  {
    element: <RequireAuth roles={['STUDENT']} verified={false} />,
    children: [{ path: '/student/profile', element: <StudentProfilePage /> }],
  },
  {
    element: <RequireAuth roles={['MENTOR']} verified={false} />,
    children: [{ path: '/mentor/profile', element: <MentorProfileEditPage /> }],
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
