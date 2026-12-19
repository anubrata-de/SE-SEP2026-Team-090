import { useState } from 'react';
import { formatWeekday } from '@/utils/format';
import type { DayCount } from '@/types';
import type { ChartDatum } from './chartFocus';
import { LinePlot, LineSparkline } from './LineSparkline';

const UNIT = 'action';
const count = (n: number) => `${n} ${UNIT}${n === 1 ? '' : 's'}`;
const totalOf = (days: DayCount[]) => days.reduce((sum, day) => sum + day.count, 0);
const asData = (days: DayCount[]): ChartDatum[] => days.map((day) => ({ label: formatWeekday(day.date), value: day.count }));

/** A student's last 30 days in a table cell: a line, a point a day, and the total. Each line has its own scale. */
export function RecentActivityCell({ days }: { days: DayCount[] }) {
  const [active, setActive] = useState<number | null>(null);
  const total = totalOf(days);
  if (!total) return <span className="text-sm text-muted-foreground">No activity</span>;
  return (
    <div className="flex items-center gap-3 py-3 leading-normal">
      <div
        role="img"
        aria-label={`${count(total)} in the last ${days.length} days`}
        className="relative h-9 min-w-0 flex-1"
        onPointerLeave={() => setActive(null)}
      >
        <LinePlot data={asData(days)} unit={UNIT} active={active} onActive={setActive} minTop={3} />
      </div>
      <span aria-hidden="true" className="w-7 text-right font-semibold tabular-nums">
        {total}
      </span>
    </div>
  );
}

/** The same line, larger and readable with the arrow keys, for the score's breakdown. */
export function RecentActivityChart({ days }: { days: DayCount[] }) {
  return (
    <LineSparkline
      data={asData(days)}
      title={`Activity, last ${days.length} days`}
      unit={UNIT}
      height={64}
      summary={<p className="text-sm text-muted-foreground">{count(totalOf(days))}: sessions held, messages sent and feedback given.</p>}
    />
  );
}
