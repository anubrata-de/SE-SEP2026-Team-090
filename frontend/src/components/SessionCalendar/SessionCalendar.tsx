import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { UpcomingSession } from '@/hooks/useUpcomingSessions';
import { ToneDot } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatTime, istDay } from '@/utils/format';
import { TONE, type Tone } from '@/constants/tone';
import { cn } from '@/utils/cn';
import type { Session } from '@/types';

const monthTitle = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' });
const dayTitle = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** What each marker colour means on the calendar, in the order the legend lists them. */
const MARKER: { tone: Tone; label: string }[] = [
  { tone: 'warning', label: 'Needs you' },
  { tone: 'success', label: 'Agreed' },
  { tone: 'default', label: 'Waiting for them' },
  { tone: 'neutral', label: 'Held' },
  { tone: 'destructive', label: 'Missed' },
];
const MARKER_LABEL = Object.fromEntries(MARKER.map((m) => [m.tone, m.label])) as Record<Tone, string>;
const MARKER_ORDER = Object.fromEntries(MARKER.map((m, i) => [m.tone, i])) as Record<Tone, number>;

/**
 * The colour-key tone of a session from the viewer's side, or null for sessions
 * that never happened (declined or cancelled), which the calendar leaves out.
 */
function markerTone(session: Session, viewerId: number, now: number): Tone | null {
  switch (session.status) {
    case 'PROPOSED':
      return session.proposed_by.id === viewerId ? 'default' : 'warning';
    case 'SCHEDULED':
      // Once the time has passed, someone needs to mark it completed or missed.
      return new Date(session.scheduled_at).getTime() > now ? 'success' : 'warning';
    case 'COMPLETED':
      return 'neutral';
    case 'MISSED':
      return 'destructive';
    default:
      return null;
  }
}

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const keyOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/** Monday-first weeks covering the month, padded with the neighbouring months' days. */
function monthGrid(month: Date): Date[][] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const weeks: Date[][] = [];
  for (let day = start; day <= last || weeks.length === 0; ) {
    const week = Array.from({ length: 7 }, (_, i) => addDays(day, i));
    weeks.push(week);
    day = addDays(day, 7);
  }
  return weeks;
}

interface Entry {
  item: UpcomingSession;
  tone: Tone;
}

/**
 * A month view of the viewer's sessions with colour-coded markers, for the
 * student and mentor dashboards. Pick a day to see its sessions; arrow keys
 * move between days and Page Up / Page Down change the month.
 */
export function SessionCalendar({
  items,
  viewerId,
  isPending,
  compact = false,
  showLegend = true,
}: {
  items: UpcomingSession[];
  viewerId: number;
  isPending: boolean;
  /** Shorter day cells, for dashboards that fit on one screen. */
  compact?: boolean;
  /** Hide the colour key when the page shows its own. */
  showLegend?: boolean;
}) {
  const today = istDay(new Date());
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [selected, setSelected] = useState(today);
  const [moveFocus, setMoveFocus] = useState(false);
  const buttons = useRef(new Map<string, HTMLButtonElement>());

  const byDay = useMemo(() => {
    const now = Date.now();
    const map = new Map<string, Entry[]>();
    for (const item of items) {
      const tone = markerTone(item.session, viewerId, now);
      if (!tone) continue;
      const key = keyOf(istDay(item.session.scheduled_at));
      map.set(key, [...(map.get(key) ?? []), { item, tone }]);
    }
    return map;
  }, [items, viewerId]);

  useEffect(() => {
    if (!moveFocus) return;
    buttons.current.get(keyOf(selected))?.focus();
    setMoveFocus(false);
  }, [moveFocus, selected]);

  const select = (day: Date, focus = false) => {
    setSelected(day);
    if (day.getMonth() !== month.getMonth() || day.getFullYear() !== month.getFullYear()) setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
    if (focus) setMoveFocus(true);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, day: Date) => {
    const moves: Record<string, () => Date> = {
      ArrowLeft: () => addDays(day, -1),
      ArrowRight: () => addDays(day, 1),
      ArrowUp: () => addDays(day, -7),
      ArrowDown: () => addDays(day, 7),
      Home: () => addDays(day, -((day.getDay() + 6) % 7)),
      End: () => addDays(day, 6 - ((day.getDay() + 6) % 7)),
      PageUp: () => new Date(day.getFullYear(), day.getMonth() - 1, Math.min(day.getDate(), 28)),
      PageDown: () => new Date(day.getFullYear(), day.getMonth() + 1, Math.min(day.getDate(), 28)),
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    select(move(), true);
  };

  const weeks = monthGrid(month);
  const inMonth = (d: Date) => d.getMonth() === month.getMonth();
  const tabbable = inMonth(selected) ? keyOf(selected) : keyOf(new Date(month.getFullYear(), month.getMonth(), 1));
  const monthCount = [...byDay.entries()]
    .filter(([key]) => key.startsWith(`${month.getFullYear()}-${month.getMonth()}-`))
    .reduce((sum, [, list]) => sum + list.length, 0);
  const dayEntries = byDay.get(keyOf(selected)) ?? [];
  const next = items.find(({ session }) => {
    const at = new Date(session.scheduled_at);
    return istDay(at) > selected && markerTone(session, viewerId, Date.now()) !== null && at.getTime() > Date.now();
  });

  return (
    <Card className={cn('flex flex-col p-5', compact ? 'gap-3 border border-button-edge/40 shadow-neu-sm' : 'gap-4')}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <h2 className="whitespace-nowrap text-lg font-bold" aria-live="polite">
            {monthTitle.format(month)}
          </h2>
          <span className="text-sm text-muted-foreground">
            {isPending ? 'Loading sessions…' : `${monthCount} session${monthCount === 1 ? '' : 's'} this month`}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <Button variant="outline" size="icon" className="size-9" aria-label="Previous month" onClick={() => setMonth((m) => addMonths(m, -1))}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="sm" className="px-3" onClick={() => select(today)}>
            Today
          </Button>
          <Button variant="outline" size="icon" className="size-9" aria-label="Next month" onClick={() => setMonth((m) => addMonths(m, 1))}>
            <ChevronRight />
          </Button>
        </div>
      </div>

      {isPending ? (
        <Skeleton className={cn('w-full', compact ? 'h-52' : 'h-60')} />
      ) : (
        <table className="w-full table-fixed border-collapse" aria-label={`Sessions in ${monthTitle.format(month)}`}>
          <thead>
            <tr>
              {WEEKDAYS.map((d) => (
                <th key={d} scope="col" className="pb-1 text-center text-xs font-semibold text-muted-foreground">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {weeks.map((week) => (
              <tr key={keyOf(week[0] as Date)}>
                {week.map((day) => {
                  const key = keyOf(day);
                  const entries = byDay.get(key) ?? [];
                  const tones = [...new Set(entries.map((e) => e.tone))].sort((a, b) => MARKER_ORDER[a] - MARKER_ORDER[b]);
                  const isSelected = sameDay(day, selected);
                  const isToday = sameDay(day, today);
                  const summary = tones.map((t) => `${entries.filter((e) => e.tone === t).length} ${MARKER_LABEL[t].toLowerCase()}`).join(', ');
                  return (
                    <td key={key} className="p-0.5 text-center">
                      <button
                        type="button"
                        ref={(el) => {
                          if (el) buttons.current.set(key, el);
                          else buttons.current.delete(key);
                        }}
                        tabIndex={key === tabbable ? 0 : -1}
                        aria-pressed={isSelected}
                        aria-current={isToday ? 'date' : undefined}
                        aria-label={`${dayTitle.format(day)}${entries.length ? `: ${entries.length} session${entries.length === 1 ? '' : 's'}, ${summary}` : ''}`}
                        onClick={() => select(day)}
                        onKeyDown={(e) => onKeyDown(e, day)}
                        className={cn(
                          'mx-auto flex w-full max-w-12 flex-col items-center justify-center gap-1 rounded-lg text-sm tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          compact ? 'h-9' : 'h-11',
                          isSelected ? 'bg-primary font-semibold text-primary-foreground shadow-neu-xs' : 'hover:shadow-neu-inset-xs',
                          !isSelected && isToday && 'font-bold text-primary shadow-neu-inset-xs',
                          !isSelected && !inMonth(day) && 'text-muted-foreground/60',
                        )}
                      >
                        <span className="leading-none">{day.getDate()}</span>
                        <span className="flex h-1.5 items-center gap-0.5" aria-hidden="true">
                          {tones.slice(0, 3).map((t) => (
                            <span key={t} className={cn('size-1.5 rounded-full', isSelected ? 'bg-primary-foreground' : TONE[t].dot)} />
                          ))}
                        </span>
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {showLegend && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1.5" aria-label="Colour key">
          {MARKER.map((m) => (
            <li key={m.tone} className="flex items-center gap-1.5 text-xs text-subtle">
              <ToneDot tone={m.tone} /> {m.label}
            </li>
          ))}
        </ul>
      )}

      <section className={cn('flex flex-col gap-2 border-t', compact ? 'pt-3' : 'pt-4')} aria-label={`Sessions on ${dayTitle.format(selected)}`}>
        <h3 className="text-[15px] font-semibold">{sameDay(selected, today) ? `Today, ${shortDay.format(selected)}` : dayTitle.format(selected)}</h3>
        {dayEntries.length ? (
          <ul className="flex flex-col gap-2">
            {dayEntries.map(({ item: { session, mentorship }, tone }) => {
              const other = mentorship.student.id === viewerId ? mentorship.mentor : mentorship.student;
              return (
                <li key={session.id}>
                  <Link
                    to={`/mentorships/${mentorship.id}`}
                    className={cn(
                      'relative flex flex-col gap-0.5 rounded-2xl bg-background py-2.5 pl-5 pr-4 shadow-neu-xs transition-shadow before:absolute before:inset-y-3 before:left-0 before:w-1 before:rounded-r-full hover:shadow-neu-sm active:shadow-neu-inset-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      TONE[tone].edge,
                    )}
                  >
                    <span className="flex flex-wrap items-center justify-between gap-2 text-[15px] font-semibold">
                      {formatTime(session.scheduled_at)} · {session.duration_min} min
                      <span className={cn('text-xs font-semibold', TONE[tone].text)}>{MARKER_LABEL[tone]}</span>
                    </span>
                    <span className="text-sm text-subtle">With {other.name}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">Nothing on this day.</p>
            {next && (
              <Button variant="outline-primary" size="sm" onClick={() => select(istDay(next.session.scheduled_at))}>
                Next: {shortDay.format(new Date(next.session.scheduled_at))}
              </Button>
            )}
          </div>
        )}
      </section>
    </Card>
  );
}
