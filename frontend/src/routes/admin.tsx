import type { RouteObject } from 'react-router';
import { page } from '@/routes/lazyPage';

/** Admin pages. */
export const adminRoutes: RouteObject[] = [
  { path: '/admin', lazy: page(() => import('@/pages/admin/Insights'), 'AdminInsightsPage') },
  { path: '/admin/verification', lazy: page(() => import('@/pages/admin/Verification'), 'AdminVerificationPage') },
  { path: '/admin/users', lazy: page(() => import('@/pages/admin/Users'), 'AdminUsersPage') },
  { path: '/admin/reports', lazy: page(() => import('@/pages/admin/Reports'), 'AdminReportsPage') },
  { path: '/admin/tags', lazy: page(() => import('@/pages/admin/Tags'), 'AdminTagsPage') },
  { path: '/admin/settings', lazy: page(() => import('@/pages/admin/Settings'), 'AdminSettingsPage') },
  { path: '/admin/audit-log', lazy: page(() => import('@/pages/admin/AuditLog'), 'AdminAuditLogPage') },
];
