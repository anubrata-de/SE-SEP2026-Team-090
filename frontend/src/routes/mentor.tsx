import type { RouteObject } from 'react-router';
import { RequireAuth } from '@/routes/guards';
import { page } from '@/routes/lazyPage';

/** Pages for verified mentors. */
export const mentorRoutes: RouteObject[] = [
  { path: '/mentor', handle: { wide: true }, lazy: page(() => import('@/pages/mentor/Dashboard'), 'MentorDashboard') },
  { path: '/mentor/requests', lazy: page(() => import('@/pages/mentor/Inbox'), 'MentorInboxPage') },
];

/** The mentor's profile, open while unverified so they can fix it and resubmit (D-11). */
export const mentorProfileRoute: RouteObject = {
  element: <RequireAuth roles={['MENTOR']} verified={false} />,
  children: [{ path: '/mentor/profile', lazy: page(() => import('@/pages/mentor/ProfileEdit'), 'MentorProfileEditPage') }],
};
