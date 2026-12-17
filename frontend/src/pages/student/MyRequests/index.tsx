import { useAiEnabled } from '@/components/Ai';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Send, Sparkles } from 'lucide-react';
import { api } from '@/api';
import { ConfirmButton } from '@/components/ConfirmButton';
import { EmptyState } from '@/components/EmptyState';
import { PageHeader } from '@/components/PageHeader';
import { PersonAvatar } from '@/components/PersonAvatar';
import { QueryView } from '@/components/QueryState';
import { StatusBadge, statusTone } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { daysUntil, formatDay, inDays } from '@/utils/format';
import { DECLINE_REASON_LABEL, MODE_SHORT } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { RULES } from '@/constants/rules';
import { TONE, deadlineTone, toneEdge } from '@/constants/tone';
import { useTitle } from '@/hooks/useTitle';
import { cn } from '@/utils/cn';
import type { MentoringRequest, RequestStatus } from '@/types';

const GROUPS: { value: string; label: string; statuses: RequestStatus[] | null }[] = [
  { value: 'all', label: 'All', statuses: null },
  { value: 'pending', label: 'Pending', statuses: ['PENDING'] },
  { value: 'accepted', label: 'Accepted', statuses: ['ACCEPTED'] },
  { value: 'declined', label: 'Declined', statuses: ['DECLINED'] },
  { value: 'closed', label: 'Closed', statuses: ['WITHDRAWN', 'EXPIRED', 'CANCELLED'] },
];

function Outcome({ request }: { request: MentoringRequest }) {
  const first = request.mentor.name.split(' ')[0];
  const withdraw = useAction(() => api.withdrawRequest(request.id), { success: 'Request withdrawn' });
  switch (request.status) {
    case 'PENDING':
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className={cn('text-sm font-semibold', TONE[deadlineTone(daysUntil(request.expires_at))].text)}>
            Expires {formatDay(request.expires_at)}, {inDays(request.expires_at)}
          </span>
          <ConfirmButton
            variant="outline"
            size="sm"
            title={`Withdraw your request to ${first}?`}
            description="This frees one of your pending places."
            confirmLabel="Withdraw request"
            destructive
            pending={withdraw.isPending}
            onConfirm={() => withdraw.mutate()}
          >
            Withdraw
          </ConfirmButton>
        </div>
      );
    case 'ACCEPTED':
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-subtle">Accepted {request.decided_at ? formatDay(request.decided_at) : ''}</span>
          {request.mentorship_id && (
            <Button asChild size="sm" variant="outline-primary">
              <Link to={`/mentorships/${request.mentorship_id}`}>Open mentorship</Link>
            </Button>
          )}
        </div>
      );
    case 'DECLINED':
      return (
        <p className="text-sm leading-relaxed text-subtle">
          Reason: {request.decline_reason ? DECLINE_REASON_LABEL[request.decline_reason].toLowerCase() : 'not given'}.
          {request.decline_note && <> “{request.decline_note}”</>}
          {request.referred_mentor && (
            <>
              {' '}
              {first} suggested{' '}
              <Link to={`/mentors/${request.referred_mentor.id}`} className="font-semibold text-primary hover:text-primary-hover">
                {request.referred_mentor.name}
              </Link>
              .
            </>
          )}
          {request.can_request_again_at && <> You can ask {first} again from {formatDay(request.can_request_again_at)}.</>}
          {request.referred_mentor && <ImproveLink mentorId={request.referred_mentor.id} requestId={request.id} name={request.referred_mentor.name} />}
        </p>
      );
    case 'EXPIRED':
      return (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm text-subtle">
            No reply within {RULES.expiryDays} days. Expired {request.decided_at ? formatDay(request.decided_at) : ''}.
          </span>
          <Button asChild size="sm" variant="link">
            <Link to="/mentors">Find another mentor</Link>
          </Button>
        </div>
      );
    case 'WITHDRAWN':
      return <span className="text-sm text-subtle">You withdrew this on {request.decided_at ? formatDay(request.decided_at) : ''}.</span>;
    case 'CANCELLED':
      return <span className="text-sm text-subtle">Cancelled because an account involved is no longer active.</span>;
  }
}

function RequestItem({ request }: { request: MentoringRequest }) {
  return (
    <li>
      <Card className={cn('flex flex-col gap-3 px-5 py-4 sm:px-6', toneEdge(statusTone({ kind: 'request', status: request.status })))}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <PersonAvatar name={request.mentor.name} />
            <div className="flex flex-col">
              <Link to={`/mentors/${request.mentor.id}`} className="font-semibold hover:text-primary">
                {request.mentor.name}
              </Link>
              <span className="text-sm text-muted-foreground">
                {request.decision.name} · {MODE_SHORT[request.mode]} · Sent {formatDay(request.created_at)}
              </span>
            </div>
          </div>
          <StatusBadge kind="request" status={request.status} />
        </div>
        <Outcome request={request} />
        <details className="group text-[15px]">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 rounded text-sm font-semibold text-primary hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
            Your request
          </summary>
          <div className="mt-3 flex flex-col gap-2 rounded-2xl p-4 shadow-neu-inset-sm leading-relaxed">
            <p>
              <span className="font-semibold">Question: </span>
              {request.question}
            </p>
            <p className="text-subtle">
              <span className="font-semibold text-foreground">Already tried: </span>
              {request.already_tried}
            </p>
          </div>
        </details>
      </Card>
    </li>
  );
}

export function MyRequestsPage() {
  useTitle('My requests');
  const query = useQuery({ queryKey: ['requests', {}], queryFn: () => api.listRequests() });
  const pending = query.data?.filter((r) => r.status === 'PENDING').length ?? 0;

  return (
    <>
      <PageHeader
        title="My requests"
        description={`You can have up to ${RULES.pendingLimit} pending requests at a time (${pending} now). A request expires if the mentor doesn't reply within ${RULES.expiryDays} days.`}
        actions={
          <Button asChild>
            <Link to="/mentors">Find a mentor</Link>
          </Button>
        }
      />
      <QueryView query={query}>
        {(requests) => (
          <Tabs defaultValue="all">
            <TabsList aria-label="Filter by status">
              {GROUPS.map((g) => {
                const count = g.statuses ? requests.filter((r) => g.statuses?.includes(r.status)).length : requests.length;
                return (
                  <TabsTrigger key={g.value} value={g.value}>
                    {g.label} · {count}
                  </TabsTrigger>
                );
              })}
            </TabsList>
            {GROUPS.map((g) => {
              const items = g.statuses ? requests.filter((r) => g.statuses?.includes(r.status)) : requests;
              return (
                <TabsContent key={g.value} value={g.value}>
                  {items.length ? (
                    <ul className="flex flex-col gap-3">
                      {items.map((r) => (
                        <RequestItem key={r.id} request={r} />
                      ))}
                    </ul>
                  ) : (
                    <EmptyState icon={Send} title={`No ${g.label.toLowerCase()} requests`} />
                  )}
                </TabsContent>
              );
            })}
          </Tabs>
        )}
      </QueryView>
    </>
  );
}

/** Opens the suggested mentor's page with the AI ready to improve on this declined request. Hidden while AI is off. */
function ImproveLink({ mentorId, requestId, name }: { mentorId: number; requestId: number; name: string }) {
  if (!useAiEnabled()) return null;
  return (
    <>
      {' '}
      <Link to={`/mentors/${mentorId}?improve=${requestId}`} className="inline-flex items-center gap-1 font-semibold text-ai hover:underline">
        <Sparkles className="size-3.5" aria-hidden="true" />
        Ask {name.split(' ')[0]} with AI help
      </Link>
    </>
  );
}
