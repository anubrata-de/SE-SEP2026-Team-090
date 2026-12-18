import type { DuplicateSignal } from '@/types';
import { termName } from './terms';

// Mirrors the backend's app/modules/tags/duplicates.py without the text model: the demo has no model, so
// only the spelling signals list a pair. The thresholds are the backend's (scripts/calibrate_tag_duplicates.py).
export const SPELLING_MIN = 0.85;
export const INITIALS_SCORE = 0.95;
export const SHORTENED_SCORE = 0.9;

const WORD = /[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+/g;
const SMALL_WORDS = new Set(['and', 'of', 'the', 'for', 'in', 'to']);

export interface Likeness {
  score: number;
  signal: DuplicateSignal;
}

/** Lower case without spaces and punctuation, keeping + and # so that C, C++ and C# stay apart. */
function letters(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9+#]/g, '');
}

function words(name: string): string[] {
  return (name.match(WORD) ?? []).map((word) => word.toLowerCase()).filter((word) => !SMALL_WORDS.has(word));
}

/** One name is the other's initials: "ML" and "Machine learning". Single letters don't count. */
export function initialsMatch(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  const initials = letters(short);
  const parts = words(long);
  return initials.length >= 2 && parts.length >= 2 && initials === parts.map((word) => word[0]).join('');
}

/** Each word of one name starts the same word of the other: "Sys design" and "System design". */
export function shortened(a: string, b: string): boolean {
  const x = a.toLowerCase().match(/[a-z0-9+#]+/g) ?? [];
  const y = b.toLowerCase().match(/[a-z0-9+#]+/g) ?? [];
  if (x.length !== y.length || x.join(' ') === y.join(' ')) return false;
  return x.every((p, i) => {
    const q = y[i] ?? '';
    return p === q || (Math.min(p.length, q.length) >= 2 && (p.startsWith(q) || q.startsWith(p)));
  });
}

/** 1 minus the edit distance over the longer name, ignoring case, spaces and punctuation. */
export function spelling(a: string, b: string): number {
  const x = letters(a);
  const y = letters(b);
  if (!x || !y) return 0;
  let previous = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const current = [i];
    for (let j = 1; j <= y.length; j++) {
      current.push(Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + (x[i - 1] === y[j - 1] ? 0 : 1)));
    }
    previous = current;
  }
  return 1 - previous[y.length]! / Math.max(x.length, y.length);
}

/** Why two tag names may be the same thing, or null. */
export function likeness(a: string, b: string): Likeness | null {
  if (termName(a).toLowerCase() === termName(b).toLowerCase()) return { score: 1, signal: 'SAME_TERM' };
  const found: Likeness[] = [];
  if (initialsMatch(a, b)) found.push({ score: INITIALS_SCORE, signal: 'INITIALS' });
  if (shortened(a, b)) found.push({ score: SHORTENED_SCORE, signal: 'SHORTENED' });
  const close = spelling(a, b);
  if (close >= SPELLING_MIN) found.push({ score: close, signal: 'SPELLING' });
  return found.reduce<Likeness | null>((best, next) => (best && best.score >= next.score ? best : next), null);
}
