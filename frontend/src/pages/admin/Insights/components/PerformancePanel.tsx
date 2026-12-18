import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowRight, ArrowUpRight, CircleDashed, Minus, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { api } from '@/api';
import { LoadingBlock, QueryView } from '@/components/QueryState';
import { ToneDot } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { HEALTH, higherIsBetter, percent } from '@/utils/health';
import { RULES } from '@/constants/rules';
import { PROGRESS_FLAG_LABEL, TREND_LABEL } from '@/constants/labels';
import { BAND_LABEL, BAND_TONE, TONE } from '@/constants/tone';
import { cn } from '@/utils/cn';
import {
  PERFORMANCE_BANDS,
  type InsightsPeriod,
  type MentorPerformanceRow,
  type PerformanceBand,
  type RatingSummary,
  type StudentPerformanceRow,
  type Trend,
} from '@/types';

const VISIBLE_ROWS = 8;
/** Highlighted bands first, then the rest. Matches the order the API returns. */
const FILTER_ORDER: PerformanceBand[] = ['HIGH', 'LOW', 'STEADY', 'NEW'];
const BAND_ICON: Record<PerformanceBand, LucideIcon> = { HIGH: TrendingUp, LOW: TrendingDown, STEADY: Minus, NEW: CircleDashed };
const ROW_TINT: Partial<Record<PerformanceBand, string>> = {
  HIGH: 'bg-success-soft/50 hover:bg-success-soft',
  LOW: 'bg-destructive-soft/60 hover:bg-destructive-soft',
};

export function BandBadge({ band }: { band: PerformanceBand }) {
  const Icon = BAND_ICON[band];
  return (
    <Badge variant={BAND_TONE[band]}>
      <Icon aria-hidden="true" />
      {BAND_LABEL[band]}
    </Badge>
  );
}

const TREND_ICON: Record<Trend, LucideIcon> = { UP: ArrowUpRight, FLAT: ArrowRight, DOWN: ArrowDownRight };
const TREND_TONE: Record<Trend, string> = { UP: TONE.success.text, FLAT: 'text-muted-foreground', DOWN: TONE.destructive.text };

/** A student's band from the Progress Index, the index itself, the trend and any needs-help flags. */
function ProgressCell({ row }: { row: StudentPerformanceRow }) {
  const { index, trend, flags } = row.progress;
  const Arrow = trend ? TREND_ICON[trend] : null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <BandBadge band={row.band} />
        {index !== null && (
          <span className="font-semibold tabular-nums" title="Progress Index, out of 100">
            {index}
          </span>
        )}
        {Arrow && trend && <Arrow role="img" aria-label={TREND_LABEL[trend]} className={cn('size-4', TREND_TONE[trend])} />}
      </div>
      {flags.length > 0 && (
        <ul aria-label="Needs help" className="flex flex-col gap-0.5 text-xs font-medium text-destructive-text">
          {flags.map((flag) => (
            <li key={flag}>{PROGRESS_FLAG_LABEL[flag]}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RatingCell({ rating }: { rating: RatingSummary }) {
  if (rating.average === null) {
    return <span className="text-sm text-muted-foreground">{rating.count ? `${rating.count} of ${rating.min_count} needed` : 'None yet'}</span>;
  }
  return (
    <span className="tabular-nums">
      <span className={cn('font-semibold', TONE[higherIsBetter(rating.average, HEALTH.rating)].text)}>{rating.average.toFixed(1)}</span>
      <span className="text-sm text-muted-foreground"> · {rating.count}</span>
    </span>
  );
}

/** A share with its counts, coloured only once there's enough evidence to judge. */
function ShareCell({ share, part, whole, band }: { share: number | null; part: number; whole: number; band: { good: number; low: number } }) {
  if (share === null) return <span className="text-sm text-muted-foreground">None yet</span>;
  const judged = whole >= HEALTH.minEvidence;
  return (
    <span className="tabular-nums">
      <span className={cn('font-semibold', judged && TONE[higherIsBetter(share, band)].text)}>{percent(share)}</span>
      <span className="text-sm text-muted-foreground">
        {' '}
        · {part} of {whole}
      </span>
    </span>
  );
}

function NameCell({ name, reasons }: { name: string; reasons: string[] }) {
  return (
    <TableCell className="min-w-[220px]">
      <span className="block font-medium">{name}</span>
      <span className="block text-sm text-muted-foreground">{reasons.join(' · ')}</span>
    </TableCell>
  );
}

function BandFilter({
  rows,
  value,
  onChange,
  label,
}: {
  rows: { band: PerformanceBand }[];
  value: PerformanceBand | 'ALL';
  onChange: (band: PerformanceBand | 'ALL') => void;
  label: string;
}) {
  const options: (PerformanceBand | 'ALL')[] = ['ALL', ...FILTER_ORDER];
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((band) => {
        const n = band === 'ALL' ? rows.length : rows.filter((r) => r.band === band).length;
        const active = value === band;
        const tone = band === 'ALL' ? null : BAND_TONE[band];
        return (
          <button
            key={band}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(band)}
            className={cn(
              'inline-flex h-9 items-center gap-2 rounded-full bg-background px-3.5 text-sm font-medium transition-[color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              active ? cn('font-semibold shadow-neu-inset-xs', tone ? TONE[tone].text : 'text-primary') : 'shadow-neu-xs hover:text-primary',
            )}
          >
            {tone && <ToneDot tone={tone} />}
            {band === 'ALL' ? 'All' : BAND_LABEL[band]}
            <span className="tabular-nums">{n}</span>
          </button>
        );
      })}
    </div>
  );
}

function Section<T extends { band: PerformanceBand }>({
  rows,
  noun,
  head,
  row,
  legend,
  footer,
}: {
  rows: T[];
  noun: string;
  head: ReactNode;
  row: (r: T) => ReactNode;
  legend: string;
  footer?: ReactNode;
}) {
  const [band, setBand] = useState<PerformanceBand | 'ALL'>('ALL');
  const [showAll, setShowAll] = useState(false);
  const filtered = band === 'ALL' ? rows : rows.filter((r) => r.band === band);
  const visible = showAll ? filtered : filtered.slice(0, VISIBLE_ROWS);
  return (
    <div className="flex flex-col gap-4">
      <BandFilter
        rows={rows}
        value={band}
        onChange={(b) => {
          setBand(b);
          setShowAll(false);
        }}
        label={`Filter ${noun} by band`}
      />
      {filtered.length ? (
        <div className="overflow-x-auto rounded-2xl shadow-neu-inset-sm">
          <Table>
            <TableHeader>{head}</TableHeader>
            <TableBody>{visible.map(row)}</TableBody>
          </Table>
        </div>
      ) : (
        <p className="rounded-2xl px-4 py-3 shadow-neu-inset-sm text-[15px] text-muted-foreground">No {noun} in this band for the period.</p>
      )}
      {filtered.length > VISIBLE_ROWS && (
        <Button variant="link" size="sm" className="w-fit" onClick={() => setShowAll((v) => !v)}>
          {showAll ? 'Show fewer' : `Show all ${filtered.length} ${noun}`}
        </Button>
      )}
      <p className="text-sm text-muted-foreground">{legend}</p>
      {footer}
    </div>
  );
}

const MENTOR_LEGEND =
  `High: average rating ${HEALTH.rating.good}+ and at least ${percent(HEALTH.replyRate.good)} of requests answered before they expire. ` +
  `Needs support: rating under ${HEALTH.rating.low}, or under ${percent(HEALTH.replyRate.low)} answered. ` +
  `Not enough data: fewer than ${RULES.ratingMinCount} ratings and fewer than ${HEALTH.minEvidence} requests answered or expired.`;

const STUDENT_LEGEND =
  "Progress Index, out of 100, from all of a student's history whatever the period: attendance 36%, mentor rating 27%, activity against their usual 27% and sessions they proposed 10%. " +
  'Few sessions count for less, so 2 of 2 scores below 18 of 20. Only sessions the mentor says the student missed count against them. ' +
  `High: ${HEALTH.progress.high}+. Steady: ${HEALTH.progress.steady} to ${HEALTH.progress.high - 1}. ` +
  `Needs support: under ${HEALTH.progress.steady}, or any flag (an overdue session, activity dropping for weeks, low attendance or a low mentor rating). ` +
  `Not enough data: fewer than ${HEALTH.progress.minDue} sessions due, ${RULES.ratingMinCount} mentor ratings or ${HEALTH.progress.minWeeks} weeks of activity. ` +
  'Messages are counted, never read.';

function MentorRow(r: MentorPerformanceRow) {
  const resolved = r.requests_answered + r.requests_expired;
  return (
    <TableRow key={r.mentor.id} className={ROW_TINT[r.band]}>
      <NameCell name={r.mentor.name} reasons={r.reasons} />
      <TableCell>
        <BandBadge band={r.band} />
      </TableCell>
      <TableCell>
        <RatingCell rating={r.rating} />
      </TableCell>
      <TableCell>
        <ShareCell share={r.reply_rate} part={r.requests_answered} whole={resolved} band={HEALTH.replyRate} />
        {r.median_reply_days !== null && <span className="block text-xs text-muted-foreground">median {r.median_reply_days.toFixed(1)} days</span>}
      </TableCell>
      <TableCell className="tabular-nums">
        {r.sessions_completed} held
        {r.sessions_missed > 0 && <span className="block text-sm font-medium text-destructive-text">{r.sessions_missed} missed</span>}
      </TableCell>
    </TableRow>
  );
}

function StudentRow(r: StudentPerformanceRow) {
  const held = r.sessions_completed + r.sessions_missed;
  return (
    <TableRow key={r.student.id} className={ROW_TINT[r.band]}>
      <NameCell name={r.student.name} reasons={r.reasons} />
      <TableCell>
        <ProgressCell row={r} />
      </TableCell>
      <TableCell>
        <ShareCell share={r.attendance} part={r.sessions_completed} whole={held} band={HEALTH.attendance} />
      </TableCell>
      <TableCell>
        <RatingCell rating={r.rating} />
      </TableCell>
      <TableCell className="tabular-nums">
        {r.sessions_completed ? `${r.feedback_given} of ${r.sessions_completed}` : <span className="text-sm text-muted-foreground">–</span>}
      </TableCell>
    </TableRow>
  );
}

/** Admin insight: which mentors and students are doing well and which need support, colour-coded by band. */
export function PerformancePanel({ period }: { period: InsightsPeriod }) {
  const query = useQuery({ queryKey: ['insights', 'performance', period], queryFn: () => api.getPerformance({ period }) });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Who's doing well, and who needs support</CardTitle>
        <CardDescription>
          Mentors are banded on ratings and replies in the selected period, students by their Progress Index. Counts and ratings only: no messages,
          notes or feedback comments (D-12).
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-5">
        <QueryView query={query} loading={<LoadingBlock rows={2} />}>
          {(data) => (
            <Tabs defaultValue="students">
              <TabsList aria-label="Who to show">
                {(['students', 'mentors'] as const).map((tab) => {
                  const rows: { band: PerformanceBand }[] = data[tab];
                  return (
                    <TabsTrigger key={tab} value={tab}>
                      {tab === 'mentors' ? 'Mentors' : 'Students'}
                      <span className="ml-1 flex items-center gap-1 text-xs">
                        {PERFORMANCE_BANDS.filter((b) => b === 'HIGH' || b === 'LOW').map((b) => {
                          const n = rows.filter((r) => r.band === b).length;
                          return n ? (
                            <span key={b} className="flex items-center gap-1" aria-label={`${n} ${BAND_LABEL[b].toLowerCase()}`}>
                              <ToneDot tone={BAND_TONE[b]} />
                              <span aria-hidden="true">{n}</span>
                            </span>
                          ) : null;
                        })}
                      </span>
                    </TabsTrigger>
                  );
                })}
              </TabsList>
              <TabsContent value="students">
                <Section
                  rows={data.students}
                  noun="students"
                  legend={STUDENT_LEGEND}
                  head={
                    <TableRow>
                      <TableHead scope="col">Student</TableHead>
                      <TableHead scope="col">Progress</TableHead>
                      <TableHead scope="col">Attendance</TableHead>
                      <TableHead scope="col">Mentor rating</TableHead>
                      <TableHead scope="col">Feedback given</TableHead>
                    </TableRow>
                  }
                  row={StudentRow}
                  footer={
                    data.students_without_mentorship > 0 && (
                      <p className="text-sm text-muted-foreground">
                        {data.students_without_mentorship} verified student{data.students_without_mentorship === 1 ? '' : 's'} without a mentorship yet
                        {data.students_without_mentorship === 1 ? " isn't" : " aren't"} listed.
                      </p>
                    )
                  }
                />
              </TabsContent>
              <TabsContent value="mentors">
                <Section
                  rows={data.mentors}
                  noun="mentors"
                  legend={MENTOR_LEGEND}
                  head={
                    <TableRow>
                      <TableHead scope="col">Mentor</TableHead>
                      <TableHead scope="col">Band</TableHead>
                      <TableHead scope="col">Rating</TableHead>
                      <TableHead scope="col">Answered in time</TableHead>
                      <TableHead scope="col">Sessions</TableHead>
                    </TableRow>
                  }
                  row={MentorRow}
                />
              </TabsContent>
            </Tabs>
          )}
        </QueryView>
      </CardContent>
    </Card>
  );
}
