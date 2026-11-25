import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { CalendarClock, HeartHandshake, Search, Send, Sparkles } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { ConfirmButton } from '@/components/ConfirmButton';
import { EmptyState } from '@/components/EmptyState';
import { MentorshipRow } from '@/components/MentorshipRow';
import { PageHeader, SectionHeader } from '@/components/PageHeader';
import { PersonAvatar } from '@/components/PersonAvatar';
import { LoadingBlock, QueryView } from '@/components/QueryState';
import { SessionCalendar } from '@/components/SessionCalendar';
import { SessionSummary } from '@/components/SessionSummary';
import { StatCard } from '@/components/StatCard';
import { StatusBadge } from '@/components/StatusBadge';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useMentorshipSessions, useUpcomingSessions } from '@/hooks/useUpcomingSessions';
import { daysUntil, greeting } from '@/utils/format';
import { MODE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { RULES } from '@/constants/rules';
import { toneEdge } from '@/constants/tone';
import { useTitle } from '@/hooks/useTitle';
import type { MentoringRequest } from '@/types';

function PendingRequestCard({ request }: { request: MentoringRequest }) {
  const withdraw = useAction(() => api.withdrawRequest(request.id), { success: `Request to ${request.mentor.name} withdrawn` });
  const first = request.mentor.name.split(' ')[0];
  const days = daysUntil(request.expires_at);
  return (
    <Card className={`flex flex-col gap-3 px-6 py-5 ${toneEdge('default')}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <PersonAvatar name={request.mentor.name} />
          <div className="flex flex-col">
            <span className="font-semibold">{request.mentor.name}</span>
            <span className="text-sm text-muted-foreground">
              {request.decision.name} · {MODE_LABEL[request.mode]}
            </span>
          </div>
        </div>
        <StatusBadge kind="request" status="PENDING" />
      </div>
      <p className="text-[15px] leading-relaxed text-subtle">“{request.question}”</p>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <span className="font-semibold text-warning">
          Expires {days <= 1 ? 'within a day' : `in ${days} days`} if {first} doesn't reply
        </span>
        <ConfirmButton
          variant="link"
          size="sm"
          title={`Withdraw your request to ${first}?`}
          description="This frees one of your pending places. You can ask someone else straight away."
          confirmLabel="Withdraw request"
          destructive
          pending={withdraw.isPending}
          onConfirm={() => withdraw.mutate()}
        >
          Withdraw
        </ConfirmButton>
      </div>
    </Card>
  );
}

export function StudentDashboard() {
  useTitle('Dashboard');
  const me = useMe();
  const requests = useQuery({ queryKey: ['requests', {}], queryFn: () => api.listRequests() });
  const mentorships = useQuery({ queryKey: ['mentorships', {}], queryFn: () => api.listMentorships() });
  const profile = useQuery({ queryKey: ['student-profile'], queryFn: () => api.getStudentProfile() });
  const upcoming = useUpcomingSessions(mentorships.data);
  const allSessions = useMentorshipSessions(mentorships.data);

  const pending = requests.data?.filter((r) => r.status === 'PENDING') ?? [];
  const open = mentorships.data?.filter((m) => m.status === 'ACTIVE' || m.status === 'PAUSED') ?? [];
  const ongoing = open.filter((m) => m.mode === 'ONGOING').length;
  const weekAhead = upcoming.items.filter(
    ({ session }) => session.status === 'SCHEDULED' && new Date(session.scheduled_at).getTime() - Date.now() < 7 * 86_400_000,
  ).length;
  const waiting = upcoming.items.filter(({ session }) => session.status === 'PROPOSED').length;
  const needsMe = upcoming.items.filter(({ session }) => session.status === 'PROPOSED' && session.proposed_by.id !== me.id).length;
  const looking = profile.data ? [...profile.data.pathways, ...profile.data.domains].map((t) => t.name).join(', ') : '';
  const needsProfile = profile.data && profile.data.pathways.length === 0;

  return (
    <>
      <PageHeader
        title={`${greeting()}, ${me.name.split(' ')[0]}`}
        description={looking ? `Looking at: ${looking}` : 'Tell us what you are deciding to get mentor suggestions.'}
        actions={
          <Button asChild size="lg">
            <Link to="/mentors">
              <Search /> Find a mentor
            </Link>
          </Button>
        }
      />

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

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Pending requests"
          icon={Send}
          value={requests.data ? pending.length : '–'}
          suffix={`of ${RULES.pendingLimit} allowed`}
          {...(pending.length >= RULES.pendingLimit
            ? { tone: 'warning' as const, toneLabel: 'Limit reached' }
            : pending.length
              ? { tone: 'default' as const, toneLabel: 'Waiting for replies' }
              : {})}
        />
        <StatCard
          label="Ongoing mentorships"
          icon={HeartHandshake}
          value={mentorships.data ? ongoing : '–'}
          suffix={`of ${RULES.ongoingLimit} allowed`}
          {...(ongoing >= RULES.ongoingLimit
            ? { tone: 'warning' as const, toneLabel: 'At the limit' }
            : ongoing
              ? { tone: 'success' as const, toneLabel: 'Active' }
              : {})}
        />
        <StatCard
          label="Sessions this week"
          icon={CalendarClock}
          value={upcoming.isPending ? '–' : weekAhead}
          suffix={`agreed${waiting ? `, ${waiting} waiting` : ''}`}
          {...(needsMe
            ? { tone: 'warning' as const, toneLabel: `${needsMe} to confirm` }
            : weekAhead
              ? { tone: 'success' as const, toneLabel: 'Booked' }
              : {})}
        />
      </div>

      <div className="flex flex-wrap items-start gap-6">
        <section className="flex min-w-0 flex-[999_1_560px] flex-col gap-4" aria-labelledby="pending-heading">
          <SectionHeader
            title={<span id="pending-heading">Pending requests</span>}
            action={
              <Link to="/student/requests" className="text-[15px] font-semibold text-primary hover:text-primary-hover">
                All requests
              </Link>
            }
          />
          <QueryView query={requests} loading={<LoadingBlock rows={2} />}>
            {() =>
              pending.length ? (
                pending.map((r) => <PendingRequestCard key={r.id} request={r} />)
              ) : (
                <EmptyState
                  icon={Send}
                  title="No pending requests"
                  description={`You can have up to ${RULES.pendingLimit} at a time. Specific questions get the best answers.`}
                  action={
                    <Button asChild variant="outline">
                      <Link to="/mentors">Find a mentor</Link>
                    </Button>
                  }
                />
              )
            }
          </QueryView>
        </section>

        <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-4" aria-labelledby="sessions-heading">
          <SessionCalendar items={allSessions.items} viewerId={me.id} isPending={allSessions.isPending} />
          <h2 id="sessions-heading" className="mt-2 text-xl font-bold">
            Next sessions
          </h2>
          {upcoming.isPending || mentorships.isPending ? (
            <LoadingBlock rows={1} />
          ) : upcoming.items.length ? (
            upcoming.items.slice(0, 3).map(({ session, mentorship }) => (
              <SessionSummary key={session.id} session={session} mentorship={mentorship} viewerId={me.id} />
            ))
          ) : (
            <EmptyState icon={CalendarClock} title="Nothing booked" description="Propose a time from a mentorship page. It's booked once both of you agree." />
          )}

          <h2 className="mt-2 text-xl font-bold">Mentorships</h2>
          <QueryView query={mentorships} loading={<LoadingBlock rows={1} />}>
            {() =>
              open.length ? (
                <div className="flex flex-col gap-3">
                  {open.map((m) => (
                    <MentorshipRow key={m.id} mentorship={m} viewerId={me.id} />
                  ))}
                </div>
              ) : (
                <EmptyState icon={HeartHandshake} title="No mentorships yet" description="When a mentor accepts a request, it shows up here." />
              )
            }
          </QueryView>
        </aside>
      </div>
    </>
  );
}
