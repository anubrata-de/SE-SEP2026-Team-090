import { Link } from 'react-router';
import { ChevronRight, TriangleAlert } from 'lucide-react';
import type { Mentorship } from '@/types';
import { PersonAvatar } from '@/components/PersonAvatar';
import { StatusBadge, statusTone } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { formatDay, timeAgo } from '@/utils/format';
import { MODE_SHORT } from '@/constants/labels';
import { toneEdge } from '@/constants/tone';
import { cn } from '@/utils/cn';

export function MentorshipRow({ mentorship, viewerId }: { mentorship: Mentorship; viewerId: number }) {
  const other = mentorship.student.id === viewerId ? mentorship.mentor : mentorship.student;
  return (
    <Link
      to={`/mentorships/${mentorship.id}`}
      className={cn(
        'flex items-center gap-3 rounded-xl border bg-card px-5 py-4 transition-colors hover:border-primary-border hover:bg-primary-soft/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        toneEdge(statusTone({ kind: 'mentorship', status: mentorship.status })),
      )}
    >
      <PersonAvatar name={other.name} />
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{other.name}</span>
          <StatusBadge kind="mentorship" status={mentorship.status} />
          {mentorship.is_stale && (
            <Badge variant="warning">
              <TriangleAlert aria-hidden="true" /> Quiet
            </Badge>
          )}
        </span>
        <span className="text-sm text-muted-foreground">
          {mentorship.decision.name} · {MODE_SHORT[mentorship.mode]} · since {formatDay(mentorship.started_at)}
        </span>
        <span className="text-sm text-muted-foreground">Last activity {timeAgo(mentorship.last_activity_at)}</span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
