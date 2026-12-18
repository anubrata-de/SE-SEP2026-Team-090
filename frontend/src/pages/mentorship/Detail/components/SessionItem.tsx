import { useState } from 'react';
import { Check, ExternalLink, NotebookPen, Star, X } from 'lucide-react';
import { api } from '@/api';
import { ConfirmButton } from '@/components/ConfirmButton';
import { Spinner } from '@/components/QueryState';
import { StatusBadge, statusTone } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { formatDate, formatDateTime, isPast } from '@/utils/format';
import { useAction } from '@/cachingClient/query';
import { toneEdge } from '@/constants/tone';
import { cn } from '@/utils/cn';
import type { Mentorship, MissedBy, Session } from '@/types';

function FeedbackForm({ session }: { session: Session }) {
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const give = useAction(() => api.giveFeedback(session.id, { rating: rating ?? 0, comment }), { success: 'Thanks for the feedback' });
  return (
    <form
      className="flex flex-col gap-3 rounded-2xl p-4 shadow-neu-inset-sm"
      onSubmit={(e) => {
        e.preventDefault();
        if (rating) give.mutate();
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">How useful was this session?</legend>
        <div className="flex gap-2" role="radiogroup" aria-describedby={`scale-${session.id}`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} out of 5`}
              onClick={() => setRating(n)}
              className={cn(
                'flex size-11 items-center justify-center rounded-full text-[15px] font-semibold transition-[color,background-color,box-shadow] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                rating !== null && n <= rating ? 'bg-primary text-primary-foreground shadow-neu-xs' : 'bg-background shadow-neu-xs hover:text-primary',
              )}
            >
              {n}
            </button>
          ))}
        </div>
        <span id={`scale-${session.id}`} className="text-sm text-muted-foreground">
          1 = not useful, 5 = very useful
        </span>
      </fieldset>
      <div className="flex flex-col gap-2">
        <Label htmlFor={`fb-${session.id}`}>
          Comment <span className="font-normal text-muted-foreground">(optional)</span>
        </Label>
        <Textarea id={`fb-${session.id}`} rows={2} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
      </div>
      <Button type="submit" className="w-fit" disabled={!rating || give.isPending}>
        {give.isPending && <Spinner />}
        Submit feedback
      </Button>
      <span className="text-sm text-muted-foreground">
        Feedback closes on {session.feedback.closes_at ? formatDate(session.feedback.closes_at) : '—'}. You can't edit it after you submit.
      </span>
    </form>
  );
}

function SharedNotes({ session, editable }: { session: Session; editable: boolean }) {
  const [notes, setNotes] = useState(session.shared_notes);
  const save = useAction(() => api.updateSession(session.id, { shared_notes: notes }), { success: 'Notes saved' });
  if (!editable && !session.shared_notes) return null;
  return (
    <details className="group rounded-2xl px-4 py-3 shadow-neu-inset-sm" open={Boolean(session.shared_notes) && !editable}>
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-primary">
        <NotebookPen className="size-4" aria-hidden="true" />
        Shared notes {session.shared_notes ? '' : '(empty)'}
      </summary>
      <div className="mt-3 flex flex-col gap-2">
        {editable ? (
          <>
            <Textarea rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} aria-label="Shared notes" />
            <Button size="sm" variant="outline" className="w-fit" onClick={() => save.mutate()} disabled={save.isPending || notes === session.shared_notes}>
              {save.isPending && <Spinner />}
              Save notes
            </Button>
          </>
        ) : (
          <p className="whitespace-pre-wrap text-[15px] text-subtle">{session.shared_notes}</p>
        )}
      </div>
    </details>
  );
}

/** Who missed a session, as the student sees it and as the mentor does. */
function missedLabel(missedBy: MissedBy, mentorFirst: string, studentFirst: string, viewerIsMentor: boolean): string {
  if (missedBy === 'BOTH') return 'Neither of you could make it';
  if (missedBy === 'MENTOR') return viewerIsMentor ? 'You missed it' : `${mentorFirst} missed it`;
  return viewerIsMentor ? `${studentFirst} missed it` : 'You missed it';
}

/** The mentor says whether the session happened, and if not, who missed it. */
function DidItHappen({ session, studentFirst }: { session: Session; studentFirst: string }) {
  const [choosing, setChoosing] = useState(false);
  const complete = useAction(() => api.completeSession(session.id), { success: 'Marked as completed. Feedback is open.' });
  const missed = useAction((missedBy: MissedBy) => api.markSessionMissed(session.id, missedBy), { success: 'Marked as missed' });
  const choices: [MissedBy, string][] = [
    ['STUDENT', `${studentFirst} missed it`],
    ['MENTOR', 'I missed it'],
    ['BOTH', 'Neither of us could make it'],
  ];
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-semibold">Did the session happen?</span>
      {choosing ? (
        <div className="flex flex-col gap-2" role="group" aria-label="Who missed the session?">
          <span className="text-sm text-muted-foreground">Who missed it? Only a session {studentFirst} missed counts against them.</span>
          <div className="flex flex-wrap gap-2">
            {choices.map(([value, text]) => (
              <Button key={value} size="sm" variant="outline" onClick={() => missed.mutate(value)} disabled={missed.isPending}>
                {text}
              </Button>
            ))}
            <Button size="sm" variant="ghost" onClick={() => setChoosing(false)} disabled={missed.isPending}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => complete.mutate()} disabled={complete.isPending}>
            {complete.isPending ? <Spinner /> : <Check />} Mark completed
          </Button>
          <Button size="sm" variant="outline" onClick={() => setChoosing(true)}>
            Mark missed
          </Button>
        </div>
      )}
    </div>
  );
}

export function SessionItem({ session, mentorship, viewerId }: { session: Session; mentorship: Mentorship; viewerId: number }) {
  const viewerIsMentor = mentorship.mentor.id === viewerId;
  const other = mentorship.student.id === viewerId ? mentorship.mentor : mentorship.student;
  const first = other.name.split(' ')[0];
  const mine = session.proposed_by.id === viewerId;
  const open = mentorship.status === 'ACTIVE' || mentorship.status === 'PAUSED';
  const bookable = mentorship.status === 'ACTIVE' && !mentorship.blocked_by_me;
  const past = isPast(session.scheduled_at);

  const confirm = useAction(() => api.confirmSession(session.id), { success: `Session booked. ${first} has been notified.` });
  const decline = useAction(() => api.declineSession(session.id), { success: 'Proposal declined' });
  const cancel = useAction(() => api.cancelSession(session.id), { success: mine && session.status === 'PROPOSED' ? 'Proposal withdrawn' : 'Session cancelled' });

  const label =
    session.status === 'PROPOSED' ? (mine ? `Proposed · waiting for ${first}` : 'Proposed · waiting for you') : undefined;
  const faded = ['DECLINED', 'CANCELLED', 'MISSED'].includes(session.status);
  // Amber when it's the viewer's move; otherwise the status colour.
  const tone = session.status === 'PROPOSED' && !mine ? 'warning' : statusTone({ kind: 'session', status: session.status });

  return (
    <Card className={cn('flex flex-col gap-3 px-5 py-4', toneEdge(tone), faded && 'shadow-neu')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <StatusBadge kind="session" status={session.status} label={label} tone={tone} />
        <span className="text-sm text-muted-foreground">{session.duration_min} min</span>
      </div>
      <span className={cn('text-[17px] font-semibold', faded && 'text-muted-foreground line-through decoration-1')}>
        {formatDateTime(session.scheduled_at)}
      </span>
      <p className="text-[15px] leading-relaxed text-subtle">
        {mine ? 'You proposed this' : `Proposed by ${session.proposed_by.name.split(' ')[0]}`} · Agenda: {session.agenda}
      </p>
      {session.confirmed_at && (
        <p className="text-sm text-muted-foreground">
          Confirmed {formatDate(session.confirmed_at)}
          {session.status === 'CANCELLED' && ' · cancelled later. A one-off allowance stays used.'}
        </p>
      )}

      {session.status === 'PROPOSED' && !mine && (
        <div className="flex flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => confirm.mutate()} disabled={!bookable || confirm.isPending}>
              {confirm.isPending ? <Spinner /> : <Check />} Confirm
            </Button>
            <Button size="sm" variant="outline" onClick={() => decline.mutate()} disabled={decline.isPending}>
              <X /> Decline
            </Button>
          </div>
          <span className="text-sm text-muted-foreground">
            {bookable
              ? `Confirming notifies ${first}, and the session is booked.`
              : 'You can confirm once the mentorship is active again. The proposal is kept until then.'}
          </span>
        </div>
      )}
      {session.status === 'PROPOSED' && mine && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">Waiting for {first} to confirm. It isn't booked until then.</span>
          <ConfirmButton
            size="sm"
            variant="ghost"
            title="Withdraw this proposal?"
            description={`${first} won't be able to confirm it any more.`}
            confirmLabel="Withdraw"
            pending={cancel.isPending}
            onConfirm={() => cancel.mutate()}
          >
            Withdraw proposal
          </ConfirmButton>
        </div>
      )}
      {session.status === 'SCHEDULED' && !past && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {session.meet_link && (
            <a
              href={session.meet_link}
              target="_blank"
              rel="noreferrer noopener"
              className="flex w-fit items-center gap-1.5 text-[15px] font-semibold text-primary hover:text-primary-hover"
            >
              <ExternalLink className="size-4" aria-hidden="true" /> Join the meeting
            </a>
          )}
          <ConfirmButton
            size="sm"
            variant="ghost"
            className="ml-auto w-fit text-destructive-text hover:text-destructive-text"
            title="Cancel this session?"
            description={
              mentorship.mode === 'ONE_OFF'
                ? `${first} is notified. This was your one agreed session, so you can't book another in this one-off mentorship.`
                : `${first} is notified. You can propose a new time afterwards.`
            }
            confirmLabel="Cancel session"
            destructive
            pending={cancel.isPending}
            onConfirm={() => cancel.mutate()}
          >
            Cancel session
          </ConfirmButton>
        </div>
      )}
      {session.status === 'SCHEDULED' && past && session.meet_link && (
        <a
          href={session.meet_link}
          target="_blank"
          rel="noreferrer noopener"
          className="flex w-fit items-center gap-1.5 text-[15px] font-semibold text-primary hover:text-primary-hover"
        >
          <ExternalLink className="size-4" aria-hidden="true" /> Join the meeting
        </a>
      )}
      {session.status === 'SCHEDULED' &&
        past &&
        (viewerIsMentor ? (
          <DidItHappen session={session} studentFirst={first} />
        ) : (
          <p className="text-sm text-muted-foreground">
            Waiting for {first} to mark whether the session happened. You can give feedback once it's marked completed.
          </p>
        ))}
      {session.status === 'MISSED' && session.missed_by && (
        <p className="text-sm text-muted-foreground">
          {missedLabel(session.missed_by, mentorship.mentor.name.split(' ')[0]!, mentorship.student.name.split(' ')[0]!, viewerIsMentor)}.
        </p>
      )}
      {(session.status === 'SCHEDULED' || session.status === 'COMPLETED') && <SharedNotes session={session} editable={open} />}
      {session.status === 'COMPLETED' &&
        (session.feedback.mine ? (
          <p className="flex items-center gap-1.5 text-sm text-subtle">
            <Star className="size-4 fill-warning text-warning" aria-hidden="true" />
            You rated this {session.feedback.mine.rating} out of 5.
          </p>
        ) : session.feedback.open ? (
          <FeedbackForm session={session} />
        ) : (
          <p className="text-sm text-muted-foreground">Feedback for this session has closed.</p>
        ))}
    </Card>
  );
}
