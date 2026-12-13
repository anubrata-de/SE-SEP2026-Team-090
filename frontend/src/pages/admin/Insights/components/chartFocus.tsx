import { useState, type KeyboardEvent } from 'react';

export interface ChartDatum {
  /** What the tooltip calls the point, e.g. "Fri 12 Dec". */
  label: string;
  value: number;
}

/** "1 student", "7 students". */
const unitFor = (value: number, unit: string) => (value === 1 ? unit : `${unit}s`);

/** A tooltip's words: the value leads, the label follows. */
export function ChartTooltipText({ datum, unit }: { datum: ChartDatum; unit: string }) {
  return (
    <>
      <strong className="tabular-nums">{datum.value}</strong> {unitFor(datum.value, unit)} <span className="opacity-75">· {datum.label}</span>
    </>
  );
}

/**
 * Which point of a chart is being read. Pointing at a point sets it; so does focusing the plot,
 * which starts at the latest point, then the arrow keys, Home and End. Spread `group` on the plot.
 * `spoken` is a live region that tells a screen reader what the tooltip shows.
 */
export function useChartFocus(data: ChartDatum[], title: string, unit: string) {
  const [active, setActive] = useState<number | null>(null);
  const last = data.length - 1;
  const shown = active === null ? undefined : data[active];

  const onKeyDown = (e: KeyboardEvent) => {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity };
    if (!(e.key in moves)) return;
    e.preventDefault();
    setActive((i) => Math.min(last, Math.max(0, (i ?? last) + moves[e.key]!)));
  };

  return {
    active,
    setActive,
    shown,
    group: {
      role: 'group',
      tabIndex: 0,
      'aria-label': `${title}. Use the arrow keys to read each point.`,
      className: 'relative rounded-sm focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
      onFocus: () => setActive((i) => i ?? last),
      onBlur: () => setActive(null),
      onPointerLeave: () => setActive(null),
      onKeyDown,
    } as const,
    spoken: (
      <p aria-live="polite" className="sr-only">
        {shown && `${shown.value} ${unitFor(shown.value, unit)}, ${shown.label}`}
      </p>
    ),
  };
}
