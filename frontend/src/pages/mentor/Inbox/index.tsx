import { AiList, AiPanel } from '@/components/Ai';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Check, CircleUser, Inbox, Share2, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { PersonAvatar } from '@/components/PersonAvatar';
import { LoadingBlock, QueryView, Spinner } from '@/components/QueryState';
import { SessionSummary } from '@/components/SessionSummary';
import { StatusBadge } from '@/components/StatusBadge';
import { CapacityPanel } from '@/pages/mentor/components/CapacityPanel';
import { DeclineDialog } from '@/pages/mentor/Inbox/components/DeclineDialog';
import { StudentDialog } from '@/components/StudentDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useUpcomingSessions } from '@/hooks/useUpcomingSessions';
import { daysUntil, formatDay } from '@/utils/format';
import { DECLINE_REASON_LABEL, LEVEL_LABEL, MODE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { RULES } from '@/constants/rules';
import { toneEdge } from '@/constants/tone';
import { useTitle } from '@/hooks/useTitle';
import type { MentoringRequest, MentorProfile } from '@/types';

function PendingCard({ request, profile }: { request: MentoringRequest; profile: MentorProfile | undefined }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<'decline' | 'refer' | 'student' | null>(null);
  const first = request.student.name.split(' ')[0];
  const days = daysUntil(request.expires_at);
  const used = profile?.places_used ?? 0;
  const full = profile ? used >= profile.capacity : false;
  const lastPlace = profile ? used === profile.capacity - 1 : false;
  const accept = useAction(() => api.acceptRequest(request.id), {
    onSuccess: (r) => {
      toast.success(`Mentorship with ${request.student.name} started`, {
        action: r.mentorship_id ? { label: 'Open', onClick: () => navigate(`/mentorships/${r.mentorship_id}`) } : undefined,
      });
    },
  });

  return (
    <Card className={`flex flex-col gap-4 px-5 py-5 sm:px-6 ${toneEdge(days <= 2 ? 'warning' : 'default')}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <PersonAvatar name={request.student.name} />
          <div className="flex flex-col">
            <button
              type="button"
              onClick={() => setDialog('student')}
              className="w-fit rounded text-left font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {request.student.name}
            </button>
            <span className="text-sm text-muted-foreground">
              {LEVEL_LABEL[request.student.level]} · graduating {request.student.expected_graduation} · {request.decision.name}
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Badge variant="neutral">{MODE_LABEL[request.mode]}</Badge>
          <Badge variant={days <= 2 ? 'warning' : 'default'}>{days <= 1 ? 'Expires within a day' : `Expires in ${days} days`}</Badge>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">Question</span>
        <p className="text-base leading-relaxed">{request.question}</p>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">Already tried</span>
        <p className="text-[15px] leading-relaxed text-subtle">{request.already_tried}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button onClick={() => accept.mutate()} disabled={accept.isPending || full}>
          {accept.isPending ? <Spinner /> : <Check />}
          Accept
        </Button>
        <Button variant="outline" onClick={() => setDialog('decline')}>
          <X /> Decline
        </Button>
        <Button variant="ghost" onClick={() => setDialog('refer')}>
          <Share2 /> Refer to another mentor
        </Button>
        <Button variant="ghost" onClick={() => setDialog('student')}>
          <CircleUser /> About {first}
        </Button>
        {full ? (
          <span className="basis-full text-sm font-medium text-warning">
            You're at capacity. <a href="#capacity" className="underline underline-offset-4">Raise your capacity</a> or finish a mentorship to accept.
          </span>
        ) : (
          lastPlace && <span className="basis-full text-sm text-muted-foreground">Accepting uses your last free place.</span>
        )}
      </div>
      <DeclineDialog request={request} refer={dialog === 'refer'} open={dialog === 'decline' || dialog === 'refer'} onOpenChange={(o) => !o && setDialog(null)} />
      <StudentDialog studentId={request.student.id} open={dialog === 'student'} onOpenChange={(o) => !o && setDialog(null)} />
    </Card>
  );
}

function HistoryRow({ request }: { request: MentoringRequest }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 last:border-0">
      <div className="flex items-center gap-3">
        <PersonAvatar name={request.student.name} size="sm" />
        <div className="flex flex-col">
          <span className="font-semibold">{request.student.name}</span>
          <span className="text-sm text-muted-foreground">
            {request.decision.name} · received {formatDay(request.created_at)}
            {request.decline_reason && ` · ${DECLINE_REASON_LABEL[request.decline_reason]}`}
            {request.referred_mentor && ` · referred to ${request.referred_mentor.name}`}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <StatusBadge kind="request" status={request.status} />
        {request.mentorship_id && (
          <Button asChild size="sm" variant="link">
            <Link to={`/mentorships/${request.mentorship_id}`}>Open mentorship</Link>
          </Button>
        )}
      </div>
    </li>
  );
}

export function MentorInboxPage() {
  useTitle('Requests');
  const me = useMe();
  const requests = useQuery({ queryKey: ['requests', {}], queryFn: () => api.listRequests() });
  const profile = useQuery({ queryKey: ['mentor-profile'], queryFn: () => api.getMentorProfile() });
  const rating = useQuery({ queryKey: ['feedback-summary'], queryFn: () => api.getFeedbackSummary() });
  const mentorships = useQuery({ queryKey: ['mentorships', {}], queryFn: () => api.listMentorships() });
  const upcoming = useUpcomingSessions(mentorships.data);
  const toConfirm = upcoming.items.filter(({ session }) => session.status === 'PROPOSED' && session.proposed_by.id !== me.id);

  const pending = requests.data?.filter((r) => r.status === 'PENDING') ?? [];
  const answered = requests.data?.filter((r) => r.status === 'ACCEPTED' || r.status === 'DECLINED') ?? [];
  const closed = requests.data?.filter((r) => ['EXPIRED', 'WITHDRAWN', 'CANCELLED'].includes(r.status)) ?? [];

  return (
    <div className="flex flex-wrap items-start gap-6">
      <section className="flex min-w-0 flex-[999_1_560px] flex-col gap-6">
        <PageHeader
          title="Requests"
          description={
            requests.data
              ? `${pending.length === 1 ? '1 student is' : `${pending.length} students are`} waiting for your reply. Requests expire after ${RULES.expiryDays} days, and you'll get a reminder on day 3 and day 6.`
              : undefined
          }
        />
        <QueryView query={requests} loading={<LoadingBlock rows={2} />}>
          {() => (
            <Tabs defaultValue="waiting">
              <TabsList aria-label="Filter requests">
                <TabsTrigger value="waiting">Waiting · {pending.length}</TabsTrigger>
                <TabsTrigger value="answered">Answered · {answered.length}</TabsTrigger>
                <TabsTrigger value="closed">Closed · {closed.length}</TabsTrigger>
              </TabsList>
              <TabsContent value="waiting" className="flex flex-col gap-4">
                {pending.length > 1 && (
                  <AiPanel
                    task="inbox-digest"
                    input={() => ({})}
                    label="Summarise my inbox"
                    title="Your inbox at a glance"
                    render={(digest) => (
                      <>
                        <p>{digest.overview}</p>
                        <AiList items={digest.items.map((item) => item.summary)} />
                      </>
                    )}
                  />
                )}
                {pending.length ? (
                  pending
                    .sort((a, b) => a.expires_at.localeCompare(b.expires_at))
                    .map((r) => <PendingCard key={r.id} request={r} profile={profile.data} />)
                ) : (
                  <EmptyState icon={Inbox} title="No requests waiting" description="New requests from students show up here." />
                )}
              </TabsContent>
              {[
                { value: 'answered', items: answered, empty: 'Requests you accept or decline show up here.' },
                { value: 'closed', items: closed, empty: 'Expired, withdrawn and cancelled requests show up here.' },
              ].map((tab) => (
                <TabsContent key={tab.value} value={tab.value}>
                  {tab.items.length ? (
                    <Card>
                      <ul>
                        {tab.items.map((r) => (
                          <HistoryRow key={r.id} request={r} />
                        ))}
                      </ul>
                    </Card>
                  ) : (
                    <EmptyState icon={Inbox} title="Nothing here yet" description={tab.empty} />
                  )}
                </TabsContent>
              ))}
            </Tabs>
          )}
        </QueryView>
      </section>

      <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-6">
        <CapacityPanel />
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Upcoming</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {toConfirm.length ? (
              toConfirm.map(({ session, mentorship }) => (
                <SessionSummary key={session.id} session={session} mentorship={mentorship} viewerId={me.id} />
              ))
            ) : (
              <p className="text-[15px] text-muted-foreground">No sessions waiting for you to confirm.</p>
            )}
            <div className="flex items-center justify-between rounded-2xl px-4 py-3 shadow-neu-inset-sm">
              <span className="flex items-center gap-2 text-[15px]">
                <Star className="size-4 text-warning" aria-hidden="true" /> Average rating
              </span>
              <strong>
                {rating.data?.average != null
                  ? `${rating.data.average.toFixed(1)} from ${rating.data.count}`
                  : rating.data
                    ? `After ${rating.data.min_count} ratings`
                    : '–'}
              </strong>
            </div>
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}
