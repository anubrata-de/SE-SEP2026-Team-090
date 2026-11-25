import { Link } from 'react-router';
import { Sparkles } from 'lucide-react';
import type { MentorCard as MentorCardData, MentorSuggestion } from '@/types';
import { PersonAvatar } from '@/components/PersonAvatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { formatDay } from '@/utils/format';
import { cn } from '@/utils/cn';

/** R5: full or paused mentors still show, with the reason they can't take requests. */
export function AvailabilityLine({ mentor }: { mentor: MentorCardData }) {
  if (mentor.availability === 'NOT_ACCEPTING') {
    return <span className="text-sm font-semibold text-subtle">Not accepting requests right now</span>;
  }
  if (mentor.availability === 'FULL') {
    return (
      <span className="text-sm font-semibold text-warning">
        Full right now · {mentor.places_used} of {mentor.capacity} places taken
      </span>
    );
  }
  const free = mentor.capacity - mentor.places_used;
  return (
    <span className="text-sm font-semibold text-success">
      {free} of {mentor.capacity} places free
    </span>
  );
}

function RelationshipLine({ mentor }: { mentor: MentorCardData }) {
  const rel = mentor.relationship;
  if (!rel) return null;
  if (rel.kind === 'PENDING_REQUEST') {
    return (
      <Link to="/student/requests" className="text-sm font-semibold text-primary hover:text-primary-hover">
        You already have a pending request
      </Link>
    );
  }
  if (rel.kind === 'MENTORSHIP') {
    return (
      <Link to={`/mentorships/${rel.mentorship_id}`} className="text-sm font-semibold text-primary hover:text-primary-hover">
        You have a mentorship together
      </Link>
    );
  }
  return <span className="text-sm text-muted-foreground">You can ask again from {formatDay(rel.until)}</span>;
}

export function MentorCard({ mentor, suggestion }: { mentor: MentorCardData | MentorSuggestion; suggestion?: boolean }) {
  const reasons = 'reasons' in mentor ? mentor.reasons : [];
  const first = mentor.name.split(' ')[0];
  const canAsk = mentor.availability === 'OPEN' && !mentor.relationship;
  return (
    <Card className={cn('flex h-full flex-col gap-3.5 p-5', suggestion && 'border-primary-border')}>
      <div className="flex items-center gap-3">
        <PersonAvatar name={mentor.name} size="lg" />
        <div className="flex min-w-0 flex-col">
          <Link
            to={`/mentors/${mentor.id}`}
            className="truncate text-base font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {mentor.name}
          </Link>
          <span className="text-sm text-muted-foreground">
            Graduated {mentor.graduation_year} · {mentor.current_role}, {mentor.organisation}
          </span>
        </div>
      </div>
      {suggestion && reasons.length > 0 ? (
        <div className="flex flex-col gap-1.5 rounded-lg bg-background px-3.5 py-3">
          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-primary-hover">
            <Sparkles className="size-3.5" aria-hidden="true" />
            Why we suggested {first}
          </span>
          <ul className="flex flex-col gap-1 text-sm text-subtle">
            {reasons.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {[...mentor.pathways, ...mentor.domains].slice(0, 4).map((t) => (
            <Badge key={t.id} variant="tag">
              {t.name}
            </Badge>
          ))}
        </div>
      )}
      <div className="mt-auto flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <AvailabilityLine mentor={mentor} />
          <RelationshipLine mentor={mentor} />
        </div>
        <Button asChild variant={suggestion && canAsk ? 'default' : 'outline'}>
          <Link to={`/mentors/${mentor.id}`} aria-label={`${suggestion && canAsk ? 'View and request' : 'View profile of'} ${mentor.name}`}>
            {suggestion && canAsk ? 'View and request' : 'View profile'}
          </Link>
        </Button>
      </div>
    </Card>
  );
}
