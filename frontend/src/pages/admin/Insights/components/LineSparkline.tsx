import type { ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ChartTooltipText, useChartFocus, type ChartDatum } from '@/pages/admin/Insights/components/chartFocus';

/** An 8px dot with a 2px ring in the card's colour, so it stays clear where it sits on the line. */
function Dot({ left, top }: { left: number; top: number }) {
  return (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-card"
      style={{ left: `${left}%`, top: `${top}%` }}
    />
  );
}

/**
 * The line itself, filling its container: 2px over a faint wash, with a dot on the latest point. Pointing anywhere
 * along it snaps to the nearest point, marks it with a hairline and a dot, and shows its value in a tooltip.
 */
export function LinePlot({
  data,
  unit,
  active,
  onActive,
  minTop = 1,
}: {
  data: ChartDatum[];
  unit: string;
  active: number | null;
  onActive: (i: number) => void;
  /** The scale goes at least this high, so one or two of something don't look like a peak. */
  minTop?: number;
}) {
  const shown = active === null ? undefined : data[active];
  const top = Math.max(minTop, ...data.map((d) => d.value));
  const last = data.length - 1;
  // Positions as percentages across and down the plot.
  const x = (i: number) => (last > 0 ? (i / last) * 100 : 50);
  const y = (value: number) => 100 - (value / top) * 100;
  const line = data.map((d, i) => `${x(i)},${y(d.value)}`).join(' ');

  return (
    // Inset so the dots at the top and bottom aren't cut off.
    <div className="absolute inset-1">
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
        <polygon points={`0,100 ${line} 100,100`} className="fill-primary" fillOpacity={0.1} />
        <polyline
          points={line}
          fill="none"
          className="stroke-primary"
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      {/* Each point owns the stretch closer to it than to its neighbours, top to bottom. */}
      {data.map((_, i) => (
        <div
          key={i}
          data-testid="point"
          aria-hidden="true"
          className="absolute inset-y-0"
          style={{
            left: `${i === 0 ? 0 : (x(i - 1) + x(i)) / 2}%`,
            right: `${i === last ? 0 : 100 - (x(i) + x(i + 1)) / 2}%`,
          }}
          onPointerEnter={() => onActive(i)}
        />
      ))}
      {shown && (
        <Tooltip key={active} open>
          <TooltipTrigger asChild>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-input"
              style={{ left: `${x(active!)}%` }}
            />
          </TooltipTrigger>
          <TooltipContent side="top" aria-hidden="true">
            <ChartTooltipText datum={shown} unit={unit} />
          </TooltipContent>
        </Tooltip>
      )}
      {shown && active !== last && <Dot left={x(active!)} top={y(shown.value)} />}
      {last >= 0 && <Dot left={x(last)} top={y(data[last]!.value)} />}
    </div>
  );
}

/**
 * A sparkline for a stat tile: one series as a 2px line over a faint wash, with no axis, and a dot
 * on the latest point. Pointing anywhere along it snaps to the nearest point, marks it with a
 * hairline and a dot, and shows its value in a tooltip; the arrow keys do the same once the chart
 * has focus. Every number is also in the table view the card offers.
 */
export function LineSparkline({
  data,
  title,
  unit,
  summary,
  height,
}: {
  data: ChartDatum[];
  title: string;
  /** What a value counts, singular, e.g. "session"; the tooltip adds the plural. */
  unit: string;
  /** Shown between the title and the line, e.g. the total. */
  summary: ReactNode;
  height: number;
}) {
  const { active, setActive, group, spoken } = useChartFocus(data, title, unit);

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-subtle">{title}</h3>
      {spoken}
      {summary}
      <div {...group} style={{ height }}>
        <LinePlot data={data} unit={unit} active={active} onActive={setActive} />
      </div>
    </div>
  );
}
