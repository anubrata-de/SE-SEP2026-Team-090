import { Link } from 'react-router';
import { Sparkles } from 'lucide-react';
import type { MentorCard as MentorCardData, MentorSuggestion } from '@/types';
import { PersonAvatar } from '@/components/PersonAvatar';
import { statusTone } from '@/components/StatusBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { SUGGESTION_TIER } from '@/constants/labels';
import { toneEdge } from '@/constants/tone';
import { formatDay } from '@/utils/format';
import { cn } from '@/utils/cn';

/**
 * R5: full or paused mentors still show, with the reason they can't take requests. Students see only
 * whether a mentor is available, never how many places a mentor has or has used.
 */
export function AvailabilityLine({ mentor }: { mentor: MentorCardData }) {
  if (mentor.availability === 'NOT_ACCEPTING') {
    return <span className="text-sm font-semibold text-subtle">Not accepting requests right now</span>;
  }
  if (mentor.availability === 'FULL') {
    return <span className="text-sm font-semibold text-warning">Full right now</span>;
  }
  return <span className="text-sm font-semibold text-success">Available</span>;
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
  // A suggestion's edge shows its tier (every suggested mentor is open); other cards show availability.
  const tier = suggestion && 'tier' in mentor ? SUGGESTION_TIER[mentor.tier] : null;
  const tone = tier ? tier.tone : statusTone({ kind: 'availability', status: mentor.availability });
  return (
    <Card className={cn('flex h-full flex-col gap-3 rounded-2xl border border-button-edge/40 py-3.5 pl-5 pr-4 shadow-neu-sm', toneEdge(tone))}>
      <div className="flex items-center gap-3">
        <PersonAvatar name={mentor.name} />
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="flex items-baseline gap-2">
            <Link
              to={`/mentors/${mentor.id}`}
              className="truncate font-semibold hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {mentor.name}
            </Link>
            <span className="ml-auto shrink-0 text-xs text-muted-foreground">Graduated {mentor.graduation_year}</span>
          </span>
          <span className="truncate text-sm text-muted-foreground" title={`${mentor.current_role}, ${mentor.organisation}`}>
            {mentor.current_role}, {mentor.organisation}
          </span>
        </div>
      </div>
      {tier && (
        <Badge variant={tier.tone} className="w-fit px-2 py-1 text-xs" title={tier.hint}>
          {tier.label}
        </Badge>
      )}
      {suggestion && reasons.length > 0 ? (
        <div className="text-[13px] leading-snug text-subtle">
          <span className="flex items-center gap-1.5 font-semibold text-primary-hover">
            <Sparkles className="size-3.5" aria-hidden="true" />
            Why we suggested {first}
          </span>
          {reasons.join(' · ')}
        </div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {[...mentor.pathways, ...mentor.domains].slice(0, 4).map((t) => (
            <Badge key={t.id} variant="tag" className="px-2.5 py-1 text-xs">
              {t.name}
            </Badge>
          ))}
        </div>
      )}
      <div className="mt-auto flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <AvailabilityLine mentor={mentor} />
          <RelationshipLine mentor={mentor} />
        </div>
        <Button asChild size="sm" variant={suggestion && canAsk ? 'default' : 'outline'} className="shrink-0">
          <Link to={`/mentors/${mentor.id}`} aria-label={`${suggestion && canAsk ? 'View and request' : 'View profile of'} ${mentor.name}`}>
            {suggestion && canAsk ? 'View and request' : 'View profile'}
          </Link>
        </Button>
      </div>
    </Card>
  );
}
