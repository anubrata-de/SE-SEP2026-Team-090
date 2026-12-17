import { describe, expect, it } from 'vitest';
import type { Me } from '@/types';
import { BADGE_TONE, navFor } from '@/components/layout/nav';
import { page } from '@/routes/lazyPage';

const user = (role: Me['role'], verification_status: Me['verification_status'] = 'VERIFIED') =>
  ({ role, verification_status }) as Me;
const paths = (me: Me) => navFor(me).map((item) => item.to);

describe('main navigation for each role', () => {
  it('gives students discovery, requests and mentorships', () => {
    expect(paths(user('STUDENT'))).toEqual(['/student', '/mentors', '/student/requests', '/mentorships']);
  });

  it('gives mentors their request inbox, with a count', () => {
    const items = navFor(user('MENTOR'));
    expect(items.map((i) => i.to)).toEqual(['/mentor', '/mentor/requests', '/mentorships']);
    expect(items.find((i) => i.to === '/mentor/requests')?.badgeKey).toBe('mentorInbox');
  });

  it('gives admins every admin page, with counts on the queues', () => {
    const items = navFor(user('ADMIN', 'PENDING'));
    expect(items).toHaveLength(7);
    expect(items.filter((i) => i.badgeKey).map((i) => i.badgeKey)).toEqual(['verification', 'openReports']);
  });

  it('makes open safety reports an alert and the queues a call for attention', () => {
    expect(BADGE_TONE).toEqual({ openReports: 'alert', verification: 'attention', mentorInbox: 'attention' });
  });

  it('gives unverified people only their status and profile (D-11)', () => {
    expect(paths(user('STUDENT', 'PENDING'))).toEqual(['/pending', '/student/profile']);
    expect(paths(user('MENTOR', 'REJECTED'))).toEqual(['/pending', '/mentor/profile']);
  });

  it('matches dashboards exactly, so sub-pages do not light them up', () => {
    expect(navFor(user('STUDENT'))[0]?.end).toBe(true);
    expect(navFor(user('ADMIN'))[0]?.end).toBe(true);
  });
});

describe('lazy pages', () => {
  it("loads a page module only when asked, and hands the named export to the router", async () => {
    const Dashboard = () => null;
    let loads = 0;
    const lazy = page(async () => {
      loads += 1;
      return { Dashboard, other: 1 };
    }, 'Dashboard');
    expect(loads).toBe(0);
    await expect(lazy()).resolves.toEqual({ Component: Dashboard });
    expect(loads).toBe(1);
  });
});
