import type { PerformanceBand, ProgressFlag, Trend } from '@/types';
import { HEALTH } from '@/utils/health';

/**
 * The Progress Index, the same as backend/app/modules/insights/progress.py (PROGRESS-TRACKING.md).
 * Counts and dates only, never what anyone wrote (D-12), and no sign-ins (D-16).
 * tests/fixtures/progress-cases.json holds cases both sides check.
 */

const WILSON_Z = 1.645;
const RATING_PRIOR_WEIGHT = 3;
export const RATING_PRIOR_FALLBACK = 4.0;
const ACTIVITY_SESSION = 3;
const ACTIVITY_MESSAGE = 1;
const ACTIVITY_FEEDBACK = 2;
const ACTIVITY_MESSAGE_CAP = 10;
const EWMA_ALPHA = 0.3;
const BASELINE_WEEKS = 8;
export const ENGAGEMENT_MIN_WEEKS = HEALTH.progress.minWeeks;
const ENGAGEMENT_LOW = 0.5;
const TREND_WEEKS = 4;
const TREND_CHANGE = 0.15;
const CUSUM_SLACK = 0.5;
const CUSUM_LIMIT = 4.0;
const CUSUM_MIN_SD = 0.5;
const OVERDUE_PRIOR_SESSIONS = 2;
const OVERDUE_PRIOR_DAYS = 28;
const OVERDUE_CHANCE = 0.05;
export const MIN_DUE_SESSIONS = HEALTH.progress.minDue;
const ATTENDANCE_CONCERN_BELOW = 0.5;
const RATING_CONCERN_BELOW = 3.5;
// Feedback isn't a part: a student can only rate a session the mentor marked as held. Initiative, the share of agreed
// sessions the student proposed, has a small weight, as proposing less isn't a problem in itself.
export const PROGRESS_WEIGHTS = { attendance: 0.36, rating: 0.27, engagement: 0.27, initiative: 0.1 } as const;
export const PROGRESS_HIGH = HEALTH.progress.high;
export const PROGRESS_STEADY = HEALTH.progress.steady;

type Part = keyof typeof PROGRESS_WEIGHTS;

export function wilsonLowerBound(successes: number, trials: number, z = WILSON_Z): number | null {
  if (trials <= 0) return null;
  const p = successes / trials;
  const z2 = z * z;
  const centre = p + z2 / (2 * trials);
  const spread = z * Math.sqrt((p * (1 - p)) / trials + z2 / (4 * trials * trials));
  return Math.max(0, (centre - spread) / (1 + z2 / trials));
}

/** The middle of the Wilson interval: the rate pulled towards a half, less so with more trials. */
export function wilsonCentre(successes: number, trials: number, z = WILSON_Z): number | null {
  if (trials <= 0) return null;
  const z2 = z * z;
  return (successes / trials + z2 / (2 * trials)) / (1 + z2 / trials);
}

export function bayesianAverage(ratings: number[], priorMean: number, priorWeight = RATING_PRIOR_WEIGHT): number {
  return (priorWeight * priorMean + ratings.reduce((a, b) => a + b, 0)) / (priorWeight + ratings.length);
}

export function weeklyActivity(sessionsCompleted: number, messagesSent: number, feedbackGiven: number): number {
  return ACTIVITY_SESSION * sessionsCompleted + ACTIVITY_MESSAGE * Math.min(messagesSent, ACTIVITY_MESSAGE_CAP) + ACTIVITY_FEEDBACK * feedbackGiven;
}

export function ewma(values: number[], alpha = EWMA_ALPHA): number[] {
  const smoothed: number[] = [];
  for (const value of values) smoothed.push(smoothed.length ? alpha * value + (1 - alpha) * smoothed[smoothed.length - 1]! : value);
  return smoothed;
}

/** The mean and sample standard deviation of the first 8 weeks (all of them, if fewer). */
export function baseline(weeks: number[]): { mean: number; sd: number } {
  const first = weeks.slice(0, BASELINE_WEEKS);
  const mean = first.reduce((a, b) => a + b, 0) / first.length;
  const variance = first.length > 1 ? first.reduce((sum, week) => sum + (week - mean) ** 2, 0) / (first.length - 1) : 0;
  return { mean, sd: Math.sqrt(variance) };
}

export function cusum(values: number[], mean: number, sd: number): { sums: number[]; limit: number } {
  const floored = Math.max(sd, CUSUM_MIN_SD);
  const slack = CUSUM_SLACK * floored;
  const sums: number[] = [];
  for (const value of values) sums.push(Math.max(0, (sums.length ? sums[sums.length - 1]! : 0) + mean - value - slack));
  return { sums, limit: CUSUM_LIMIT * floored };
}

export const sessionRate = (sessions: number, days: number) => (sessions + OVERDUE_PRIOR_SESSIONS) / (days + OVERDUE_PRIOR_DAYS);
export const gapChance = (rate: number, days: number) => Math.exp(-rate * days);

export function trend(smoothed: number[]): Trend | null {
  if (smoothed.length <= TREND_WEEKS) return null;
  const now = smoothed[smoothed.length - 1]!;
  const before = smoothed[smoothed.length - 1 - TREND_WEEKS]!;
  if (before === 0) return now > 0 ? 'UP' : 'FLAT';
  const change = (now - before) / before;
  return change > TREND_CHANGE ? 'UP' : change < -TREND_CHANGE ? 'DOWN' : 'FLAT';
}

export function combine(parts: Record<Part, number | null>): number | null {
  const known = (Object.keys(parts) as Part[]).filter((name) => parts[name] !== null);
  if (!known.length) return null;
  const total = known.reduce((sum, name) => sum + PROGRESS_WEIGHTS[name], 0);
  const score = (100 * known.reduce((sum, name) => sum + PROGRESS_WEIGHTS[name] * (parts[name] as number), 0)) / total;
  // Halves round up. Rounding to 6 places first keeps 66.4999… (floating point for 66.5) from rounding down.
  return Math.floor(Number(score.toFixed(6)) + 0.5);
}

export function band(index: number | null, flags: ProgressFlag[], judged = true): PerformanceBand {
  if (flags.length) return 'LOW';
  if (index === null || !judged) return 'NEW';
  return index >= PROGRESS_HIGH ? 'HIGH' : index >= PROGRESS_STEADY ? 'STEADY' : 'LOW';
}

export interface Overdue {
  sessions: number;
  active_days: number;
  days_since: number;
}

export interface Evidence {
  /** Agreed sessions the mentor marked as held... */
  completed: number;
  /** ...and as missed by the student, or by both. A session only the mentor missed isn't counted. */
  missed: number;
  ratings: number[];
  /** Activity in each complete week since their first mentorship began, oldest first. */
  weeks: number[];
  /** In an ACTIVE mentorship, so a drop or a gap can be flagged. */
  active: boolean;
  /** Null when not in an ACTIVE mentorship, or a session is already booked. */
  overdue?: Overdue | null;
  /** Sessions both sides agreed to (D-13), whatever happened to them... */
  agreed: number;
  /** ...and how many of those the student proposed. */
  proposed: number;
}

export interface Platform {
  rating_mean: number;
  activity_median: number;
  rating_min_count: number;
}

export interface Progress {
  index: number | null;
  band: PerformanceBand;
  trend: Trend | null;
  flags: ProgressFlag[];
  reasons: string[];
  attendance: number | null;
  rating: number | null;
  engagement: number | null;
  initiative: number | null;
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
/** Halves round up, as the backend's one_decimal does. */
const oneDecimal = (value: number) => Math.floor(value * 10 + 0.5) / 10;

const TREND_REASON: Record<Trend, string> = {
  UP: 'More active than a month ago',
  FLAT: 'About as active as a month ago',
  DOWN: 'Less active than a month ago',
};

export function assess(evidence: Evidence, platform: Platform): Progress {
  const due = evidence.completed + evidence.missed;
  const attendance = wilsonCentre(evidence.completed, due);
  const initiative = wilsonCentre(evidence.proposed, evidence.agreed);
  // The concern uses the lower bound: only attendance that's surely low is flagged.
  const attendanceFloor = wilsonLowerBound(evidence.completed, due);

  const rated = evidence.ratings.length >= platform.rating_min_count; // D-07
  const bayes = rated ? bayesianAverage(evidence.ratings, platform.rating_mean) : null;
  const rating = bayes !== null ? (bayes - 1) / 4 : null;

  const weeks = evidence.weeks;
  const smoothed = ewma(weeks);
  let engagement: number | null = null;
  let dropping = false;
  if (weeks.length >= ENGAGEMENT_MIN_WEEKS) {
    const own = baseline(weeks);
    const expected = Math.max(own.mean, platform.activity_median);
    engagement = expected > 0 ? Math.min(1, smoothed[smoothed.length - 1]! / expected) : null;
    if (weeks.length > BASELINE_WEEKS && evidence.active) {
      const { sums, limit } = cusum(weeks.slice(BASELINE_WEEKS), own.mean, own.sd);
      dropping = sums[sums.length - 1]! > limit && weeks[weeks.length - 1]! < own.mean;
    }
  }
  const direction = trend(smoothed);

  const flags: ProgressFlag[] = [];
  const first: string[] = [];
  const overdue = evidence.overdue;
  if (overdue && evidence.active) {
    const rate = sessionRate(overdue.sessions, overdue.active_days);
    if (gapChance(rate, overdue.days_since) < OVERDUE_CHANCE) {
      flags.push('OVERDUE_SESSION');
      first.push(`No session for ${Math.floor(overdue.days_since)} days, long for them (usually one every ${Math.round(1 / rate)} days)`);
    }
  }
  if (dropping) {
    flags.push('ACTIVITY_DROPPING');
    first.push('Less active than their usual for several weeks');
  }

  const attended = due ? `Attended ${evidence.completed} of ${count(due, 'agreed session')}` : 'No agreed sessions due yet';
  if (attendanceFloor !== null && due >= MIN_DUE_SESSIONS && attendanceFloor < ATTENDANCE_CONCERN_BELOW) {
    flags.push('ATTENDANCE_CONCERN');
    first.push(attended);
  }
  let ratingReason: string;
  if (rated) {
    const average = evidence.ratings.reduce((a, b) => a + b, 0) / evidence.ratings.length;
    ratingReason = `Mentors rate them ${oneDecimal(average).toFixed(1)} on average (${count(evidence.ratings.length, 'rating')})`;
  } else if (evidence.ratings.length) {
    ratingReason = `${count(evidence.ratings.length, 'mentor rating')} so far, too few to count`;
  } else {
    ratingReason = 'No mentor ratings yet';
  }
  if (bayes !== null && bayes < RATING_CONCERN_BELOW) {
    flags.push('RATING_CONCERN');
    first.push(ratingReason);
  }

  const rest = [attended, ratingReason];
  if (engagement !== null && engagement < ENGAGEMENT_LOW) rest.unshift('Little activity in recent weeks');
  if (evidence.agreed) rest.push(`Proposed ${evidence.proposed} of ${count(evidence.agreed, 'agreed session')}`);
  if (direction) rest.push(TREND_REASON[direction]);

  const index = combine({ attendance, rating, engagement, initiative });
  const judged = due >= MIN_DUE_SESSIONS || rating !== null || engagement !== null;
  return {
    index,
    band: band(index, flags, judged),
    trend: direction,
    flags,
    reasons: [...first, ...rest.filter((reason) => !first.includes(reason))],
    attendance,
    rating,
    engagement,
    initiative,
  };
}
