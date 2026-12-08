import { ChevronRight } from 'lucide-react';
import type { UpcomingSession } from '@/hooks/useUpcomingSessions';
import { Row, RowList } from '@/components/Dashboard';
import { StatusBadge, statusTone } from '@/components/StatusBadge';
import { buttonVariants } from '@/components/ui/button';
import { formatDateTime, inDays } from '@/utils/format';
import { cn } from '@/utils/cn';

/**
 * Upcoming sessions as compact rows, for the dashboards. Each row opens its mentorship.
 * A proposal waiting on the viewer is tinted amber and gets a filled "Confirm" cue.
 */
export function SessionList({ items, viewerId }: { items: UpcomingSession[]; viewerId: number }) {
  return (
    <RowList>
      {items.map(({ session, mentorship }) => {
        const other = mentorship.student.id === viewerId ? mentorship.mentor : mentorship.student;
        const otherFirst = other.name.split(' ')[0];
        const proposed = session.status === 'PROPOSED';
        const mine = session.proposed_by.id === viewerId;
        const needsMe = proposed && !mine;
        const tone = needsMe ? 'warning' : statusTone({ kind: 'session', status: session.status });
        return (
          <Row
            key={session.id}
            tone={tone}
            highlight={needsMe}
            to={`/mentorships/${mentorship.id}`}
            label={`${formatDateTime(session.scheduled_at)} with ${other.name}${needsMe ? ', waiting for you to confirm' : ''}`}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-[15px] font-semibold">{formatDateTime(session.scheduled_at)}</span>
                <StatusBadge
                  kind="session"
                  status={session.status}
                  tone={tone}
                  className="px-2 py-1 text-xs"
                  label={proposed ? (mine ? `Waiting for ${otherFirst}` : 'Needs your OK') : 'Agreed'}
                />
              </span>
              <span className="truncate text-sm text-muted-foreground">
                With {other.name} · {session.duration_min} min · {inDays(session.scheduled_at)}
              </span>
            </span>
            {needsMe ? (
              <span className={cn(buttonVariants({ size: 'sm' }), 'shrink-0')} aria-hidden="true">
                Confirm
              </span>
            ) : (
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
          </Row>
        );
      })}
    </RowList>
  );
}
