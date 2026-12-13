import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { announceSession, onSessionMessage, type SessionMessage } from '@/context/tabSync';
import { DB_VERSION } from '@/mocks/db';
import { getDb } from '@/mocks/core';
import { currentPath, demo, heading, renderApp, seedUser } from '../setup/render';

const KEY = 'mentor-connect.session';

/** What a browser does in this tab when another tab writes the key. */
function fromAnotherTab(message: SessionMessage | string, key = KEY) {
  const newValue = typeof message === 'string' ? message : JSON.stringify({ ...message, at: Date.now() });
  fireEvent(window, new StorageEvent('storage', { key, newValue }));
}

describe('session messages between tabs', () => {
  it('writes each message and removes it at once, keeping nothing in storage', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    announceSession({ type: 'signed-in', userId: 7 });
    expect(setItem).toHaveBeenCalledWith(KEY, expect.stringContaining('"userId":7'));
    expect(localStorage.getItem(KEY)).toBeNull();
  });

  it('does without storage when the browser refuses it', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });
    expect(() => announceSession({ type: 'signed-out' })).not.toThrow();
  });

  it('passes on only well-formed messages under its own key, until it stops listening', () => {
    const handler = vi.fn();
    const stop = onSessionMessage(handler);
    fromAnotherTab({ type: 'signed-out' }, 'some-other-key');
    fireEvent(window, new StorageEvent('storage', { key: KEY, newValue: null })); // the removal
    fromAnotherTab('not json');
    fromAnotherTab(JSON.stringify({ type: 'signed-in' })); // no user id
    fromAnotherTab(JSON.stringify({ type: 'something-else' }));
    expect(handler).not.toHaveBeenCalled();

    fromAnotherTab({ type: 'signed-in', userId: 3 });
    expect(handler).toHaveBeenCalledWith(expect.objectContaining({ type: 'signed-in', userId: 3 }));
    stop();
    fromAnotherTab({ type: 'signed-out' });
    expect(handler).toHaveBeenCalledTimes(1);
  });
});

describe('every open tab follows a sign-in or sign-out', () => {
  it('tells the other tabs when this one logs out', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const { user } = await renderApp('/student', 'student');
    await user.click(await screen.findByRole('button', { name: 'Account menu for Aarav Sen' }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: /Log out/ }));
    await waitFor(() => expect(currentPath()).toBe('/login'));
    expect(setItem).toHaveBeenCalledWith(KEY, expect.stringContaining('"signed-out"'));
  });

  it('goes to the sign-in page when another tab logs out', async () => {
    await renderApp('/student', 'student');
    await heading(/Aarav/);
    getDb().current_user_id = null; // the shared session has ended
    fromAnotherTab({ type: 'signed-out' });
    expect(await screen.findByText('You logged out in another tab')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/login'));
  });

  it('ignores a log-out elsewhere when it is already signed out', async () => {
    await renderApp('/login');
    await screen.findByRole('heading', { name: 'Log in' });
    fromAnotherTab({ type: 'signed-out' });
    expect(screen.queryByText('You logged out in another tab')).toBeNull();
  });

  it('opens the new account’s home page when another tab signs in as someone else', async () => {
    await renderApp('/student/requests', 'student');
    await heading('My requests');
    const meera = seedUser(demo('mentor').name);
    getDb().current_user_id = meera.id; // the other tab's sign-in replaced the shared session
    fromAnotherTab({ type: 'signed-in', userId: meera.id });
    expect(await screen.findByText('You signed in as Meera Iyer in another tab')).toBeTruthy();
    await waitFor(() => expect(currentPath()).toBe('/mentor'));
  });

  it('signs in a signed-out tab when another tab signs in', async () => {
    await renderApp('/login');
    await screen.findByRole('heading', { name: 'Log in' });
    const aarav = seedUser(demo('student').name);
    getDb().current_user_id = aarav.id;
    fromAnotherTab({ type: 'signed-in', userId: aarav.id });
    await waitFor(() => expect(currentPath()).toBe('/student'));
    expect(screen.queryByText(/in another tab/)).toBeNull();
  });

  it('stays put when another tab signs in as the same person', async () => {
    await renderApp('/student/requests', 'student');
    await heading('My requests');
    fromAnotherTab({ type: 'signed-in', userId: seedUser(demo('student').name).id });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(currentPath()).toBe('/student/requests');
    expect(screen.queryByText(/in another tab/)).toBeNull();
  });
});

describe('demo tabs share one mock database', () => {
  it('takes up the database another tab saved, and ignores a broken or older copy', () => {
    const saved = { ...getDb(), current_user_id: 12345 };
    fromAnotherTab(JSON.stringify({ ...saved, version: DB_VERSION - 1 }), 'mentor-connect.mock-db');
    fromAnotherTab('{broken', 'mentor-connect.mock-db');
    expect(getDb().current_user_id).not.toBe(12345);

    fromAnotherTab(JSON.stringify(saved), 'mentor-connect.mock-db');
    expect(getDb().current_user_id).toBe(12345);
  });
});
