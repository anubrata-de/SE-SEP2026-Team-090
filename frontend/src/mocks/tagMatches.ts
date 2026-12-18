import type { Tag, TermMatches } from '@/types';
import type { Db } from './db';
import { likeness } from './tagDuplicates';
import { termName } from './terms';

// Mirrors the backend's tags.service term_matches without the text model (frontend/src/mocks has none).
export const TERM_MATCH_LIMIT = 6;

/** Whether a normalized term can be a tag: 2 to 40 characters with a letter or number. */
export function validTerm(name: string): boolean {
  return [...name].length >= 2 && [...name].length <= 40 && /[\p{L}\p{N}]/u.test(name) && !/\p{C}/u.test(name);
}

/** The active tag for a normalized term, if any, and whether the term was retired instead. A merged term leads
 * to the tag it was merged into. */
export function knownTerm(d: Db, type: Tag['type'], name: string): { tag: Tag | null; retired: boolean } {
  const matches = d.tags
    .filter((tag) => tag.type === type && termName(tag.name) === name)
    .sort((a, b) => Number(b.active) - Number(a.active) || a.id - b.id);
  const first = matches[0];
  if (!first) return { tag: null, retired: false };
  if (first.active) return { tag: first, retired: false };
  const merge = d.tag_merges.find((m) => m.tag_id === first.id);
  const kept = merge ? d.tags.find((tag) => tag.id === merge.into_tag_id) : undefined;
  return kept?.active ? { tag: kept, retired: false } : { tag: null, retired: true };
}

/** Existing tags for what a student is typing, best first, and the term adding the text would save. */
export function termMatches(d: Db, type: Tag['type'], raw: string): TermMatches {
  const typed = raw.trim().split(/\s+/).filter(Boolean).join(' ');
  if (!typed) return { term: null, can_add: false, suggestions: [] };
  const name = termName(typed);
  const valid = validTerm(name);
  const { tag: known, retired } = valid ? knownTerm(d, type, name) : { tag: null, retired: false };
  const start = typed.toLowerCase();
  const term = name.toLowerCase();

  const ranked: { tier: number; score: number; tag: Tag }[] = [];
  for (const tag of d.tags.filter((t) => t.active && t.type === type)) {
    const lower = tag.name.toLowerCase();
    if (known && tag.id === known.id) ranked.push({ tier: 0, score: 1, tag });
    else if (lower.startsWith(start) || lower.startsWith(term)) ranked.push({ tier: 1, score: 1, tag });
    else if (lower.split(/[^a-z0-9+#]+/).some((word) => word.startsWith(start))) ranked.push({ tier: 2, score: 1, tag });
    else {
      const alike = likeness(typed, tag.name);
      if (alike) ranked.push({ tier: 3, score: alike.score, tag });
    }
  }
  ranked.sort(
    (a, b) =>
      a.tier - b.tier ||
      b.score - a.score ||
      a.tag.name.length - b.tag.name.length ||
      a.tag.name.toLowerCase().localeCompare(b.tag.name.toLowerCase()),
  );
  return {
    term: valid ? name : null,
    can_add: valid && !known && !retired,
    suggestions: ranked.slice(0, TERM_MATCH_LIMIT).map(({ tag }) => tag),
  };
}
