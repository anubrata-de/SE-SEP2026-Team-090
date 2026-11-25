import type { CareerEntry } from '@/types';

/** At most this many steps on a career path (the API refuses more). */
export const CAREER_MAX_ENTRIES = 8;
/** The earliest start year the form offers and the API accepts. */
export const CAREER_EARLIEST_YEAR = 2015;

/** Newest first, as on LinkedIn: current entries, then by end year, then by start year. */
export function sortCareer(entries: CareerEntry[]): CareerEntry[] {
  const end = (e: CareerEntry) => e.end_year ?? Number.POSITIVE_INFINITY;
  return [...entries].sort((a, b) => end(b) - end(a) || b.start_year - a.start_year);
}
