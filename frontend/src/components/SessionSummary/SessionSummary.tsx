import { Link } from 'react-router';
import { CalendarClock } from 'lucide-react';
import type { Mentorship, Session } from '@/types';
import { StatusBadge, statusTone } from '@/components/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDateTime, inDays } from '@/utils/format';
import { toneEdge } from '@/constants/tone';

/** A session card for dashboards: who, when, and whose move it is. */
export function SessionSummary({ session, mentorship, viewerId }: { session: Session; mentorship: Mentorship; viewerId: number }) {
  const other = mentorship.student.id === viewerId ? mentorship.mentor : mentorship.student;
  const otherFirst = other.name.split(' ')[0];
  const mine = session.proposed_by.id === viewerId;
  const proposed = session.status === 'PROPOSED';
  // Amber when it's the viewer's move, otherwise the status colour (blue while waiting on the other side).
  const tone = proposed && !mine ? 'warning' : statusTone({ kind: 'session', status: session.status });
  return (
    <Card className={`flex flex-col gap-2.5 px-6 py-5 ${toneEdge(tone)}`}>
      <StatusBadge
        kind="session"
        status={session.status}
        tone={tone}
        className="w-fit"
        label={proposed ? (mine ? `Proposed · waiting for ${otherFirst}` : 'Waiting for you to confirm') : undefined}
      />
      <span className="flex items-center gap-2 text-[17px] font-semibold">
        <CalendarClock className="size-5 text-muted-foreground" aria-hidden="true" />
        {formatDateTime(session.scheduled_at)}
      </span>
      <span className="text-[15px] text-subtle">
        With {other.name} · {session.duration_min} min · {inDays(session.scheduled_at)}
      </span>
      {proposed && mine && (
        <span className="text-sm text-muted-foreground">You proposed this. It counts only once {otherFirst} confirms.</span>
      )}
      <Button asChild variant={proposed && !mine ? 'default' : 'outline-primary'} className="mt-1">
        <Link to={`/mentorships/${mentorship.id}`}>{proposed && !mine ? 'Review and confirm' : 'Open mentorship'}</Link>
      </Button>
    </Card>
  );
}
