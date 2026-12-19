import { Check, Sparkles } from 'lucide-react';
import { PersonAvatar } from '@/components/PersonAvatar';
import { Skeleton } from '@/components/ui/skeleton';
import type { ReferralSuggestion } from '@/types';

/**
 * The mentors who fit this student's question best, each with why. Picking one chooses them as the referral;
 * picking them again clears it. Shows nothing when no one fits, since the full list is right below.
 */
export function ReferralSuggestions({
  student,
  mentors,
  loading,
  selected,
  onSelect,
}: {
  student: string;
  mentors: ReferralSuggestion[];
  loading: boolean;
  selected: number | null;
  onSelect: (id: number | null) => void;
}) {
  if (!loading && !mentors.length) return null;
  return (
    <div role="group" aria-labelledby="smart-suggestions" aria-busy={loading} className="flex flex-col gap-2">
      <div className="flex flex-col gap-0.5">
        <span id="smart-suggestions" className="flex items-center gap-1.5 text-sm font-semibold">
          <Sparkles className="size-4 text-primary" aria-hidden="true" /> Smart suggestions
        </span>
        <span className="text-sm text-muted-foreground">Open mentors who best fit {student}'s question and interests.</span>
      </div>
      {loading ? (
        <Skeleton className="h-16 w-full" />
      ) : (
        mentors.map((m) => {
          const picked = m.id === selected;
          return (
            <button
              key={m.id}
              type="button"
              aria-pressed={picked}
              onClick={() => onSelect(picked ? null : m.id)}
              className={`flex items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                picked ? 'border-primary bg-primary/5' : 'hover:border-primary/50'
              }`}
            >
              <PersonAvatar name={m.name} size="sm" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-semibold">{m.name}</span>
                <span className="text-sm text-muted-foreground">
                  {m.current_role} · {m.organisation}
                </span>
                <span className="text-sm">{m.reasons.join(' · ')}</span>
              </span>
              {picked && <Check className="mt-1 size-4 shrink-0 text-primary" aria-hidden="true" />}
            </button>
          );
        })
      )}
    </div>
  );
}
