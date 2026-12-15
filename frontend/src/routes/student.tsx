import type { RouteObject } from 'react-router';
import { RequireAuth } from '@/routes/guards';
import { page } from '@/routes/lazyPage';

/** Pages for verified students. */
export const studentRoutes: RouteObject[] = [
  { path: '/student', handle: { wide: true }, lazy: page(() => import('@/pages/student/Dashboard'), 'StudentDashboard') },
  { path: '/mentors', handle: { wide: true }, lazy: page(() => import('@/pages/student/FindMentors'), 'FindMentorsPage') },
  { path: '/mentors/:id', lazy: page(() => import('@/pages/student/MentorProfile'), 'MentorProfilePage') },
  { path: '/student/requests', lazy: page(() => import('@/pages/student/MyRequests'), 'MyRequestsPage') },
];

/** The student's profile, open while unverified so they can fix it and resubmit (D-11). */
export const studentProfileRoute: RouteObject = {
  element: <RequireAuth roles={['STUDENT']} verified={false} />,
  children: [{ path: '/student/profile', lazy: page(() => import('@/pages/student/Profile'), 'StudentProfilePage') }],
};
