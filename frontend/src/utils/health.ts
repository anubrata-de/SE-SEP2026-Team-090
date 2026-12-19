import type { Tone } from '@/constants/tone';

/**
 * Where a number turns green or red on the admin insights page. The mock API
 * uses the same values to band mentors, so the legend, the cell colours and
 * the bands always agree. Students are banded by the Progress Index instead
 * (mocks/progress.ts). The backend bands them with the same values in
 * backend/app/modules/insights/constants.py; change both together.
 */
export const HEALTH = {
  /** Average rating out of 5. */
  rating: { good: 4.5, low: 3.5 },
  /** Share of requests a mentor answered before they expired. */
  replyRate: { good: 0.8, low: 0.5 },
  /** Share of agreed sessions that took place instead of being missed. */
  attendance: { good: 0.9, low: 0.75 },
  /** Platform-wide share of requests accepted. */
  acceptance: { good: 0.5, low: 0.3 },
  /** Platform-wide median days to reply. Lower is better. */
  replyDays: { good: 2, low: 4 },
  /** Fewer answered-or-expired requests, or held-or-missed sessions, than this is not enough to judge. */
  minEvidence: 2,
  /**
   * Students' Progress Index (mocks/progress.ts): 75+ is High, 50 to 74 Steady, under 50 Needs support, once
   * there are `minDue` due sessions, or at least one and a usable rating or `minWeeks` weeks of activity.
   */
  progress: { high: 75, steady: 50, minDue: 4, minWeeks: 4 },
  /**
   * How much each part counts. Feedback isn't a part: a student can only rate a session the mentor marked as held.
   * Initiative, the share of agreed sessions they proposed, counts little, as proposing less isn't a problem in itself.
   */
  progressWeights: { attendance: 0.36, rating: 0.27, engagement: 0.27, initiative: 0.1 },
} as const;

interface Band {
  good: number;
  low: number;
}

/** Green at or above `good`, red below `low`, amber in between. */
export function higherIsBetter(value: number, band: Band): Tone {
  if (value >= band.good) return 'success';
  if (value < band.low) return 'destructive';
  return 'warning';
}

/** Green at or below `good`, red above `low`, amber in between. */
export function lowerIsBetter(value: number, band: Band): Tone {
  if (value <= band.good) return 'success';
  if (value > band.low) return 'destructive';
  return 'warning';
}

export const HEALTH_LABEL: Record<Tone, string> = {
  success: 'On track',
  warning: 'Watch',
  destructive: 'Needs attention',
  default: '',
  neutral: '',
};

export const percent = (share: number) => `${Math.round(share * 100)}%`;
