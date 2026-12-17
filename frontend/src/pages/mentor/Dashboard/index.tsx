import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Bell, CalendarCheck2, CalendarClock, HeartHandshake, Inbox, Star, Users } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import {
  ActivityList,
  ColourKey,
  MentorshipList,
  Panel,
  PanelEmpty,
  PanelLoading,
  Row,
  RowList,
  StatTile,
} from '@/components/Dashboard';
import { PersonAvatar } from '@/components/PersonAvatar';
import { ErrorState } from '@/components/QueryState';
import { SessionCalendar } from '@/components/SessionCalendar';
import { SessionList } from '@/components/SessionSummary';
import { Alert } from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { useMentorshipSessions, useUpcomingSessions } from '@/hooks/useUpcomingSessions';
import { daysUntil, greeting } from '@/utils/format';
import { HEALTH, higherIsBetter } from '@/utils/health';
import { MODE_SHORT } from '@/constants/labels';
import { TONE, deadlineTone, type Tone } from '@/constants/tone';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';

const RATING_NOTE: Record<Tone, string> = {
  success: 'Top rated',
  warning: 'Good',
  destructive: `Below ${HEALTH.rating.low}`,
  default: '',
  neutral: '',
};

export function MentorDashboard() {
  useTitle('Dashboard');
  const me = useMe();
  const profile = useQuery({ queryKey: ['mentor-profile'], queryFn: () => api.getMentorProfile() });
  const requests = useQuery({ queryKey: ['requests', {}], queryFn: () => api.listRequests() });
  const rating = useQuery({ queryKey: ['feedback-summary'], queryFn: () => api.getFeedbackSummary() });
  const mentorships = useQuery({ queryKey: ['mentorships', {}], queryFn: () => api.listMentorships() });
  const notifications = useQuery({ queryKey: ['notifications'], queryFn: () => api.listNotifications() });
  const upcoming = useUpcomingSessions(mentorships.data);
  const allSessions = useMentorshipSessions(mentorships.data);

  const pending = (requests.data ?? []).filter((r) => r.status === 'PENDING').sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  const open = mentorships.data?.filter((m) => m.status === 'ACTIVE' || m.status === 'PAUSED') ?? [];
  const finished = mentorships.data?.filter((m) => m.status === 'COMPLETED' || m.status === 'ENDED').length ?? 0;
  // Only proposals the mentor can act on: Confirm is disabled while a mentorship isn't ACTIVE (DESIGN.md, Session).
  const toConfirm = upcoming.items.filter(
    ({ session, mentorship }) => session.status === 'PROPOSED' && session.proposed_by.id !== me.id && mentorship.status === 'ACTIVE',
  ).length;
  const held = allSessions.items.filter(({ session }) => session.status === 'COMPLETED').length;
  const missed = allSessions.items.filter(({ session }) => session.status === 'MISSED').length;
  const p = profile.data;
  const needsTags = p && p.pathways.length === 0;
  const nextExpiry = pending[0] ? Math.max(1, daysUntil(pending[0].expires_at)) : null;
  const avg = rating.data?.average ?? null;
  const ratingTone = avg !== null ? higherIsBetter(avg, HEALTH.rating) : undefined;
  const unread = notifications.data?.filter((n) => !n.read_at).length ?? 0;

  return (
    <div className="-mt-2 flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-[26px] font-bold leading-tight sm:text-[28px]">{`${greeting()}, ${me.name.split(' ')[0]}`}</h1>
          {p && (
            <p className="text-[15px] text-muted-foreground">
              {p.current_role}, {p.organisation}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <ColourKey className="hidden rounded-full border border-button-edge/40 bg-card px-4 py-2 shadow-neu-xs sm:flex" />
          <Button asChild>
            <Link to="/mentor/requests">
              <Inbox /> Review requests{pending.length ? ` (${pending.length})` : ''}
            </Link>
          </Button>
        </div>
      </div>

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

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <StatTile
          label="Places used"
          icon={Users}
          to="/mentor/profile"
          value={p ? p.places_used : '–'}
          suffix={p ? `of ${p.capacity}` : undefined}
          {...(!p
            ? {}
            : !p.accepting_requests
              ? { tone: 'neutral' as const, note: 'Not accepting' }
              : p.places_used >= p.capacity
                ? { tone: 'warning' as const, note: 'Full' }
                : { tone: 'success' as const, note: 'Room for more' })}
          footer={p && <Progress value={p.places_used} max={p.capacity} aria-label="Places used" className="h-2" />}
        />
        <StatTile
          label="Waiting for your reply"
          icon={Inbox}
          to="/mentor/requests"
          value={requests.data ? pending.length : '–'}
          suffix={nextExpiry !== null ? `next in ${nextExpiry}d` : undefined}
          {...(!requests.data
            ? {}
            : nextExpiry === null
              ? { tone: 'success' as const, note: 'All caught up' }
              : nextExpiry <= 2
                ? { tone: 'warning' as const, note: 'Expiring soon' }
                : { tone: 'default' as const, note: 'Waiting' })}
        />
        <StatTile
          label="Sessions to confirm"
          icon={CalendarClock}
          value={upcoming.isPending ? '–' : toConfirm}
          {...(upcoming.isPending ? {} : toConfirm ? { tone: 'warning' as const, note: 'Needs you' } : { tone: 'success' as const, note: 'None waiting' })}
        />
        <StatTile
          label="Sessions held"
          icon={CalendarCheck2}
          value={allSessions.isPending ? '–' : held}
          suffix={finished ? `${finished} mentorship${finished === 1 ? '' : 's'} done` : undefined}
          {...(allSessions.isPending
            ? {}
            : missed
              ? { tone: 'destructive' as const, note: `${missed} missed` }
              : { tone: 'neutral' as const, note: held ? 'None missed' : 'None yet' })}
        />
        <StatTile
          label="Average rating"
          icon={Star}
          tone={ratingTone}
          note={ratingTone ? RATING_NOTE[ratingTone] : rating.data ? `After ${rating.data.min_count} ratings` : undefined}
          value={avg !== null ? avg.toFixed(1) : '–'}
          suffix={rating.data ? (avg !== null ? `from ${rating.data.count}` : `${rating.data.count} so far`) : undefined}
        />
      </div>

      <div
        className={cn(
          'grid gap-6',
          'lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr] lg:[grid-template-areas:"a_c"_"b_c"]',
          'xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_340px] xl:grid-rows-1 xl:[grid-template-areas:"a_b_c"]',
        )}
      >
        <div className="flex min-w-0 flex-col gap-7 lg:[grid-area:a]">
          <Panel
            title="Requests waiting"
            icon={Inbox}
            tone={nextExpiry !== null && nextExpiry <= 2 ? 'warning' : 'default'}
            count={requests.data ? pending.length : undefined}
            action={
              <Button asChild variant="outline-primary" size="sm">
                <Link to="/mentor/requests">Open inbox</Link>
              </Button>
            }
          >
            {requests.isPending ? (
              <PanelLoading />
            ) : requests.isError ? (
              <ErrorState error={requests.error} onRetry={() => requests.refetch()} />
            ) : pending.length ? (
              <RowList>
                {pending.slice(0, 4).map((r) => {
                  // Same rounding as the tile above, so "2d left" and "Expiring soon" always agree.
                  const left = Math.max(1, daysUntil(r.expires_at));
                  const tone: Tone = deadlineTone(left);
                  return (
                    <Row key={r.id} tone={tone} highlight={left <= 2} to="/mentor/requests" label={`Request from ${r.student.name}, ${left} days left`}>
                      <PersonAvatar name={r.student.name} size="sm" />
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex flex-wrap items-baseline gap-x-2">
                          <span className="font-semibold">{r.student.name}</span>
                          <span className="text-xs text-muted-foreground">
                            {r.decision.name} · {MODE_SHORT[r.mode]}
                          </span>
                        </span>
                        <span className="truncate text-sm text-subtle">“{r.question}”</span>
                        <span className={cn('text-xs font-semibold', TONE[tone].text)}>
                          {left} day{left === 1 ? '' : 's'} left to reply
                        </span>
                      </span>
                      <span className={cn(buttonVariants({ variant: left <= 2 ? 'default' : 'outline', size: 'sm' }), 'shrink-0')} aria-hidden="true">
                        Review
                      </span>
                    </Row>
                  );
                })}
              </RowList>
            ) : (
              <PanelEmpty icon={Inbox}>You're all caught up. New requests show up here and in your inbox.</PanelEmpty>
            )}
            {pending.length > 4 && (
              <Link to="/mentor/requests" className="w-fit text-sm font-semibold text-primary hover:text-primary-hover">
                {pending.length - 4} more in your inbox
              </Link>
            )}
          </Panel>

          <Panel title="Mentorships" icon={HeartHandshake} tone="success" count={mentorships.data ? open.length : undefined}>
            {mentorships.isPending ? (
              <PanelLoading />
            ) : mentorships.isError ? (
              <ErrorState error={mentorships.error} onRetry={() => mentorships.refetch()} />
            ) : open.length ? (
              <MentorshipList mentorships={open} viewerId={me.id} />
            ) : (
              <PanelEmpty icon={HeartHandshake}>When you accept a request, the mentorship starts here.</PanelEmpty>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-7 lg:[grid-area:b]">
          <Panel
            title="Upcoming sessions"
            icon={CalendarClock}
            tone={toConfirm ? 'warning' : 'success'}
            count={upcoming.isPending ? undefined : upcoming.items.length}
          >
            {upcoming.isPending ? (
              <PanelLoading />
            ) : upcoming.items.length ? (
              <SessionList items={upcoming.items.slice(0, 3)} viewerId={me.id} />
            ) : (
              <PanelEmpty icon={CalendarClock}>Nothing booked. Sessions count once both of you confirm a time.</PanelEmpty>
            )}
          </Panel>

          <Panel
            title="Recent activity"
            icon={Bell}
            tone={unread ? 'default' : 'neutral'}
            count={unread || undefined}
            action={
              <Button asChild variant="outline-primary" size="sm">
                <Link to="/notifications">All</Link>
              </Button>
            }
          >
            {notifications.isPending ? (
              <PanelLoading rows={3} />
            ) : notifications.data?.length ? (
              <ActivityList notifications={notifications.data.slice(0, 4)} />
            ) : (
              <PanelEmpty icon={Bell}>No notifications yet.</PanelEmpty>
            )}
          </Panel>
        </div>

        <div className="min-w-0 lg:sticky lg:top-28 lg:self-start lg:[grid-area:c]">
          <SessionCalendar items={allSessions.items} viewerId={me.id} isPending={allSessions.isPending} compact showLegend={false} />
        </div>
      </div>
    </div>
  );
}
