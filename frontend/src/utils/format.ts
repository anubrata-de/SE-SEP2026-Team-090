const DAY_MS = 86_400_000;

/**
 * Every date and time the app shows is India Standard Time, whatever the viewer's own time zone.
 * The API sends and stores UTC timestamps; only what people see is converted.
 */
export const TIME_ZONE = 'Asia/Kolkata';
const IST_OFFSET = '+05:30';

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: TIME_ZONE });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: TIME_ZONE });
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: TIME_ZONE });
const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TIME_ZONE });
const parts = new Intl.DateTimeFormat('en-GB', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: TIME_ZONE,
});

/** The IST wall-clock parts of an instant. */
function istParts(date: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const p = Object.fromEntries(parts.formatToParts(date).map(({ type, value }) => [type, value]));
  return { year: Number(p.year), month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute) };
}

/** "6 Nov" */
export function formatDay(iso: string): string {
  return dayMonth.format(new Date(iso));
}

/** "Fri 12 Dec", for a day on a chart. */
export const formatWeekday = (iso: string) => `${weekday.format(new Date(iso))} ${formatDay(iso)}`;

/** "6 Nov 2026" */
export function formatDate(iso: string): string {
  return dayMonthYear.format(new Date(iso));
}

/** "7:30 PM IST" */
export function formatTime(iso: string): string {
  return `${time.format(new Date(iso))} IST`;
}

/** "Thu 6 Nov, 7:30 PM IST" */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${weekday.format(d)} ${dayMonth.format(d)}, ${time.format(d)} IST`;
}

/** The IST calendar day an instant falls on, as a local Date at midnight (for calendars and grouping by day). */
export function istDay(when: string | Date): Date {
  const p = istParts(new Date(when));
  return new Date(p.year, p.month - 1, p.day);
}

/** Whole days from now until the date, rounded up ("expires in 4 days"). */
export function daysUntil(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / DAY_MS);
}

/** "in 4 days", "tomorrow", "today" */
export function inDays(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'now';
  const hours = ms / 3_600_000;
  if (hours < 24) {
    const shown = Math.max(1, Math.round(hours));
    return `in ${shown} hour${shown === 1 ? '' : 's'}`;
  }
  const days = Math.ceil(ms / DAY_MS);
  return days === 1 ? 'tomorrow' : `in ${days} days`;
}

/** "just now", "5 min ago", "3 hours ago", "2 days ago", then the date. */
export function timeAgo(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  const min = Math.round(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(iso);
}

export function isPast(iso: string): boolean {
  return new Date(iso).getTime() <= Date.now();
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** Value for <input type="datetime-local">, as IST wall-clock time ("2026-11-26T19:00"). */
export function toIstInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const p = istParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}

/** An <input type="datetime-local"> value read as IST, as a UTC ISO timestamp for the API. */
export function fromIstInput(value: string): string {
  return new Date(`${value}:00${IST_OFFSET}`).toISOString();
}

export function greeting(now = new Date()): string {
  const h = istParts(now).hour;
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
