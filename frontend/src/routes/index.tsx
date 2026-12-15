import { Navigate, Outlet, ScrollRestoration, createBrowserRouter } from 'react-router';
import { adminRoutes } from '@/routes/admin';
import { GuestOnly, RequireAuth } from '@/routes/guards';
import { mentorProfileRoute, mentorRoutes } from '@/routes/mentor';
import { mentorshipRoutes } from '@/routes/mentorship';
import { studentProfileRoute, studentRoutes } from '@/routes/student';
import { Shell } from '@/components/layout/Shell';
import { FullPageSpinner } from '@/components/QueryState';
import { useAccountSwitch } from '@/hooks/useAccountSwitch';
import { NotFoundPage, RouteErrorPage } from '@/pages/Errors';
import { NotificationsPage } from '@/pages/Notifications';
import { ApplyPage } from '@/pages/auth/Apply';
import { LoginPage } from '@/pages/auth/Login';
import { PendingPage } from '@/pages/auth/Pending';
import { RegisterPage } from '@/pages/auth/Register';

/**
 * Every route. Each role's pages live in their own file (student.tsx, mentor.tsx, mentorship.tsx,
 * admin.tsx) and load lazily; this file wires the public, guest and logged-in shells around them.
 */

function Root() {
  useAccountSwitch();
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
      {
        element: <GuestOnly />,
        children: [
          // The sign-in page is also the home page; there's no separate landing page.
          { path: '/', element: <LoginPage /> },
          { path: '/login', element: <LoginPage /> },
          // A first sign-in fills in the profile for its role; there is no separate sign-up.
          { path: '/welcome/student', element: <RegisterPage /> },
          { path: '/welcome/mentor', element: <ApplyPage /> },
          { path: '/register', element: <Navigate to="/login" replace /> },
          { path: '/apply', element: <Navigate to="/login" replace /> },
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
              studentProfileRoute,
              mentorProfileRoute,
              { element: <RequireAuth roles={['STUDENT']} />, children: studentRoutes },
              { element: <RequireAuth roles={['MENTOR']} />, children: mentorRoutes },
              { element: <RequireAuth roles={['STUDENT', 'MENTOR']} />, children: mentorshipRoutes },
              { element: <RequireAuth roles={['ADMIN']} />, children: adminRoutes },
            ],
          },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
