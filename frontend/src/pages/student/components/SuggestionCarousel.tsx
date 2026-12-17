import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MentorCard } from '@/pages/student/components/MentorCard';
import { Button } from '@/components/ui/button';
import { SUGGESTION_TIER } from '@/constants/labels';
import { TONE } from '@/constants/tone';
import type { MentorSuggestion, SuggestionTier } from '@/types';

const TIERS: SuggestionTier[] = ['STRONG', 'RELATED'];

/** Which colour is which tier, with how many of each there are. */
function TierKey({ mentors }: { mentors: MentorSuggestion[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Suggestion tiers">
      {TIERS.map((tier) => {
        const count = mentors.filter((m) => m.tier === tier).length;
        if (!count) return null;
        const { label, tone, hint } = SUGGESTION_TIER[tier];
        return (
          <li key={tier} className="flex items-center gap-1.5" title={hint}>
            <span className={`size-2.5 rounded-full ${TONE[tone].dot}`} aria-hidden="true" />
            <span className={`font-semibold ${TONE[tone].text}`}>{label}</span>
            <span>· {count}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Suggested mentors in one row that scrolls sideways: three cards at a time on a wide screen, two on a
 * tablet, one and a bit on a phone (so it's clear there are more). Strong matches come first.
 */
export function SuggestionCarousel({ mentors }: { mentors: MentorSuggestion[] }) {
  const track = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: true });

  const update = useCallback(() => {
    const el = track.current;
    if (!el) return;
    setEdges({ start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    const el = track.current;
    update();
    el?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      el?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [update, mentors]);

  // Most of a screenful at a time, so the card at the edge stays in view as the next one starts.
  const move = (direction: 1 | -1) => {
    const el = track.current;
    el?.scrollBy?.({ left: direction * el.clientWidth * 0.9, behavior: 'smooth' });
  };

  return (
    <div role="region" aria-roledescription="carousel" aria-label="Suggested mentors" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TierKey mentors={mentors} />
        <div className="ml-auto flex gap-2">
          <Button variant="outline" size="icon" className="size-9" aria-label="Previous mentors" disabled={edges.start} onClick={() => move(-1)}>
            <ChevronLeft />
          </Button>
          <Button variant="outline" size="icon" className="size-9" aria-label="Next mentors" disabled={edges.end} onClick={() => move(1)}>
            <ChevronRight />
          </Button>
        </div>
      </div>
      {/* Padding inside the scrolling row keeps the cards' soft shadows from being cut off. No scrollbar: the
          buttons, a trackpad or a swipe move it. */}
      <ul
        ref={track}
        className="-mx-2 flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth px-2 pb-3 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {mentors.map((mentor, i) => (
          <li
            key={mentor.id}
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${mentors.length}: ${mentor.name}, ${SUGGESTION_TIER[mentor.tier].label.toLowerCase()}`}
            className="w-[85%] shrink-0 snap-start sm:w-[calc((100%-0.75rem)/2)] lg:w-[calc((100%-1.5rem)/3)]"
          >
            <MentorCard mentor={mentor} suggestion />
          </li>
        ))}
      </ul>
    </div>
  );
}
