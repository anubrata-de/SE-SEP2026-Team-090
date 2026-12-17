import { Info } from 'lucide-react';

/**
 * Why the tags section matters, beside the tag pickers: tags are what matching runs on (US-10, D-18),
 * with the same weights the backend uses in discovery/service.py.
 */
export const WHY_TAGS = {
  STUDENT:
    'Tags decide which mentors we suggest. A shared pathway counts 3 points, an interest 2 and a skill 1, and closely related fields count for part of a point, so choose the ones that describe what you want help with.',
  MENTOR:
    "Tags decide which students find you and how high you're suggested. A shared pathway counts 3 points, an interest 2 and a skill 1, so choose the ones you can genuinely help with.",
} as const;

export type TagsWho = keyof typeof WHY_TAGS;

export function TagsWhy({ who }: { who: TagsWho }) {
  return (
    <p className="flex gap-2 text-sm text-subtle">
      <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
      {WHY_TAGS[who]}
    </p>
  );
}
