import type { Tag, TagType } from '@/types';
import data from './relatedFields.json';

// Mirrors the backend's app/modules/discovery/semantics.py (US-10, D-18), where the rules are explained.
// relatedFields.json is an identical copy of its related_fields.json.

export const MATCH_WEIGHTS: Record<TagType, number> = { PATHWAY: 3, DOMAIN: 2, SKILL: 1 };

const pairKey = (a: string, b: string) => [a, b].sort().join('|');
const related = new Map((data.related as [string, string, number][]).map(([a, b, value]) => [pairKey(a, b), value]));
// Longest first, so "quantitative finance" is read as that and not as "finance".
const phrases = Object.entries(data.fields)
  .flatMap(([field, names]) => names.map((phrase) => ({ phrase, field })))
  .sort((a, b) => b.phrase.length - a.phrase.length);

/** The fields a tag name or job title mentions, as whole words. */
export function fieldsOf(term: string): Set<string> {
  let text = ` ${term.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
  const found = new Set<string>();
  for (const { phrase, field } of phrases) {
    if (!text.includes(` ${phrase} `)) continue;
    found.add(field);
    text = text.split(` ${phrase} `).join(' | ');
  }
  return found;
}

/** From 0 (nothing we know connects them) to 1 (the same term). */
export function closeness(a: string, b: string): number {
  if (a.toLowerCase() === b.toLowerCase()) return 1;
  const theirs = [...fieldsOf(b)];
  return Math.max(0, ...[...fieldsOf(a)].flatMap((x) => theirs.map((y) => (x === y ? data.same_field : (related.get(pairKey(x, y)) ?? 0)))));
}

interface Term {
  name: string;
  weight: number;
}

/** Pairs each term with at most one on the other side, closest first. */
function pairUp(mine: Term[], theirs: Term[]): { total: number; pairs: [string, string][] } {
  const options = mine
    .flatMap((a, i) => theirs.map((b, j) => ({ i, j, value: Math.sqrt(a.weight * b.weight) * closeness(a.name, b.name) })))
    .filter((o) => o.value > 0)
    .sort((a, b) => b.value - a.value || a.i - b.i || a.j - b.j);
  const usedMine = new Set<number>();
  const usedTheirs = new Set<number>();
  let total = 0;
  const pairs: [string, string][] = [];
  for (const { i, j, value } of options) {
    if (usedMine.has(i) || usedTheirs.has(j)) continue;
    usedMine.add(i);
    usedTheirs.add(j);
    total += value;
    pairs.push([mine[i]!.name, theirs[j]!.name]);
  }
  return { total, pairs };
}

const weightOf = (tags: Tag[]) => tags.reduce((sum, tag) => sum + MATCH_WEIGHTS[tag.type], 0);

/** Weighted cosine similarity, squared, in which a related pair counts for part of a shared tag. */
export function similarity(studentTags: Tag[], mentorTags: Tag[], mentorRole: string): { rank: number; related: [string, string][] } {
  const mentorIds = new Set(mentorTags.map((tag) => tag.id));
  const sharedTags = studentTags.filter((tag) => mentorIds.has(tag.id));
  const shared = new Set(sharedTags.map((tag) => tag.id));
  const unshared = (tags: Tag[]): Term[] =>
    tags
      .filter((tag) => !shared.has(tag.id) && tag.type !== 'PATHWAY')
      .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id)
      .map((tag) => ({ name: tag.name, weight: MATCH_WEIGHTS[tag.type] }));
  const mine = unshared(studentTags);
  const theirs = unshared(mentorTags);

  const score = (extra: Term[]): { rank: number; related: [string, string][] } => {
    const weights = weightOf(studentTags) * (weightOf(mentorTags) + extra.reduce((sum, term) => sum + term.weight, 0));
    if (!weights) return { rank: 0, related: [] };
    const { total, pairs } = pairUp(mine, [...theirs, ...extra]);
    return { rank: Number(((weightOf(sharedTags) + total) ** 2 / weights).toFixed(9)), related: pairs };
  };
  // The job title counts as one more interest, but only when that helps.
  const withoutRole = score([]);
  const withRole = score([{ name: mentorRole, weight: MATCH_WEIGHTS.DOMAIN }]);
  return withRole.rank > withoutRole.rank ? withRole : withoutRole;
}

export const relatedReason = ([mine, theirs]: [string, string]): string =>
  mine.toLowerCase() === theirs.toLowerCase() ? `Related: ${mine}` : `Related: ${mine} and ${theirs}`;
