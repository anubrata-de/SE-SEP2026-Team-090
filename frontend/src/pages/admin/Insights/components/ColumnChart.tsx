import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { ChartTooltipText, useChartFocus, type ChartDatum } from '@/pages/admin/Insights/components/chartFocus';
import { cn } from '@/utils/cn';

/** The top of the value axis: two clean steps (1, 2 or 5 times a power of ten) that reach `max`. */
export function niceTop(max: number): number {
  const half = Math.max(1, max / 2);
  const power = 10 ** Math.floor(Math.log10(half));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= half)!;
  return step * 2;
}

/**
 * A single-series column chart in one hue, so it needs no legend: the title says what it counts.
 * Columns are at most 24px wide, 2px apart, square at the baseline and rounded at the top, with
 * value ticks on hairline gridlines and the tallest column labelled.
 *
 * Pointing at a column, or moving through the columns with the arrow keys once the chart has
 * focus, shows its value and label in a tooltip above it, so nothing around the chart moves.
 * Every number is also in the table view the card offers.
 */
export function ColumnChart({
  data,
  title,
  unit,
  xLabels,
  height,
}: {
  data: ChartDatum[];
  title: string;
  /** What a value counts, singular, e.g. "student"; the tooltip adds the plural. */
  unit: string;
  /** Under the chart, spread evenly from the first column to the last. */
  xLabels: string[];
  height: number;
}) {
  const { active, setActive, group, spoken } = useChartFocus(data, title, unit);
  const top = niceTop(Math.max(0, ...data.map((d) => d.value)));
  const ticks = [0, top / 2, top];
  const at = (value: number) => `${(value / top) * 100}%`;
  // The tallest column, the latest if several tie.
  const peak = data.reduce((best, d, i) => (d.value > 0 && d.value >= (data[best]?.value ?? 0) ? i : best), -1);

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium text-subtle">{title}</h3>
      {spoken}
      <div className="grid grid-cols-[auto_1fr] gap-x-2">
        <div aria-hidden="true" className="relative text-right text-xs tabular-nums text-muted-foreground" style={{ height }}>
          {/* Keeps the column as wide as the widest tick. */}
          <span className="invisible">{top}</span>
          <div className="absolute inset-x-0 bottom-0 top-5">
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2 leading-none" style={{ bottom: at(t) }}>
                {t}
              </span>
            ))}
          </div>
        </div>
        <div {...group} style={{ height }}>
          {/* Room above the top gridline for the peak's label. */}
          <div className="absolute inset-x-0 bottom-0 top-5">
            {ticks.map((t) => (
              <div
                key={t}
                aria-hidden="true"
                className={cn('absolute inset-x-0 border-t', t === 0 ? 'border-input' : 'border-border')}
                style={{ bottom: at(t) }}
              />
            ))}
            <div className="absolute inset-0 flex items-end gap-[2px]">
              {data.map((d, i) => (
                <Tooltip key={i} open={active === i}>
                  <TooltipTrigger asChild>
                    <div
                      data-testid="column"
                      aria-hidden="true"
                      className="relative flex h-full flex-1 items-end justify-center"
                      onPointerEnter={() => setActive(i)}
                    >
                      <div
                        className={cn('w-full max-w-6 rounded-t-[4px] transition-colors', active === i ? 'bg-primary-hover' : 'bg-primary')}
                        style={{ height: at(d.value) }}
                      />
                      {i === peak && (
                        <span className="absolute text-xs font-semibold tabular-nums" style={{ bottom: `calc(${at(d.value)} + 2px)` }}>
                          {d.value}
                        </span>
                      )}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="top" aria-hidden="true">
                    <ChartTooltipText datum={d} unit={unit} />
                  </TooltipContent>
                </Tooltip>
              ))}
            </div>
          </div>
        </div>
        <div aria-hidden="true" className="col-start-2 mt-1 flex justify-between text-xs text-muted-foreground">
          {xLabels.map((l, i) => (
            <span key={i}>{l}</span>
          ))}
        </div>
      </div>
    </div>
  );
}
