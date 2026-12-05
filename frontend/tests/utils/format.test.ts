import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  daysUntil,
  formatDate,
  formatDateTime,
  formatDay,
  formatTime,
  fromIstInput,
  greeting,
  inDays,
  initials,
  isPast,
  istDay,
  plural,
  timeAgo,
  toIstInput,
} from '@/utils/format';

// 13:30 UTC is 19:00 IST; 20:00 UTC is already the next day (01:30) in IST.
const EVENING = '2026-11-25T13:30:00.000Z';
const LATE = '2026-11-25T20:00:00.000Z';

describe('times are shown in IST, whatever the viewer time zone', () => {
  it('formats times and dates in IST', () => {
    expect(formatTime(EVENING)).toBe('7:00 PM IST');
    expect(formatDateTime(LATE)).toBe('Thu 26 Nov, 1:30 AM IST');
    expect(formatDay(LATE)).toBe('26 Nov');
    expect(formatDate(LATE)).toBe('26 Nov 2026');
  });

  it('puts an instant on its IST calendar day', () => {
    const day = istDay(LATE);
    expect([day.getFullYear(), day.getMonth() + 1, day.getDate()]).toEqual([2026, 11, 26]);
  });

  it('reads and writes the session picker as IST wall-clock time', () => {
    expect(toIstInput(new Date(EVENING))).toBe('2026-11-25T19:00');
    expect(fromIstInput('2026-11-25T19:00')).toBe(EVENING);
  });

  it('greets by the IST hour', () => {
    expect(greeting(new Date('2026-11-25T03:00:00Z'))).toBe('Good morning'); // 8:30 AM IST
    expect(greeting(new Date('2026-11-25T08:00:00Z'))).toBe('Good afternoon'); // 1:30 PM IST
    expect(greeting(new Date(EVENING))).toBe('Good evening');
  });
});

describe('times relative to now', () => {
  const NOW = new Date('2026-11-25T12:00:00.000Z');
  const at = (ms: number) => new Date(NOW.getTime() + ms).toISOString();
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('counts whole days ahead, rounding up', () => {
    expect(daysUntil(at(4 * DAY))).toBe(4);
    expect(daysUntil(at(3 * DAY + HOUR))).toBe(4);
    expect(daysUntil(at(-DAY))).toBe(-1);
  });

  it('says how long until something happens', () => {
    expect(inDays(at(-HOUR))).toBe('now');
    expect(inDays(at(0))).toBe('now');
    expect(inDays(at(10 * 60_000))).toBe('in 1 hour'); // never "in 0 hours"
    expect(inDays(at(HOUR))).toBe('in 1 hour');
    expect(inDays(at(5 * HOUR))).toBe('in 5 hours');
    expect(inDays(at(DAY))).toBe('tomorrow');
    expect(inDays(at(4 * DAY))).toBe('in 4 days');
  });

  it('says how long ago something happened, then switches to the date after a month', () => {
    expect(timeAgo(at(-20_000))).toBe('just now');
    expect(timeAgo(at(-5 * 60_000))).toBe('5 min ago');
    expect(timeAgo(at(-HOUR))).toBe('1 hour ago');
    expect(timeAgo(at(-3 * HOUR))).toBe('3 hours ago');
    expect(timeAgo(at(-DAY))).toBe('1 day ago');
    expect(timeAgo(at(-2 * DAY))).toBe('2 days ago');
    expect(timeAgo(at(-40 * DAY))).toBe('16 Oct 2026');
  });

  it('treats the current instant as past', () => {
    expect(isPast(at(0))).toBe(true);
    expect(isPast(at(-1))).toBe(true);
    expect(isPast(at(1))).toBe(false);
  });
});

describe('text helpers', () => {
  it('takes the initials of the first two names', () => {
    expect(initials('Meera Iyer')).toBe('MI');
    expect(initials('  sana   kapoor  rao ')).toBe('SK');
    expect(initials('Program')).toBe('P');
    expect(initials('')).toBe('');
  });

  it('pluralises a count', () => {
    expect(plural(1, 'request')).toBe('1 request');
    expect(plural(0, 'request')).toBe('0 requests');
    expect(plural(2, 'mentorship')).toBe('2 mentorships');
    expect(plural(3, 'reply', 'replies')).toBe('3 replies');
  });
});
