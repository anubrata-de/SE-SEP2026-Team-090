import { act, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api';
import { watchMock, watchServer } from '@/api/live';
import { getDb } from '@/mocks/core';
import { heading, renderApp, seedUser } from '../setup/render';

class FakeEventSource extends EventTarget {
  static readonly CLOSED = 2;
  static all: FakeEventSource[] = [];
  readyState = 1;
  onerror?: () => void;
  constructor(
    readonly url: string,
    readonly init: EventSourceInit,
  ) {
    super();
    FakeEventSource.all.push(this);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
}

const open = () => FakeEventSource.all.filter((s) => s.readyState !== FakeEventSource.CLOSED);

function setHidden(hidden: boolean) {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('watching the server', () => {
  let stop = () => {};
  const changed = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('EventSource', FakeEventSource);
    FakeEventSource.all = [];
    changed.mockClear();
    stop = watchServer(changed);
  });
  afterEach(() => stop());

  it('opens one stream with the session cookie, and reports each change', () => {
    const [stream] = open();
    expect(stream).toMatchObject({ url: 'http://api.test/api/v1/me/notifications/stream', init: { withCredentials: true } });
    stream!.dispatchEvent(new Event('change'));
    stream!.dispatchEvent(new Event('change'));
    expect(changed).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10 * 60_000);
    expect(changed).toHaveBeenCalledTimes(2); // No timer asks in between.
  });

  it('disconnects while the tab is hidden and reconnects when it is back', () => {
    setHidden(true);
    expect(open()).toHaveLength(0);
    setHidden(false);
    expect(open()).toHaveLength(1);
    stop();
    expect(open()).toHaveLength(0);
    setHidden(false);
    expect(open()).toHaveLength(0);
  });

  it('leaves a dropped connection to the browser, and tries a refused one again later', () => {
    const [stream] = open();
    stream!.readyState = 0; // CONNECTING
    stream!.onerror!();
    expect(changed).not.toHaveBeenCalled();

    stream!.readyState = FakeEventSource.CLOSED;
    stream!.onerror!();
    expect(changed).toHaveBeenCalledTimes(1);
    expect(open()).toHaveLength(0);
    vi.advanceTimersByTime(30_000);
    expect(open()).toHaveLength(1);
  });
});

it('looks again on a timer in mock mode, until stopped', () => {
  vi.useFakeTimers();
  const changed = vi.fn();
  const stop = watchMock(changed);
  vi.advanceTimersByTime(60_000);
  expect(changed).toHaveBeenCalledTimes(2);
  stop();
  vi.advanceTimersByTime(60_000);
  expect(changed).toHaveBeenCalledTimes(2);
});

it('updates the bell when something new arrives', async () => {
  const ticks: (() => void)[] = [];
  const realSetInterval = globalThis.setInterval;
  vi.spyOn(globalThis, 'setInterval').mockImplementation(((run: () => void, ms?: number) => {
    if (ms === 30_000) ticks.push(run);
    return realSetInterval(run, ms);
  }) as typeof setInterval);
  await renderApp('/student', 'student');
  await heading(/Aarav/);
  const unread = async () => (await api.listNotifications()).filter((n) => !n.read_at).length;
  const before = await unread();
  await screen.findByRole('link', { name: `Notifications, ${before} unread` });

  const row = getDb().notifications.find((n) => n.user_id === seedUser('Aarav Sen').id)!;
  getDb().notifications.push({ ...row, id: 99_999, read_at: null });
  act(() => ticks.forEach((tick) => tick()));
  await waitFor(() => expect(screen.getByRole('link', { name: `Notifications, ${before + 1} unread` })).toBeTruthy());
});
