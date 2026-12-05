import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi } from '@/mocks';
import { getDb } from '@/mocks/core';
import { currentPath, heading, renderApp, seedUser } from '../setup/render';

const mine = () => getDb().notifications.filter((n) => n.user_id === seedUser('Aarav Sen').id);
const unread = () => mine().filter((n) => !n.read_at);

async function open() {
  const view = await renderApp('/notifications', 'student');
  await heading('Notifications');
  await screen.findByText(mine()[0]!.title);
  return view;
}

describe('notifications', () => {
  it('counts the unread ones and marks them all as read', async () => {
    const count = unread().length;
    expect(count).toBeGreaterThan(0);
    const { user } = await open();
    expect(screen.getByText(`${count} unread`)).toBeTruthy();
    expect(screen.getAllByLabelText('Unread')).toHaveLength(count);
    await user.click(screen.getByRole('button', { name: /Mark all as read/ }));
    expect(await screen.findByText('All caught up')).toBeTruthy();
    expect(await screen.findByText('You are all caught up.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Mark all as read/ })).toBeNull();
    expect(unread()).toHaveLength(0);
  });

  it('opens a linked notification and marks it read', async () => {
    const target = unread().find((n) => n.link)!;
    const { user } = await open();
    await user.click(screen.getByRole('link', { name: new RegExp(target.title) }));
    await waitFor(() => expect(currentPath()).toBe(target.link));
    await waitFor(() => expect(getDb().notifications.find((n) => n.id === target.id)!.read_at).not.toBeNull());
  });

  it('marks a notification without a link as read where it is', async () => {
    const target = unread()[0]!;
    target.link = null;
    target.body = '';
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: new RegExp(target.title) }));
    await waitFor(() => expect(getDb().notifications.find((n) => n.id === target.id)!.read_at).not.toBeNull());
    expect(currentPath()).toBe('/notifications');
  });

  it('does not mark a read notification again', async () => {
    const target = mine().find((n) => n.read_at && n.link)!;
    const mark = vi.spyOn(mockApi, 'markNotificationRead');
    const { user } = await open();
    await user.click(screen.getByRole('link', { name: new RegExp(target.title) }));
    expect(mark).not.toHaveBeenCalled();
  });

  it('says when there are none yet', async () => {
    getDb().notifications = getDb().notifications.filter((n) => n.user_id !== seedUser('Aarav Sen').id);
    await renderApp('/notifications', 'student');
    expect(await screen.findByText('No notifications yet')).toBeTruthy();
  });
});

describe('when the session ends (401)', () => {
  it('signs the user out if a page load is refused', async () => {
    vi.spyOn(mockApi, 'listNotifications').mockRejectedValue(new ApiError(401, 'UNAUTHENTICATED', 'Sign in again.'));
    await renderApp('/notifications', 'student');
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });

  it('signs the user out if an action is refused', async () => {
    vi.spyOn(mockApi, 'markAllNotificationsRead').mockRejectedValue(new ApiError(401, 'UNAUTHENTICATED', 'Sign in again.'));
    const { user } = await open();
    await user.click(screen.getByRole('button', { name: /Mark all as read/ }));
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });
});
