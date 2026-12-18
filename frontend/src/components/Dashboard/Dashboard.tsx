import { useEffect, useId, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import type { LucideIcon } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { TONE, type Tone } from '@/constants/tone';
import { cn } from '@/utils/cn';

/**
 * Building blocks for the student and mentor dashboards: colour-coded stat tiles, titled panels
 * and compact rows. Colours follow the app's colour key (constants/tone.ts), and every colour
 * also comes with words, so colour is never the only signal.
 */

/** The colour key, in the order the dashboards list it. */
export const COLOUR_KEY: { tone: Tone; label: string }[] = [
  { tone: 'warning', label: 'Needs you' },
  { tone: 'success', label: 'Agreed or active' },
  { tone: 'default', label: 'Waiting for a reply' },
  { tone: 'destructive', label: 'Missed or declined' },
  { tone: 'neutral', label: 'Held or finished' },
];

export function ColourKey({ className, id }: { className?: string; id?: string }) {
  return (
    <ul id={id} className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs font-medium text-subtle', className)} aria-label="Colour key">
      {COLOUR_KEY.map((k) => (
        <li key={k.tone} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('size-2.5 rounded-full', TONE[k.tone].dot)} />
          {k.label}
        </li>
      ))}
    </ul>
  );
}

/** How long a dashboard shows its colour key before folding it into a dot. */
export const KEY_SHOWN_MS = 3000;

// The key's own colours round a wheel, so the folded dot hints at what it opens.
const KEY_WHEEL =
  'conic-gradient(hsl(var(--warning-mark)), hsl(var(--success-mark)), hsl(var(--primary)), hsl(var(--destructive)), hsl(var(--muted-foreground)), hsl(var(--warning-mark)))';

/**
 * The dashboards' colour key. It shows for a few seconds, then folds into a rainbow dot; clicking the dot
 * opens it again, and clicking the open key folds it. It stays open while the pointer is on it, and once
 * someone has opened or folded it themselves it no longer folds on its own.
 */
export function FoldingColourKey({ className }: { className?: string }) {
  const [open, setOpen] = useState(true);
  const [chosen, setChosen] = useState(false);
  const [hovering, setHovering] = useState(false);
  const list = useId();

  useEffect(() => {
    if (!open || chosen || hovering) return undefined;
    const timer = window.setTimeout(() => setOpen(false), KEY_SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [open, chosen, hovering]);

  // The whole pill takes the click; the button inside is what a keyboard reaches, and its click bubbles here.
  const toggle = () => {
    setChosen(true);
    setOpen((was) => !was);
  };

  return (
    <div
      onClick={toggle}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
      className={cn(
        'cursor-pointer items-center gap-3 rounded-full border border-button-edge/40 bg-card shadow-neu-xs transition-[padding] duration-300 motion-reduce:transition-none',
        open ? 'py-2 pl-2 pr-4' : 'p-2',
        className,
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={list}
        aria-label={open ? 'Hide the colour key' : 'Show the colour key'}
        className="flex size-5 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span aria-hidden="true" className="size-4 rounded-full shadow-neu-xs" style={{ background: KEY_WHEEL }} />
      </button>
      <ColourKey className={cn('animate-in fade-in-0 motion-reduce:animate-none', !open && 'hidden')} id={list} />
    </div>
  );
}

interface StatTileProps {
  label: string;
  value: ReactNode;
  suffix?: ReactNode;
  icon: LucideIcon;
  /** Tints the whole tile. Leave unset when the number carries no judgement. */
  tone?: Tone;
  /** Says in words what the colour means ("Limit reached"). */
  note?: ReactNode;
  footer?: ReactNode;
  /** Makes the tile a link to the page with the details. */
  to?: string;
}

/** A compact stat tile, tinted by its tone so the dashboard reads at a glance. */
export function StatTile({ label, value, suffix, icon: Icon, tone, note, footer, to }: StatTileProps) {
  const body = (
    <>
      <span className="flex items-center gap-2.5">
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-xl text-white',
            tone ? TONE[tone].dot : 'bg-muted-foreground/70',
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <span className="text-sm font-semibold leading-tight text-subtle">{label}</span>
      </span>
      <span className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1">
        <span className={cn('text-[26px] font-bold leading-none tabular-nums', tone ? TONE[tone].text : 'text-foreground')}>{value}</span>
        {suffix && <span className="text-sm font-medium text-muted-foreground">{suffix}</span>}
        {note && <span className={cn('ml-auto text-xs font-semibold', tone ? TONE[tone].text : 'text-muted-foreground')}>{note}</span>}
      </span>
      {footer && <span className="mt-auto">{footer}</span>}
    </>
  );
  const className = cn(
    'relative flex flex-col gap-2.5 overflow-hidden rounded-2xl border px-4 py-3.5 shadow-neu-sm',
    'before:absolute before:inset-y-0 before:left-0 before:w-1',
    tone ? [TONE[tone].soft, TONE[tone].edge, TONE_BORDER[tone]] : 'border-button-edge/50 bg-card before:bg-muted-foreground/40',
  );
  return to ? (
    <Link
      to={to}
      className={cn(className, 'transition-shadow hover:shadow-neu-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
    >
      {body}
    </Link>
  ) : (
    <Card className={className}>{body}</Card>
  );
}

const TONE_BORDER: Record<Tone, string> = {
  success: 'border-success-mark/30',
  default: 'border-primary/25',
  warning: 'border-warning-mark/35',
  destructive: 'border-destructive/30',
  neutral: 'border-button-edge/60',
};

interface PanelProps {
  title: string;
  icon: LucideIcon;
  tone: Tone;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** A titled dashboard section: tinted icon, title, count pill and an optional action. */
export function Panel({ title, icon: Icon, tone, count, action, children, className }: PanelProps) {
  const id = `panel-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;
  return (
    <section className={cn('flex min-w-0 flex-col gap-3', className)} aria-labelledby={id}>
      <div className="flex min-h-9 items-center justify-between gap-3">
        <h2 id={id} className="flex items-center gap-2 text-[17px] font-bold">
          <span className={cn('flex size-7 items-center justify-center rounded-lg', TONE[tone].soft, TONE[tone].text)}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
          {title}
          {count !== undefined && (
            <span className={cn('rounded-full px-2 py-0.5 text-xs font-bold tabular-nums', TONE[tone].soft, TONE[tone].text)}>{count}</span>
          )}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** The card that holds a panel's rows, with a divider between rows. */
export function RowList({ children }: { children: ReactNode }) {
  return (
    <Card className="overflow-hidden border border-button-edge/40 shadow-neu-sm">
      <ul className="divide-y divide-border">{children}</ul>
    </Card>
  );
}

const ROW = 'relative flex items-center gap-3 py-3.5 pl-5 pr-4 before:absolute before:inset-y-2.5 before:left-0 before:w-1 before:rounded-r-full';

/**
 * One row: a coloured bar on the left in the row's tone, and a tinted background when the row
 * needs the viewer (`highlight`). Pass `to` to make the whole row a link.
 */
export function Row({
  tone,
  highlight,
  highlightTone,
  to,
  label,
  children,
}: {
  tone: Tone;
  highlight?: boolean;
  /** Tint with another tone than the bar's, e.g. blue for "unread" on any kind of row. */
  highlightTone?: Tone;
  to?: string;
  label?: string;
  children: ReactNode;
}) {
  const className = cn(ROW, TONE[tone].edge, highlight && TONE[highlightTone ?? tone].soft);
  return (
    <li>
      {to ? (
        <Link
          to={to}
          aria-label={label}
          className={cn(
            className,
            'transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
          )}
        >
          {children}
        </Link>
      ) : (
        <div className={className}>{children}</div>
      )}
    </li>
  );
}

/** A one-line empty message inside a panel, smaller than the full-page empty state. */
export function PanelEmpty({ icon: Icon, children, action }: { icon: LucideIcon; children: ReactNode; action?: ReactNode }) {
  return (
    <Card className="flex flex-wrap items-center gap-3 border border-dashed border-button-edge/70 px-5 py-4 text-sm text-muted-foreground shadow-none">
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{children}</span>
      {action}
    </Card>
  );
}

/** Two skeleton rows while a panel loads. */
export function PanelLoading({ rows = 2 }: { rows?: number }) {
  return (
    <Card className="flex flex-col gap-3 p-4" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="h-10 animate-pulse rounded-xl bg-muted" />
      ))}
    </Card>
  );
}
