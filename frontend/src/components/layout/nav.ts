import {
  ChartColumn,
  Flag,
  HeartHandshake,
  Inbox,
  LayoutDashboard,
  ScrollText,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Tags,
  Users,
  Hourglass,
  User,
  type LucideIcon,
} from 'lucide-react';
import type { Me } from '@/types';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Matches only the exact path (dashboards share a prefix with sub-pages). */
  end?: boolean;
  badgeKey?: 'mentorInbox' | 'verification' | 'openReports';
}

/** How loud each count is (COUNT_TONE): open safety reports are an alert, the queues need attention. */
export const BADGE_TONE: Record<NonNullable<NavItem['badgeKey']>, 'alert' | 'attention'> = {
  openReports: 'alert',
  verification: 'attention',
  mentorInbox: 'attention',
};

export function navFor(user: Me): NavItem[] {
  if (user.role === 'ADMIN') {
    return [
      { to: '/admin', label: 'Insights', icon: ChartColumn, end: true },
      { to: '/admin/verification', label: 'Verification', icon: ShieldCheck, badgeKey: 'verification' },
      { to: '/admin/users', label: 'Users', icon: Users },
      { to: '/admin/reports', label: 'Reports', icon: Flag, badgeKey: 'openReports' },
      { to: '/admin/tags', label: 'Tags', icon: Tags },
      { to: '/admin/settings', label: 'Settings', icon: Settings },
      { to: '/admin/audit-log', label: 'Audit log', icon: ScrollText },
    ];
  }
  if (user.verification_status !== 'VERIFIED') {
    return [
      { to: '/pending', label: 'Verification', icon: Hourglass },
      { to: user.role === 'STUDENT' ? '/student/profile' : '/mentor/profile', label: 'Profile', icon: User },
    ];
  }
  if (user.role === 'STUDENT') {
    return [
      { to: '/student', label: 'Dashboard', icon: LayoutDashboard, end: true },
      { to: '/mentors', label: 'Find mentors', icon: Search },
      { to: '/student/requests', label: 'My requests', icon: Send },
      { to: '/mentorships', label: 'Mentorships', icon: HeartHandshake },
    ];
  }
  return [
    { to: '/mentor', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/mentor/requests', label: 'Requests', icon: Inbox, badgeKey: 'mentorInbox' },
    { to: '/mentorships', label: 'Mentorships', icon: HeartHandshake },
  ];
}
