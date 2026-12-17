import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarCheck2, CalendarClock, HeartHandshake, Search, Send, Sparkles, Star, UserRoundSearch } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { ConfirmButton } from '@/components/ConfirmButton';
import {
  ColourKey,
  FeedbackList,
  MentorshipList,
  Panel,
  PanelEmpty,
  PanelLoading,
  Row,
  RowList,
  StatTile,
  SuggestionList,
  feedbackDue,
} from '@/components/Dashboard';
import { PersonAvatar } from '@/components/PersonAvatar';
import { ErrorState } from '@/components/QueryState';
import { SessionCalendar } from '@/components/SessionCalendar';
import { SessionList } from '@/components/SessionSummary';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { useMentorshipSessions, useUpcomingSessions } from '@/hooks/useUpcomingSessions';
import { daysUntil, greeting } from '@/utils/format';
import { MODE_SHORT } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { RULES } from '@/constants/rules';
import { TONE, deadlineTone } from '@/constants/tone';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';
import type { MentoringRequest } from '@/types';

function PendingRequestRow({ request }: { request: MentoringRequest }) {
  const withdraw = useAction(() => api.withdrawRequest(request.id), { success: `Request to ${request.mentor.name} withdrawn` });
  const first = request.mentor.name.split(' ')[0];
  const days = daysUntil(request.expires_at);
  const soon = days <= 2;
  const tone = deadlineTone(days);
  return (
    <Row tone={tone} highlight={soon}>
      <PersonAvatar name={request.mentor.name} size="sm" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-semibold">{request.mentor.name}</span>
          <span className="text-xs text-muted-foreground">
            {request.decision.name} · {MODE_SHORT[request.mode]}
          </span>
        </span>
        <span className="truncate text-sm text-subtle">“{request.question}”</span>
        <span className={cn('text-xs font-semibold', TONE[tone].text)}>
          Expires {days <= 1 ? 'within a day' : `in ${days} days`} if {first} doesn't reply
        </span>
      </span>
      <ConfirmButton
        variant="outline"
        size="sm"
        className="shrink-0"
        title={`Withdraw your request to ${first}?`}
        description="This frees one of your pending places. You can ask someone else straight away."
        confirmLabel="Withdraw request"
        destructive
        pending={withdraw.isPending}
        onConfirm={() => withdraw.mutate()}
      >
        Withdraw
      </ConfirmButton>
    </Row>
  );
}

export function StudentDashboard() {
  useTitle('Dashboard');
  const me = useMe();
  const requests = useQuery({ queryKey: ['requests', {}], queryFn: () => api.listRequests() });
  const mentorships = useQuery({ queryKey: ['mentorships', {}], queryFn: () => api.listMentorships() });
  const profile = useQuery({ queryKey: ['student-profile'], queryFn: () => api.getStudentProfile() });
  const suggestions = useQuery({ queryKey: ['suggestions'], queryFn: () => api.getMentorSuggestions() });
  const upcoming = useUpcomingSessions(mentorships.data);
  const allSessions = useMentorshipSessions(mentorships.data);

  const pending = (requests.data ?? []).filter((r) => r.status === 'PENDING').sort((a, b) => a.expires_at.localeCompare(b.expires_at));
  const open = mentorships.data?.filter((m) => m.status === 'ACTIVE' || m.status === 'PAUSED') ?? [];
  const ongoing = open.filter((m) => m.mode === 'ONGOING').length;

  // Every count on the sessions tile uses the same window: from now to 7 days ahead.
  const now = Date.now();
  const nextWeek = upcoming.items.filter(({ session }) => {
    const at = new Date(session.scheduled_at).getTime();
    return at > now && at - now < 7 * 86_400_000;
  });
  const weekAhead = nextWeek.filter(({ session }) => session.status === 'SCHEDULED').length;
  const waiting = nextWeek.filter(({ session }) => session.status === 'PROPOSED').length;
  // Only proposals the student can act on: Confirm is disabled while a mentorship isn't ACTIVE (DESIGN.md, Session).
  const needsMe = upcoming.items.filter(
    ({ session, mentorship }) => session.status === 'PROPOSED' && session.proposed_by.id !== me.id && mentorship.status === 'ACTIVE',
  ).length;
  const toRate = feedbackDue(allSessions.items);
  // As many suggestions as the student can still send requests (R1): none once every place is taken.
  const requestPlaces = Math.max(0, RULES.pendingLimit - pending.length);
  const held = allSessions.items.filter(({ session }) => session.status === 'COMPLETED').length;

  const looking = profile.data ? [...profile.data.pathways, ...profile.data.domains].map((t) => t.name).join(', ') : '';
  const needsProfile = profile.data && profile.data.pathways.length === 0;
  const sessionsLoading = upcoming.isPending;

  return (
    <div className="-mt-2 flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="text-[26px] font-bold leading-tight sm:text-[28px]">{`${greeting()}, ${me.name.split(' ')[0]}`}</h1>
          <p className="text-[15px] text-muted-foreground">
            {looking ? `Looking at: ${looking}` : 'Tell us what you are deciding to get mentor suggestions.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <ColourKey className="hidden rounded-full border border-button-edge/40 bg-card px-4 py-2 shadow-neu-xs sm:flex" />
          <Button asChild>
            <Link to="/mentors">
              <Search /> Find a mentor
            </Link>
          </Button>
        </div>
      </div>

      {needsProfile && (
        <Alert>
          <Sparkles aria-hidden="true" />
          <span>
            Add the decisions you're facing and your interests to get suggested mentors.{' '}
            <Link to="/student/profile" className="font-semibold underline underline-offset-4">
              Complete your profile
            </Link>
          </span>
        </Alert>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1">
        <StatTile
          label="Pending requests"
          icon={Send}
          to="/student/requests"
          value={requests.data ? pending.length : '–'}
          suffix={`of ${RULES.pendingLimit}`}
          {...(!requests.data
            ? {}
            : pending.length >= RULES.pendingLimit
              ? { tone: 'warning' as const, note: 'Limit reached' }
              : pending.length
                ? { tone: 'default' as const, note: 'Waiting for replies' }
                : { note: 'None waiting' })}
        />
        <StatTile
          label="Ongoing mentorships"
          icon={HeartHandshake}
          to="/mentorships"
          value={mentorships.data ? ongoing : '–'}
          suffix={`of ${RULES.ongoingLimit}`}
          {...(!mentorships.data
            ? {}
            : ongoing >= RULES.ongoingLimit
              ? { tone: 'warning' as const, note: 'At the limit' }
              : ongoing
                ? { tone: 'success' as const, note: `${open.length} open in total` }
                : { note: 'None yet' })}
        />
        <StatTile
          label="Sessions, next 7 days"
          icon={CalendarClock}
          value={sessionsLoading ? '–' : weekAhead}
          suffix={`agreed${waiting ? `, ${waiting} waiting` : ''}`}
          {...(sessionsLoading
            ? {}
            : needsMe
              ? { tone: 'warning' as const, note: `${needsMe} for you to confirm` }
              : weekAhead
                ? { tone: 'success' as const, note: 'Booked' }
                : { note: 'Nothing booked' })}
        />
        <StatTile
          label="Feedback to give"
          icon={Star}
          value={allSessions.isPending ? '–' : toRate.length}
          {...(allSessions.isPending
            ? {}
            : toRate.length
              ? { tone: 'warning' as const, note: 'Rate held sessions' }
              : { tone: 'success' as const, note: 'All rated' })}
        />
        <StatTile
          label="Sessions held"
          icon={CalendarCheck2}
          value={allSessions.isPending ? '–' : held}
          suffix="so far"
          tone={held ? 'neutral' : undefined}
          note={held ? 'Completed with mentors' : 'None yet'}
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
            title="Pending requests"
            icon={Send}
            tone={pending.some((r) => daysUntil(r.expires_at) <= 2) ? 'warning' : 'default'}
            count={requests.data ? pending.length : undefined}
            action={
              <Button asChild variant="outline-primary" size="sm">
                <Link to="/student/requests">All requests</Link>
              </Button>
            }
          >
            {requests.isPending ? (
              <PanelLoading />
            ) : requests.isError ? (
              <ErrorState error={requests.error} onRetry={() => requests.refetch()} />
            ) : pending.length ? (
              <RowList>
                {pending.map((r) => (
                  <PendingRequestRow key={r.id} request={r} />
                ))}
              </RowList>
            ) : (
              <PanelEmpty
                icon={Send}
                action={
                  <Button asChild variant="outline" size="sm">
                    <Link to="/mentors">Find a mentor</Link>
                  </Button>
                }
              >
                No pending requests. You can have up to {RULES.pendingLimit} at a time.
              </PanelEmpty>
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
              <PanelEmpty icon={HeartHandshake}>When a mentor accepts a request, the mentorship shows up here.</PanelEmpty>
            )}
          </Panel>
        </div>

        <div className="flex min-w-0 flex-col gap-7 lg:[grid-area:b]">
          <Panel title="Next sessions" icon={CalendarClock} tone={needsMe ? 'warning' : 'success'} count={sessionsLoading ? undefined : upcoming.items.length}>
            {sessionsLoading ? (
              <PanelLoading />
            ) : upcoming.items.length ? (
              <SessionList items={upcoming.items.slice(0, 3)} viewerId={me.id} />
            ) : (
              <PanelEmpty icon={CalendarClock}>Nothing booked. Propose a time from a mentorship page.</PanelEmpty>
            )}
          </Panel>

          {toRate.length > 0 && (
            <Panel title="Feedback to give" icon={Star} tone="warning" count={toRate.length}>
              <FeedbackList items={toRate.slice(0, 2)} viewerId={me.id} />
            </Panel>
          )}

          <Panel
            title="Suggested mentors"
            icon={UserRoundSearch}
            tone="default"
            action={
              <Button asChild variant="outline-primary" size="sm">
                <Link to="/mentors">See all</Link>
              </Button>
            }
          >
            {suggestions.isPending || requests.isPending ? (
              <PanelLoading />
            ) : !suggestions.data?.length ? (
              <PanelEmpty icon={UserRoundSearch}>Add your pathways on your profile to get suggestions.</PanelEmpty>
            ) : requestPlaces === 0 ? (
              <PanelEmpty icon={Send}>
                You have {RULES.pendingLimit} pending requests, the most at a time. Suggestions come back here when a mentor replies or
                you withdraw one.
              </PanelEmpty>
            ) : (
              <SuggestionList mentors={suggestions.data.slice(0, requestPlaces)} />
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
