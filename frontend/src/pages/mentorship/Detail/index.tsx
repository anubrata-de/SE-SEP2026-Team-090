import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Ban, CalendarClock, CircleCheck, Info, OctagonPause, Pause, Play, TriangleAlert, X } from 'lucide-react';
import { api } from '@/api';
import { useMe } from '@/context/AuthProvider';
import { ConfirmButton } from '@/components/ConfirmButton';
import { EmptyState } from '@/components/EmptyState';
import { Field } from '@/components/Field';
import { AiPanel } from '@/components/Ai';
import { BackLink } from '@/components/PageHeader';
import { LoadingBlock, QueryView, Spinner } from '@/components/QueryState';
import { StatusBadge } from '@/components/StatusBadge';
import { StudentDialog } from '@/components/StudentDialog';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { formatDay } from '@/utils/format';
import { MODE_LABEL } from '@/constants/labels';
import { useAction } from '@/cachingClient/query';
import { useTitle } from '@/hooks/useTitle';
import type { Mentorship, Session } from '@/types';
import { MessageThread } from '@/pages/mentorship/Detail/components/MessageThread';
import { ProposeSessionDialog } from '@/pages/mentorship/Detail/components/ProposeSessionDialog';
import { SafetyActions } from '@/pages/mentorship/Detail/components/SafetyActions';
import { SessionItem } from '@/pages/mentorship/Detail/components/SessionItem';

function EndDialog({ mentorship }: { mentorship: Mentorship }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const end = useAction(() => api.endMentorship(mentorship.id, reason.trim()), {
    success: 'Mentorship ended',
    onSuccess: () => setOpen(false),
  });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" className="text-destructive-text hover:text-destructive-text">
          <X /> End early
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>End this mentorship early?</DialogTitle>
          <DialogDescription>
            The thread stays readable but closes to new messages. Pending proposals can't be confirmed. To start again, the student sends a
            new request.
          </DialogDescription>
        </DialogHeader>
        <Field id="end-reason" label="Reason" error={error} hint="Both of you see this.">
          <Textarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>
            Keep it
          </Button>
          <Button
            variant="destructive"
            disabled={end.isPending}
            onClick={() => {
              if (reason.trim().length < 5) return setError('Give a short reason.');
              setError(null);
              end.mutate();
            }}
          >
            {end.isPending && <Spinner />}
            End mentorship
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function StatusNotice({ m, otherFirst, isStudent }: { m: Mentorship; otherFirst: string; isStudent: boolean }) {
  if (m.status === 'SUSPENDED') {
    return (
      <Alert variant="destructive">
        <OctagonPause aria-hidden="true" />
        <span>This mentorship is suspended while an admin reviews a report. Messages and bookings are paused, and pending proposals are kept.</span>
      </Alert>
    );
  }
  if (m.status === 'COMPLETED' || m.status === 'ENDED') {
    return (
      <Alert variant="info">
        <CircleCheck aria-hidden="true" />
        <span>
          This mentorship {m.status === 'COMPLETED' ? 'is complete' : 'ended'}
          {m.ended_at && ` on ${formatDay(m.ended_at)}`}
          {m.end_reason && ` (${m.end_reason})`}. The thread is read-only.
          {isStudent && (
            <>
              {' '}
              To start again,{' '}
              <Link to={`/mentors/${m.mentor.id}`} className="font-semibold underline underline-offset-4">
                send {otherFirst} a new request
              </Link>
              .
            </>
          )}
        </span>
      </Alert>
    );
  }
  if (m.status === 'PAUSED') {
    return (
      <Alert variant="warning">
        <Pause aria-hidden="true" />
        <span>Paused. You can still message each other, but sessions can't be booked or confirmed until it's resumed.</span>
      </Alert>
    );
  }
  return null;
}

/** Why Propose is off, or null (D-13: ACTIVE only; one-off allows a single agreed session). */
function proposeBlocked(m: Mentorship): string | null {
  if (m.blocked_by_me) return 'Unblock this person to book sessions.';
  if (m.status !== 'ACTIVE') return 'Sessions can only be proposed while the mentorship is active.';
  if (m.mode === 'ONE_OFF' && m.one_off_used) return 'This one-off mentorship already has its agreed session.';
  if (m.mode === 'ONE_OFF' && m.pending_proposals > 0) return 'A proposal is waiting for a reply.';
  return null;
}

function SessionsPanel({ m, viewerId, otherName }: { m: Mentorship; viewerId: number; otherName: string }) {
  const sessions = useQuery({ queryKey: ['sessions', m.id], queryFn: () => api.listSessions(m.id) });
  const blocked = proposeBlocked(m);
  const order = (s: Session) => {
    const upcoming = s.status === 'PROPOSED' || (s.status === 'SCHEDULED' && new Date(s.scheduled_at).getTime() > Date.now());
    const awaitingOutcome = s.status === 'SCHEDULED' && !upcoming;
    return upcoming || awaitingOutcome ? 0 : 1;
  };
  return (
    <section className="flex flex-col gap-4" aria-labelledby="sessions-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="sessions-heading" className="text-xl font-bold">
          Sessions
        </h2>
        <ProposeSessionDialog mentorship={m} otherName={otherName} disabledReason={blocked} />
      </div>
      {blocked && m.status === 'ACTIVE' && <p className="-mt-2 text-sm text-muted-foreground">{blocked}</p>}
      {m.mode === 'ONE_OFF' && (
        <p className="flex items-start gap-2 rounded-2xl px-4 py-3 text-sm text-primary-hover shadow-neu-inset-sm">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          One-off call: one agreed session. A declined or withdrawn proposal doesn't use it up; a confirmed session does, even if it's later
          cancelled or missed.
        </p>
      )}
      <QueryView query={sessions} loading={<LoadingBlock rows={2} />}>
        {(items) =>
          items.length ? (
            <div className="flex flex-col gap-3">
              {[...items]
                .sort((a, b) => order(a) - order(b) || (order(a) === 0 ? a.scheduled_at.localeCompare(b.scheduled_at) : b.scheduled_at.localeCompare(a.scheduled_at)))
                .map((s) => (
                  <SessionItem key={s.id} session={s} mentorship={m} viewerId={viewerId} />
                ))}
            </div>
          ) : (
            <EmptyState icon={CalendarClock} title="No sessions yet" description="Propose a time. It's booked once both of you agree." />
          )
        }
      </QueryView>
      {Boolean(sessions.data?.length) && (
        <AiPanel
          task="progress-recap"
          input={() => ({ mentorship_id: m.id })}
          label="Recap our progress"
          title="Progress so far"
          render={(out) => <p className="whitespace-pre-wrap">{out.text}</p>}
        />
      )}
      <p className="text-sm text-muted-foreground">
        {m.agreed_session_count} agreed session{m.agreed_session_count === 1 ? '' : 's'} so far. Admins see only this count.
      </p>
    </section>
  );
}

export function MentorshipPage() {
  const { id } = useParams();
  const me = useMe();
  const query = useQuery({ queryKey: ['mentorship', Number(id)], queryFn: () => api.getMentorship(Number(id)) });
  useTitle(query.data ? `${query.data.student.name} and ${query.data.mentor.name}` : 'Mentorship');
  const pause = useAction(() => api.pauseMentorship(Number(id)), { success: 'Mentorship paused' });
  const resume = useAction(() => api.resumeMentorship(Number(id)), { success: 'Mentorship resumed' });
  const complete = useAction(() => api.completeMentorship(Number(id)), { success: 'Marked as complete' });
  const isStudent = me.role === 'STUDENT';
  const [studentOpen, setStudentOpen] = useState(false);

  return (
    <>
      <BackLink to={isStudent ? '/student' : '/mentor'} label="Back to dashboard" />
      <QueryView query={query}>
        {(m) => {
          const other = m.student.id === me.id ? m.mentor : m.student;
          const otherFirst = other.name.split(' ')[0] ?? other.name;
          const open = m.status === 'ACTIVE' || m.status === 'PAUSED';
          return (
            <>
              <Card className="flex flex-wrap items-center justify-between gap-5 px-6 py-5">
                <div className="flex min-w-0 flex-col gap-2.5">
                  <h1 className="text-2xl font-bold leading-tight sm:text-[28px]">
                    {/* The mentor can always read their mentee's profile, as they could while the request was pending. */}
                    {m.mentor.id === me.id ? (
                      <button
                        type="button"
                        title={`About ${otherFirst}`}
                        aria-haspopup="dialog"
                        onClick={() => setStudentOpen(true)}
                        className="rounded text-left underline decoration-muted-foreground decoration-dotted decoration-2 underline-offset-[6px] transition-colors hover:text-primary hover:decoration-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {m.student.name}
                      </button>
                    ) : (
                      m.student.name
                    )}{' '}
                    and {m.mentor.name}
                  </h1>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge kind="mentorship" status={m.status} />
                    <Badge variant="neutral">{MODE_LABEL[m.mode]}</Badge>
                    {m.is_stale && (
                      <Badge variant="warning">
                        <TriangleAlert /> Quiet for 60+ days
                      </Badge>
                    )}
                    {m.blocked_by_me && (
                      <Badge variant="destructive">
                        <Ban /> You blocked {otherFirst}
                      </Badge>
                    )}
                    <span className="text-[15px] text-muted-foreground">
                      {m.decision.name} · since {formatDay(m.started_at)}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {m.status === 'ACTIVE' && (
                    <Button variant="outline" onClick={() => pause.mutate()} disabled={pause.isPending}>
                      <Pause /> Pause
                    </Button>
                  )}
                  {m.status === 'PAUSED' && (
                    <Button variant="outline" onClick={() => resume.mutate()} disabled={resume.isPending}>
                      <Play /> Resume
                    </Button>
                  )}
                  {open && (
                    <ConfirmButton
                      variant="outline-primary"
                      title="Mark this mentorship complete?"
                      description="Use this when you've got what you needed. The thread becomes read-only, and pending proposals can't be confirmed."
                      confirmLabel="Mark complete"
                      pending={complete.isPending}
                      onConfirm={() => complete.mutate()}
                    >
                      <CircleCheck /> Mark complete
                    </ConfirmButton>
                  )}
                  {open && <EndDialog mentorship={m} />}
                  <SafetyActions mentorship={m} other={other} />
                </div>
              </Card>
              {m.mentor.id === me.id && <StudentDialog studentId={m.student.id} open={studentOpen} onOpenChange={setStudentOpen} />}

              <StatusNotice m={m} otherFirst={otherFirst} isStudent={isStudent} />

              <div className="flex flex-wrap items-start gap-6">
                <div className="min-w-0 flex-[999_1_520px]">
                  <MessageThread mentorship={m} viewerId={me.id} />
                </div>
                <aside className="min-w-0 flex-[1_1_340px]">
                  <SessionsPanel m={m} viewerId={me.id} otherName={other.name} />
                </aside>
              </div>
            </>
          );
        }}
      </QueryView>
    </>
  );
}
