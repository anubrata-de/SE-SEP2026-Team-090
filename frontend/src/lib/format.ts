const DAY_MS = 86_400_000;

const dayMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dayMonthYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short' });
const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });

/** "6 Nov" */
export function formatDay(iso: string): string {
  return dayMonth.format(new Date(iso));
}

/** "6 Nov 2026" */
export function formatDate(iso: string): string {
  return dayMonthYear.format(new Date(iso));
}

/** "7:30 PM" */
export function formatTime(iso: string): string {
  return time.format(new Date(iso));
}

/** "Thu 6 Nov, 7:30 PM" */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  return `${weekday.format(d)} ${dayMonth.format(d)}, ${time.format(d)}`;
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
  if (hours < 24) return `in ${Math.max(1, Math.round(hours))} hour${Math.round(hours) === 1 ? '' : 's'}`;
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

/** Value for <input type="datetime-local"> in the viewer's time zone. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}
