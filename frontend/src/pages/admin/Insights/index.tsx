import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Download, Percent, Send, Star, TriangleAlert, Users } from 'lucide-react';
import { toast } from 'sonner';
import { api, errorMessage, USE_MOCKS } from '@/api';
import { BarList } from '@/pages/admin/Insights/components/BarList';
import { PageHeader } from '@/components/PageHeader';
import { LoadingBlock, QueryView, Spinner } from '@/components/QueryState';
import { StatCard } from '@/components/StatCard';
import { StatusBadge } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { HEALTH, HEALTH_LABEL, higherIsBetter, lowerIsBetter } from '@/utils/health';
import { REQUEST_STATUS } from '@/constants/labels';
import type { Tone } from '@/constants/tone';
import { useTitle } from '@/hooks/useTitle';
import { REQUEST_STATUSES, type InsightsPeriod } from '@/types';
import { PerformancePanel } from '@/pages/admin/Insights/components/PerformancePanel';

const PERIODS: { value: InsightsPeriod; label: string }[] = [
  { value: '30d', label: 'Last 30 days' },
  { value: 'term', label: 'This term (120 days)' },
  { value: 'all', label: 'All time' },
];

const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);

/** StatCard props for a judged number: its colour-key tone and the word for it. */
const health = (tone: Tone | undefined) => (tone ? { tone, toneLabel: HEALTH_LABEL[tone] } : {});

export function AdminInsightsPage() {
  useTitle('Insights');
  const [period, setPeriod] = useState<InsightsPeriod>('all');
  const [exporting, setExporting] = useState(false);
  const [showAllLoad, setShowAllLoad] = useState(false);
  const funnel = useQuery({ queryKey: ['insights', 'funnel', period], queryFn: () => api.getFunnel({ period }) });
  const load = useQuery({ queryKey: ['insights', 'load'], queryFn: () => api.getMentorLoad() });
  const times = useQuery({ queryKey: ['insights', 'times', period], queryFn: () => api.getResponseTimes({ period }) });
  const demand = useQuery({ queryKey: ['insights', 'demand'], queryFn: () => api.getUnmetDemand() });
  const feedback = useQuery({ queryKey: ['insights', 'feedback', period], queryFn: () => api.getFeedbackInsights({ period }) });

  const exportCsv = async () => {
    setExporting(true);
    try {
      const csv = await api.exportInsightsCsv({ period });
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `mentor-connect-insights-${period}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('Insights exported as CSV');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  };

  const f = funnel.data;
  return (
    <>
      <PageHeader
        title={
          <span className="flex flex-wrap items-center gap-3">
            Insights {USE_MOCKS && <Badge variant="dashed">Mock data</Badge>}
          </span>
        }
        description="Counts and statuses only. Admins never see message or note content."
        actions={
          <>
            <div className="flex items-center gap-2">
              <Label htmlFor="period" className="font-normal text-muted-foreground">
                Period
              </Label>
              <Select value={period} onValueChange={(v) => setPeriod(v as InsightsPeriod)}>
                <SelectTrigger id="period" className="w-[200px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PERIODS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button variant="outline" onClick={exportCsv} disabled={exporting}>
              {exporting ? <Spinner /> : <Download />} Export CSV
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Requests sent" icon={Send} value={f ? f.requests : '–'} />
        <StatCard
          label="Accepted"
          icon={Percent}
          value={f ? `${pct(f.accepted, f.requests)}%` : '–'}
          suffix={f ? `${f.accepted} requests` : undefined}
          {...health(f && f.requests ? higherIsBetter(f.accepted / f.requests, HEALTH.acceptance) : undefined)}
        />
        <StatCard
          label="Median reply"
          icon={Clock}
          value={times.data?.median_days != null ? times.data.median_days.toFixed(1) : '–'}
          suffix={times.data?.median_days != null ? 'days' : undefined}
          {...health(times.data?.median_days != null ? lowerIsBetter(times.data.median_days, HEALTH.replyDays) : undefined)}
        />
        <StatCard
          label="Average rating"
          icon={Star}
          value={feedback.data?.average != null ? feedback.data.average.toFixed(1) : '–'}
          suffix={feedback.data ? `from ${feedback.data.count} ratings` : undefined}
          {...health(feedback.data?.average != null ? higherIsBetter(feedback.data.average, HEALTH.rating) : undefined)}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>From request to real help</CardTitle>
          <CardDescription>Each step as a share of requests sent. A session counts once both participants confirm it (D-13).</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <QueryView query={funnel} loading={<LoadingBlock rows={1} />}>
            {(data) => (
              <>
                <BarList
                  label="Request funnel"
                  max={data.requests}
                  data={[
                    { label: 'Requests sent', value: data.requests, display: String(data.requests) },
                    { label: 'Accepted', value: data.accepted, display: `${data.accepted} · ${pct(data.accepted, data.requests)}%` },
                    {
                      label: 'First agreed session',
                      value: data.first_session,
                      display: `${data.first_session} · ${pct(data.first_session, data.requests)}%`,
                    },
                    {
                      label: 'Continued after first',
                      value: data.continued,
                      display: `${data.continued} · ${pct(data.continued, data.requests)}%`,
                      detail: 'Two or more agreed sessions',
                    },
                  ]}
                />
                <p className="text-[15px] text-subtle">
                  Of the {data.requests} requests:{' '}
                  {REQUEST_STATUSES.map((s) => `${data.outcomes[s]} ${REQUEST_STATUS[s].label.toLowerCase()}`).join(', ')}.
                </p>
              </>
            )}
          </QueryView>
        </CardContent>
      </Card>

      <PerformancePanel period={period} />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Mentor load</CardTitle>
            <CardDescription>Active and paused mentorships against each mentor's capacity (R3).</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <QueryView query={load} loading={<LoadingBlock rows={1} />}>
              {(data) => (
                <>
                  <div className="overflow-hidden rounded-2xl shadow-neu-inset-sm">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead scope="col">Mentor</TableHead>
                          <TableHead scope="col">Places used</TableHead>
                          <TableHead scope="col">Status</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(showAllLoad ? data.rows : data.rows.slice(0, 6)).map((r) => (
                          <TableRow key={r.mentor.id}>
                            <TableCell className="font-medium">{r.mentor.name}</TableCell>
                            <TableCell className="tabular-nums">
                              {r.places_used} of {r.capacity}
                            </TableCell>
                            <TableCell>
                              <StatusBadge kind="availability" status={r.availability} />
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                  {data.rows.length > 6 && (
                    <Button variant="link" size="sm" className="w-fit" onClick={() => setShowAllLoad((v) => !v)}>
                      {showAllLoad ? 'Show fewer' : `Show all ${data.rows.length} mentors`}
                    </Button>
                  )}
                  <p className="text-sm text-muted-foreground">Full mentors stay searchable but are left out of suggestions.</p>
                </>
              )}
            </QueryView>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>How fast mentors reply</CardTitle>
            <CardDescription>Time from request to accept or decline. Requests expire after 7 days (D-02).</CardDescription>
          </CardHeader>
          <CardContent>
            <QueryView query={times} loading={<LoadingBlock rows={1} />}>
              {(data) => (
                <div className="flex flex-col gap-4">
                  <span className="text-[15px]">
                    Median reply: <strong>{data.median_days != null ? `${data.median_days.toFixed(1)} days` : 'no replies yet'}</strong>
                  </span>
                  <BarList
                    label="Reply times"
                    data={data.buckets.map((b) => ({ label: b.label, value: b.count, muted: b.label.startsWith('No reply') }))}
                  />
                </div>
              )}
            </QueryView>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Topics with no mentor available</CardTitle>
            <CardDescription>Students are interested in these, but no verified mentor covering them has a free place. Use it to decide which alumni to invite.</CardDescription>
          </CardHeader>
          <CardContent>
            <QueryView query={demand} loading={<LoadingBlock rows={1} />}>
              {(rows) =>
                rows.length ? (
                  <ul className="flex flex-col divide-y rounded-2xl shadow-neu-inset-sm">
                    {rows.map((r) => (
                      <li key={r.tag.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                        <span className="flex items-center gap-2 font-medium">
                          <Users className="size-4 text-muted-foreground" aria-hidden="true" />
                          {r.tag.name}
                          <Badge variant="tag">{r.tag.type === 'PATHWAY' ? 'Pathway' : 'Domain'}</Badge>
                        </span>
                        <span className="text-sm font-semibold">
                          {r.students} student{r.students === 1 ? '' : 's'} ·{' '}
                          {r.mentors_total === 0 ? 'no mentors' : `${r.mentors_total} mentor${r.mentors_total === 1 ? '' : 's'}, all full`}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-[15px] text-muted-foreground">Every topic students list has at least one mentor with room.</p>
                )
              }
            </QueryView>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Session feedback</CardTitle>
            <CardDescription>Ratings both sides give within 14 days of a completed session (D-07).</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <QueryView query={feedback} loading={<LoadingBlock rows={1} />}>
              {(data) => (
                <>
                  <span className="text-[15px]">
                    Average <strong>{data.average != null ? data.average.toFixed(1) : '–'}</strong> from {data.count} ratings
                  </span>
                  <BarList
                    label="Rating distribution"
                    data={data.distribution.map((d) => ({
                      label: d.rating === 5 ? '5 · very useful' : d.rating === 1 ? '1 · not useful' : String(d.rating),
                      value: d.count,
                      detail: `${pct(d.count, data.count)}% of ratings`,
                    }))}
                  />
                </>
              )}
            </QueryView>
            {load.data && load.data.stale_mentorships > 0 && (
              <p className="flex items-start gap-2 rounded-lg bg-warning-soft px-4 py-3 text-sm text-warning">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                {load.data.stale_mentorships} mentorship{load.data.stale_mentorships === 1 ? ' has' : 's have'} had no messages or sessions for 60
                days and {load.data.stale_mentorships === 1 ? 'is' : 'are'} flagged as stale (D-08).
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
