import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, HeartHandshake, Inbox, Star, Users } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { MentorshipRow } from '@/components/MentorshipRow';
import { PageHeader, SectionHeader } from '@/components/PageHeader';
import { PersonAvatar } from '@/components/PersonAvatar';
import { LoadingBlock, QueryView } from '@/components/QueryState';
import { SessionCalendar } from '@/components/SessionCalendar';
import { SessionSummary } from '@/components/SessionSummary';
import { StatCard } from '@/components/StatCard';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { useMentorshipSessions, useUpcomingSessions } from '@/hooks/useUpcomingSessions';
import { daysUntil, greeting } from '@/utils/format';
import { HEALTH, higherIsBetter } from '@/utils/health';
import { MODE_SHORT } from '@/constants/labels';
import { useTitle } from '@/hooks/useTitle';

export function MentorDashboard() {
  useTitle('Dashboard');
  const me = useMe();
  const profile = useQuery({ queryKey: ['mentor-profile'], queryFn: () => api.getMentorProfile() });
  const requests = useQuery({ queryKey: ['requests', {}], queryFn: () => api.listRequests() });
  const rating = useQuery({ queryKey: ['feedback-summary'], queryFn: () => api.getFeedbackSummary() });
  const mentorships = useQuery({ queryKey: ['mentorships', {}], queryFn: () => api.listMentorships() });
  const upcoming = useUpcomingSessions(mentorships.data);
  const allSessions = useMentorshipSessions(mentorships.data);

  const pending = (requests.data ?? []).filter((r) => r.status === 'PENDING').sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  const open = mentorships.data?.filter((m) => m.status === 'ACTIVE' || m.status === 'PAUSED') ?? [];
  const toConfirm = upcoming.items.filter(({ session }) => session.status === 'PROPOSED' && session.proposed_by.id !== me.id).length;
  const p = profile.data;
  const needsTags = p && p.pathways.length === 0;
  const nextExpiry = pending[0] ? Math.max(1, daysUntil(pending[0].expires_at)) : null;
  const avg = rating.data?.average ?? null;
  const ratingTone = avg !== null ? higherIsBetter(avg, HEALTH.rating) : undefined;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${me.name.split(' ')[0]}`}
        description={p ? `${p.current_role}, ${p.organisation}` : undefined}
        actions={
          <Button asChild size="lg">
            <Link to="/mentor/requests">
              <Inbox /> Review requests{pending.length ? ` (${pending.length})` : ''}
            </Link>
          </Button>
        }
      />
      {needsTags && (
        <Alert>
          <Users aria-hidden="true" />
          <span>
            Add your pathways and expertise so students can find you.{' '}
            <Link to="/mentor/profile" className="font-semibold underline underline-offset-4">
              Update your profile
            </Link>
          </span>
        </Alert>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Places used"
          icon={Users}
          value={p ? p.places_used : '–'}
          suffix={p ? `of ${p.capacity}` : undefined}
          {...(p && p.accepting_requests
            ? p.places_used >= p.capacity
              ? { tone: 'warning' as const, toneLabel: 'Full' }
              : { tone: 'success' as const, toneLabel: 'Room for more' }
            : {})}
          footer={
            p && (
              <div className="flex flex-col gap-2 pt-1">
                <Progress value={p.places_used} max={p.capacity} aria-label="Places used" />
                {!p.accepting_requests && <Badge variant="neutral" className="w-fit">Not accepting</Badge>}
              </div>
            )
          }
        />
        <StatCard
          label="Waiting for your reply"
          icon={Inbox}
          value={requests.data ? pending.length : '–'}
          suffix={nextExpiry !== null ? `next expires in ${nextExpiry}d` : undefined}
          {...(!requests.data
            ? {}
            : nextExpiry === null
              ? { tone: 'success' as const, toneLabel: 'All caught up' }
              : nextExpiry <= 2
                ? { tone: 'warning' as const, toneLabel: 'Expiring' }
                : { tone: 'default' as const, toneLabel: 'Waiting' })}
        />
        <StatCard
          label="Sessions to confirm"
          icon={CalendarClock}
          value={upcoming.isPending ? '–' : toConfirm}
          {...(toConfirm ? { tone: 'warning' as const, toneLabel: 'Needs you' } : {})}
        />
        <StatCard
          label="Average rating"
          icon={Star}
          tone={ratingTone}
          toneLabel={ratingTone && { success: 'Top rated', warning: 'Good', destructive: `Below ${HEALTH.rating.low}`, default: '', neutral: '' }[ratingTone]}
          value={rating.data?.average != null ? rating.data.average.toFixed(1) : '–'}
          suffix={
            rating.data
              ? rating.data.average != null
                ? `from ${rating.data.count}`
                : `shown after ${rating.data.min_count} ratings (${rating.data.count} so far)`
              : undefined
          }
        />
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <section className="flex min-w-0 flex-[999_1_520px] flex-col gap-4">
          <SectionHeader
            title="Requests waiting"
            action={
              <Link to="/mentor/requests" className="text-[15px] font-semibold text-primary hover:text-primary-hover">
                Open inbox
              </Link>
            }
          />
          <QueryView query={requests} loading={<LoadingBlock rows={2} />}>
            {() =>
              pending.length ? (
                <Card>
                  <ul>
                    {pending.slice(0, 4).map((r) => (
                      <li key={r.id} className="flex flex-wrap items-center gap-3 border-b px-5 py-4 last:border-0">
                        <PersonAvatar name={r.student.name} />
                        <div className="flex min-w-0 flex-1 flex-col">
                          <span className="font-semibold">{r.student.name}</span>
                          <span className="truncate text-sm text-muted-foreground">
                            {r.decision.name} · {MODE_SHORT[r.mode]} · “{r.question}”
                          </span>
                        </div>
                        <Badge variant={daysUntil(r.expires_at) <= 2 ? 'warning' : 'default'}>{Math.max(1, daysUntil(r.expires_at))}d left</Badge>
                      </li>
                    ))}
                  </ul>
                </Card>
              ) : (
                <EmptyState icon={Inbox} title="You're all caught up" description="New requests show up here and in your inbox." />
              )
            }
          </QueryView>

          <SectionHeader title="Mentorships" className="mt-2" />
          <QueryView query={mentorships} loading={<LoadingBlock rows={1} />}>
            {() =>
              open.length ? (
                <div className="flex flex-col gap-3">
                  {open.map((m) => (
                    <MentorshipRow key={m.id} mentorship={m} viewerId={me.id} />
                  ))}
                </div>
              ) : (
                <EmptyState icon={HeartHandshake} title="No active mentorships" description="When you accept a request, the mentorship starts here." />
              )
            }
          </QueryView>
        </section>

        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4">
          <SessionCalendar items={allSessions.items} viewerId={me.id} isPending={allSessions.isPending} />
          <h2 className="mt-2 text-xl font-bold">Upcoming sessions</h2>
          {upcoming.isPending || mentorships.isPending ? (
            <LoadingBlock rows={1} />
          ) : upcoming.items.length ? (
            upcoming.items.slice(0, 4).map(({ session, mentorship }) => (
              <SessionSummary key={session.id} session={session} mentorship={mentorship} viewerId={me.id} />
            ))
          ) : (
            <EmptyState icon={CalendarClock} title="Nothing booked" description="Sessions count once both of you confirm a time." />
          )}
        </aside>
      </div>
    </>
  );
}
