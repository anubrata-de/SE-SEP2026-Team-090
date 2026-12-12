import type { RouteObject } from 'react-router';
import { page } from '@/routes/lazyPage';

/** Pages both participants share. */
export const mentorshipRoutes: RouteObject[] = [
  { path: '/mentorships', lazy: page(() => import('@/pages/mentorship/List'), 'MentorshipsPage') },
  { path: '/mentorships/:id', lazy: page(() => import('@/pages/mentorship/Detail'), 'MentorshipPage') },
];
