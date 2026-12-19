import { useState, type ReactNode } from 'react';
import type { ColDef, ICellRendererParams } from 'ag-grid-community';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/api';
import { LoadingBlock, QueryView } from '@/components/QueryState';
import { ToneDot } from '@/components/StatusBadge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataGrid } from '@/components/DataGrid';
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
} from '@/types';
import { BandBadge } from './BandBadge';
import { ProgressCell, ProgressGuide } from './ProgressScore';
import { RecentActivityCell } from './RecentActivity';

const VISIBLE_ROWS = 8;
/** Highlighted bands first, then the rest. Matches the order the API returns. */
const FILTER_ORDER: PerformanceBand[] = ['HIGH', 'LOW', 'STEADY', 'NEW'];
const ROW_TINT: Partial<Record<PerformanceBand, string>> = {
  HIGH: 'bg-success-soft/50 hover:bg-success-soft',
  LOW: 'bg-destructive-soft/60 hover:bg-destructive-soft',
};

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

/** The band chips pick the rows; the grid sorts, searches, filters and manages the columns of what's left. */
function Section<T extends { band: PerformanceBand }>({
  rows,
  noun,
  columns,
  getRowId,
  storageKey,
  guide,
  footer,
}: {
  rows: T[];
  noun: string;
  columns: ColDef<T>[];
  getRowId: (row: T) => string;
  storageKey: string;
  /** What the bands and numbers mean, above the table. */
  guide: ReactNode;
  footer?: ReactNode;
}) {
  const [band, setBand] = useState<PerformanceBand | 'ALL'>('ALL');
  const filtered = band === 'ALL' ? rows : rows.filter((r) => r.band === band);
  return (
    <div className="flex flex-col gap-4">
      {guide}
      <BandFilter rows={rows} value={band} onChange={setBand} label={`Filter ${noun} by band`} />
      {filtered.length ? (
        <DataGrid
          rows={filtered}
          columns={columns}
          label={noun === 'students' ? 'Students by progress' : 'Mentors by band'}
          noun={noun}
          getRowId={getRowId}
          rowClass={(r) => ROW_TINT[r.band]}
          storageKey={storageKey}
          pageSize={VISIBLE_ROWS}
        />
      ) : (
        <p className="rounded-2xl px-4 py-3 shadow-neu-inset-sm text-[15px] text-muted-foreground">No {noun} in this band for the period.</p>
      )}
      {footer}
    </div>
  );
}

const MENTOR_GUIDE = (
  <p className="max-w-prose text-sm text-muted-foreground">
    High is an average rating of {HEALTH.rating.good} or more, with at least {percent(HEALTH.replyRate.good)} of requests answered before they expire.
    Needs support is a rating under {HEALTH.rating.low}, or under {percent(HEALTH.replyRate.low)} answered. Not enough data is fewer than{' '}
    {RULES.ratingMinCount} ratings and fewer than {HEALTH.minEvidence} requests answered or expired.
  </p>
);

type Cell<T> = ICellRendererParams<T>;
const NONE = <span className="text-sm text-muted-foreground">–</span>;
const bandOrder = (a: PerformanceBand | undefined, b: PerformanceBand | undefined) => FILTER_ORDER.indexOf(a!) - FILTER_ORDER.indexOf(b!);
/** Numbers filter and sort as numbers; a missing one sorts first going up and last going down. */
const NUMBER = { filter: 'agNumberColumnFilter', cellClass: 'tabular-nums' } as const;
const NAME = { lockVisible: true, minWidth: 160, flex: 1.3, filter: 'agTextColumnFilter', cellClass: 'font-medium' } as const;

const MentorBand = ({ data }: Cell<MentorPerformanceRow>) => (data ? <BandBadge band={data.band} /> : null);
const MentorRating = ({ data }: Cell<MentorPerformanceRow>) => (data ? <RatingCell rating={data.rating} /> : null);
// The grid's own line height is for one-line cells, so a cell with two lines sets its own.
const MentorReplies = ({ data: r }: Cell<MentorPerformanceRow>) =>
  r ? (
    <div className="py-3 leading-normal">
      <ShareCell share={r.reply_rate} part={r.requests_answered} whole={r.requests_answered + r.requests_expired} band={HEALTH.replyRate} />
      {r.median_reply_days !== null && <span className="block text-xs text-muted-foreground">median {r.median_reply_days.toFixed(1)} days</span>}
    </div>
  ) : null;
const MentorSessions = ({ data: r }: Cell<MentorPerformanceRow>) =>
  r ? (
    <div className="py-3 leading-normal">
      {r.sessions_completed} held
      {r.sessions_missed > 0 && <span className="block text-sm font-medium text-destructive-text">{r.sessions_missed} missed</span>}
    </div>
  ) : null;

const MENTOR_COLUMNS: ColDef<MentorPerformanceRow>[] = [
  { colId: 'name', headerName: 'Mentor', valueGetter: ({ data }) => data?.mentor.name, ...NAME },
  {
    colId: 'band',
    headerName: 'Band',
    valueGetter: ({ data }) => data && BAND_LABEL[data.band],
    comparator: (_a, _b, x, y) => bandOrder(x.data?.band, y.data?.band),
    cellRenderer: MentorBand,
    filter: 'agTextColumnFilter',
  },
  { colId: 'rating', headerName: 'Rating', valueGetter: ({ data }) => data?.rating.average, cellRenderer: MentorRating, ...NUMBER },
  {
    colId: 'reply_rate',
    headerName: 'Answered in time',
    valueGetter: ({ data }) => data?.reply_rate,
    cellRenderer: MentorReplies,
    ...NUMBER,
    filter: false,
  },
  {
    colId: 'median_reply_days',
    headerName: 'Median reply (days)',
    valueGetter: ({ data }) => data?.median_reply_days,
    valueFormatter: ({ value }) => (value === null || value === undefined ? '–' : (value as number).toFixed(1)),
    hide: true,
    ...NUMBER,
  },
  { colId: 'requests_received', headerName: 'Requests', field: 'requests_received', hide: true, ...NUMBER },
  { colId: 'sessions', headerName: 'Sessions', valueGetter: ({ data }) => data?.sessions_completed, cellRenderer: MentorSessions, ...NUMBER },
];

const StudentProgressCell = ({ data }: Cell<StudentPerformanceRow>) => (data ? <ProgressCell row={data} /> : null);
const StudentFlags = ({ data }: Cell<StudentPerformanceRow>) =>
  data?.progress.flags.length ? (
    <ul aria-label="Needs help with" className="flex flex-col gap-0.5 py-3 text-sm font-medium leading-normal text-destructive-text">
      {data.progress.flags.map((flag) => (
        <li key={flag}>{PROGRESS_FLAG_LABEL[flag]}</li>
      ))}
    </ul>
  ) : (
    NONE
  );
const StudentAttendance = ({ data: r }: Cell<StudentPerformanceRow>) =>
  r ? <ShareCell share={r.attendance} part={r.sessions_completed} whole={r.sessions_completed + r.sessions_missed} band={HEALTH.attendance} /> : null;
const StudentRating = ({ data }: Cell<StudentPerformanceRow>) => (data ? <RatingCell rating={data.rating} /> : null);
const StudentFeedback = ({ data: r }: Cell<StudentPerformanceRow>) =>
  r?.sessions_completed ? <>{`${r.feedback_given} of ${r.sessions_completed}`}</> : NONE;
const StudentActivity = ({ data }: Cell<StudentPerformanceRow>) => (data ? <RecentActivityCell days={data.recent_activity} /> : null);
const asPercent = ({ value }: { value: unknown }) => (value === null || value === undefined ? '–' : percent(value as number));

const STUDENT_COLUMNS: ColDef<StudentPerformanceRow>[] = [
  { colId: 'name', headerName: 'Student', valueGetter: ({ data }) => data?.student.name, ...NAME },
  {
    colId: 'progress',
    headerName: 'Progress',
    valueGetter: ({ data }) => data?.progress.index,
    cellRenderer: StudentProgressCell,
    minWidth: 160,
    ...NUMBER,
  },
  {
    colId: 'flags',
    headerName: 'Needs help with',
    valueGetter: ({ data }) => data?.progress.flags.map((flag) => PROGRESS_FLAG_LABEL[flag]).join(', ') ?? '',
    cellRenderer: StudentFlags,
    minWidth: 165,
    sortable: false,
    filter: 'agTextColumnFilter',
  },
  {
    colId: 'recent_activity',
    headerName: 'Activity, last 30 days',
    valueGetter: ({ data }) => data?.recent_activity.reduce((sum, day) => sum + day.count, 0),
    cellRenderer: StudentActivity,
    minWidth: 200,
    ...NUMBER,
  },
  {
    colId: 'trend',
    headerName: 'Trend',
    valueGetter: ({ data }) => (data?.progress.trend ? TREND_LABEL[data.progress.trend] : ''),
    sortable: false,
    filter: 'agTextColumnFilter',
    hide: true,
  },
  {
    colId: 'attendance',
    headerName: 'Attendance',
    valueGetter: ({ data }) => data?.attendance,
    cellRenderer: StudentAttendance,
    minWidth: 145,
    ...NUMBER,
  },
  { colId: 'rating', headerName: 'Mentor rating', valueGetter: ({ data }) => data?.rating.average, cellRenderer: StudentRating, ...NUMBER },
  {
    colId: 'feedback',
    headerName: 'Feedback given',
    valueGetter: ({ data }) => (data?.sessions_completed ? data.feedback_given / data.sessions_completed : null),
    cellRenderer: StudentFeedback,
    minWidth: 110,
    ...NUMBER,
    filter: false,
  },
  {
    colId: 'engagement',
    headerName: 'Engagement',
    valueGetter: ({ data }) => data?.progress.engagement,
    valueFormatter: asPercent,
    hide: true,
    ...NUMBER,
  },
  {
    colId: 'initiative',
    headerName: 'Initiative',
    valueGetter: ({ data }) => data?.progress.initiative,
    valueFormatter: asPercent,
    hide: true,
    ...NUMBER,
  },
];

/** Admin insight: which mentors and students are doing well and which need support, colour-coded by band. */
export function PerformancePanel({ period }: { period: InsightsPeriod }) {
  const query = useQuery({ queryKey: ['insights', 'performance', period], queryFn: () => api.getPerformance({ period }) });
  return (
    <Card>
      <CardHeader>
        <CardTitle>Who's doing well, and who needs support</CardTitle>
        <CardDescription>
          Students have a progress score, and mentors are judged on ratings and replies in the selected period. Counts and ratings only: no messages,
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
                  guide={<ProgressGuide />}
                  columns={STUDENT_COLUMNS}
                  getRowId={(r) => String(r.student.id)}
                  storageKey="insights-students"
                  footer={
                    data.students_without_mentorship > 0 && (
                      <p className="text-sm text-muted-foreground">
                        {data.students_without_mentorship} verified student{data.students_without_mentorship === 1 ? '' : 's'} without a mentorship
                        yet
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
                  guide={MENTOR_GUIDE}
                  columns={MENTOR_COLUMNS}
                  getRowId={(r) => String(r.mentor.id)}
                  storageKey="insights-mentors"
                />
              </TabsContent>
            </Tabs>
          )}
        </QueryView>
      </CardContent>
    </Card>
  );
}
