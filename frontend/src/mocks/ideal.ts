/**
 * How close a mentee is to the ideal, as backend/app/modules/insights/service.py ideal_mentee() works it out.
 * The ideal mentee attends every agreed session, is rated 5/5 by mentors, rates every completed session and keeps
 * going for at least IDEAL_SESSIONS sessions. Each measure counts once it has happened.
 */

export const IDEAL_SESSIONS = 3;
export const IDEAL_RATING = 5;
const WEIGHTS = { attendance: 40, rating: 30, feedback: 20, sessions: 10 } as const;
const GAPS_MAX = 2;

export const IDEAL_MENTEE = [
  'Attends every agreed session (100% attendance)',
  `Mentors rate their sessions ${IDEAL_RATING} out of ${IDEAL_RATING}`,
  'Gives feedback on every completed session',
  `Keeps going for at least ${IDEAL_SESSIONS} completed sessions`,
];

export function idealMentee(
  completed: number,
  missed: number,
  average: number | null,
  rated: number,
): { ideal_score: number | null; ideal_gaps: string[] } {
  if (completed + missed === 0) return { ideal_score: null, ideal_gaps: [] };
  const parts: [keyof typeof WEIGHTS, number, string][] = [
    ['attendance', completed / (completed + missed), `Attended ${completed} of ${completed + missed} agreed sessions`],
    [
      'sessions',
      Math.min(1, completed / IDEAL_SESSIONS),
      `${completed} completed session${completed === 1 ? '' : 's'} (ideal ${IDEAL_SESSIONS} or more)`,
    ],
  ];
  if (average !== null) parts.push(['rating', average / IDEAL_RATING, `Mentors rate them ${average.toFixed(1)} (ideal ${IDEAL_RATING})`]);
  if (completed) parts.push(['feedback', Math.min(1, rated / completed), `Gave feedback on ${rated} of ${completed} completed sessions`]);
  const weight = parts.reduce((sum, [key]) => sum + WEIGHTS[key], 0);
  const score = Math.round((100 * parts.reduce((sum, [key, share]) => sum + WEIGHTS[key] * share, 0)) / weight);
  // Python's dict order: attendance, sessions, rating, feedback; the sort is stable, as Python's is.
  const gaps = parts
    .filter(([, share]) => share < 1)
    .sort((a, b) => WEIGHTS[b[0]] * (1 - b[1]) - WEIGHTS[a[0]] * (1 - a[1]))
    .slice(0, GAPS_MAX)
    .map(([, , text]) => text);
  return { ideal_score: score, ideal_gaps: gaps };
}
