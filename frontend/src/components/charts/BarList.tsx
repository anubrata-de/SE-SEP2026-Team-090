import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

export interface BarDatum {
  label: string;
  value: number;
  /** Text shown at the end of the row, e.g. "74 · 58%". Defaults to the value. */
  display?: string;
  /** Extra detail for the hover tooltip. */
  detail?: string;
  /** Recessive tone for a bar that is a different kind of outcome (e.g. "no reply"). */
  muted?: boolean;
}

/**
 * A single-series horizontal bar chart: one hue, no legend, every value printed
 * as text so nothing depends on colour. Bars start square at the baseline and
 * round only at the data end. Hovering a row shows its exact numbers.
 */
export function BarList({ data, label, max, className }: { data: BarDatum[]; label: string; max?: number; className?: string }) {
  const top = max ?? Math.max(1, ...data.map((d) => d.value));
  return (
    <ul aria-label={label} className={cn('flex flex-col gap-2', className)}>
      {data.map((d) => {
        const pct = top > 0 ? (d.value / top) * 100 : 0;
        return (
          <li key={d.label}>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="grid cursor-default grid-cols-[minmax(96px,30%)_1fr_auto] items-center gap-3 rounded-md py-1 hover:bg-muted/60">
                  <span className="truncate text-sm text-subtle">{d.label}</span>
                  <span className="flex h-6 items-center border-l border-input">
                    <span
                      className={cn('block h-5 rounded-r-[4px] transition-[width]', d.muted ? 'bg-muted-foreground/45' : 'bg-primary')}
                      style={{ width: d.value > 0 ? `max(${pct}%, 3px)` : '0' }}
                    />
                  </span>
                  <span className="min-w-[3.5rem] text-right text-sm font-semibold tabular-nums">{d.display ?? d.value}</span>
                </div>
              </TooltipTrigger>
              <TooltipContent side="top">
                <span className="font-semibold">{d.label}:</span> {d.display ?? d.value}
                {d.detail && <span className="block text-ink-muted">{d.detail}</span>}
              </TooltipContent>
            </Tooltip>
          </li>
        );
      })}
    </ul>
  );
}
