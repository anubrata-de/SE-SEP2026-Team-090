import type { UseQueryResult } from '@tanstack/react-query';
import { LoadingBlock, QueryView } from '@/components/QueryState';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ColumnChart } from '@/pages/admin/Insights/components/ColumnChart';
import { LineSparkline } from '@/pages/admin/Insights/components/LineSparkline';
import type { ActivityInsight, ActivityWeek } from '@/types';
import { TIME_ZONE, formatDay } from '@/utils/format';

const DESCRIPTION =
  'Always the last 30 days and the last 12 weeks, whatever the period above. Days are India time; sign-ins are counted, never listed (D-16).';

const weekday = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: TIME_ZONE });

/** "Fri 12 Dec" for an India-time day sent as YYYY-MM-DD. */
const dayLabel = (date: string) => `${weekday.format(new Date(date))} ${formatDay(date)}`;

const WEEKLY: { key: Exclude<keyof ActivityWeek, 'week_start'>; title: string; unit: string }[] = [
  { key: 'sign_ups', title: 'Sign-ups', unit: 'sign-up' },
  { key: 'verified', title: 'Verified', unit: 'account' },
  { key: 'requests', title: 'Requests sent', unit: 'request' },
  { key: 'sessions', title: 'Agreed sessions', unit: 'session' },
];

/** "Week of 1 Dec", or "This week so far" for the last one. */
function weekLabel(weeks: ActivityWeek[], i: number): string {
  return i === weeks.length - 1 ? 'This week so far' : `Week of ${formatDay(weeks[i]!.week_start)}`;
}

/** The charts' numbers as tables: the table view, for anyone who can't or doesn't want to read the charts. */
function ActivityTables({ data }: { data: ActivityInsight }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="overflow-hidden rounded-2xl shadow-neu-inset-sm">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Week of</TableHead>
              {WEEKLY.map((s) => (
                <TableHead key={s.key} scope="col" className="text-right">
                  {s.title}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.weeks.map((w, i) => (
              <TableRow key={w.week_start}>
                <TableCell className="whitespace-nowrap">
                  {formatDay(w.week_start)}
                  {i === data.weeks.length - 1 && <span className="text-muted-foreground"> (so far)</span>}
                </TableCell>
                {WEEKLY.map((s) => (
                  <TableCell key={s.key} className="text-right tabular-nums">
                    {w[s.key]}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="overflow-hidden rounded-2xl shadow-neu-inset-sm">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead scope="col">Day</TableHead>
              <TableHead scope="col" className="text-right">
                Students signing in
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.student_sign_ins.map((d) => (
              <TableRow key={d.date}>
                <TableCell className="whitespace-nowrap">{dayLabel(d.date)}</TableCell>
                <TableCell className="text-right tabular-nums">{d.count}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** How many students sign in, day by day, and how much happens each week (D-16). */
export function ActivityCard({ query }: { query: UseQueryResult<ActivityInsight> }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Activity</CardTitle>
        <CardDescription>{DESCRIPTION}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <QueryView query={query} loading={<LoadingBlock rows={2} />}>
          {(data) => {
            const days = data.student_sign_ins;
            return (
              <>
                <p className="text-[15px]">
                  <strong>{data.students_signed_in}</strong> of {data.students_total} students signed in during the last 30 days
                  {data.students_total > 0 && ` (${Math.round((data.students_signed_in / data.students_total) * 100)}%)`}.
                </p>
                <ColumnChart
                  title="Students signing in each day"
                  unit="student"
                  height={140}
                  data={days.map((d) => ({ label: dayLabel(d.date), value: d.count }))}
                  xLabels={[days[0], days.at(-1)].flatMap((d) => (d ? [formatDay(d.date)] : []))}
                />
                <div className="grid gap-4 sm:grid-cols-2">
                  {WEEKLY.map((s) => (
                    <div key={s.key} className="rounded-2xl px-4 py-3 shadow-neu-inset-sm">
                      <LineSparkline
                        title={s.title}
                        unit={s.unit}
                        height={44}
                        data={data.weeks.map((w, i) => ({ label: weekLabel(data.weeks, i), value: w[s.key] }))}
                        summary={
                          <p className="text-2xl font-semibold">
                            {data.weeks.reduce((sum, w) => sum + w[s.key], 0)}
                            <span className="ml-1.5 text-sm font-normal text-muted-foreground">in 12 weeks</span>
                          </p>
                        }
                      />
                    </div>
                  ))}
                </div>
                <Dialog>
                  <DialogTrigger asChild>
                    <Button variant="link" size="sm" className="w-fit">
                      Show the numbers as tables
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-2xl">
                    <DialogHeader>
                      <DialogTitle>Activity</DialogTitle>
                      <DialogDescription>{DESCRIPTION}</DialogDescription>
                    </DialogHeader>
                    <ActivityTables data={data} />
                  </DialogContent>
                </Dialog>
              </>
            );
          }}
        </QueryView>
      </CardContent>
    </Card>
  );
}
