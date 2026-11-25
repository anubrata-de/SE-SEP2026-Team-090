import { describe, expect, it } from 'vitest';
import { formatDateTime, formatTime, fromIstInput, greeting, istDay, toIstInput } from '@/utils/format';

// 13:30 UTC is 19:00 IST; 20:00 UTC is already the next day (01:30) in IST.
const EVENING = '2026-11-25T13:30:00.000Z';
const LATE = '2026-11-25T20:00:00.000Z';

describe('times are shown in IST, whatever the viewer time zone', () => {
  it('formats times and dates in IST', () => {
    expect(formatTime(EVENING)).toBe('7:00 PM IST');
    expect(formatDateTime(LATE)).toBe('Thu 26 Nov, 1:30 AM IST');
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
    expect(greeting(new Date(EVENING))).toBe('Good evening');
  });
});
