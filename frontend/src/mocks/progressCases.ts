import type { MentorshipStatus } from '@/types';

/**
 * Demo students who each show one edge case of the Progress Index, so every rule, flag and band can be seen on the
 * admin insights page. docs/PROGRESS-INDEX.md lists them with the result each one gives, and
 * tests/mocks/progressCases.test.ts checks it. Their mentors are hidden from search, so finding a mentor isn't affected.
 *
 * Times are whole weeks ago, so every event falls in its own complete week whatever day the demo starts on.
 */

/** What became of an agreed session. The first five are the only ones that count as due, MENTOR aside. */
export type Outcome =
  | 'HELD'
  | 'STUDENT' // Missed by the student...
  | 'BOTH'
  | 'UNASKED' // ...or marked missed before anyone was asked who missed it
  | 'MENTOR' // Missed by the mentor only
  | 'CANCELLED' // Agreed, then cancelled
  | 'UNMARKED' // Its time has passed and the mentor hasn't said whether it happened
  | 'BOOKED'; // Agreed, and still to come

export interface CaseSession {
  /** Weeks ago. A BOOKED one is three days from now instead. */
  week: number;
  outcome: Outcome;
  by: 'student' | 'mentor';
  /** The mentor's rating of the student. */
  rating?: number;
  /** The student's rating of the session. */
  given?: number;
}

export interface CaseMentorship {
  mentor: number;
  status: Extract<MentorshipStatus, 'ACTIVE' | 'PAUSED' | 'COMPLETED'>;
  /** Weeks ago. */
  start: number;
  end?: number;
  sessions: CaseSession[];
  /** Messages the student sent in each complete week, from the one it started in. */
  messages: number[];
}

export interface ProgressCase {
  name: string;
  mentorships: CaseMentorship[];
}

export const CASE_MENTORS = [
  { name: 'Harish Nambiar', year: 2022, role: 'Data engineer', org: 'Payments company', tags: ['Job', 'Data science', 'SQL'] },
  { name: 'Latika Sood', year: 2021, role: 'Product analyst', org: 'Travel company', tags: ['Job', 'Analytics', 'SQL'] },
  { name: 'Neeraj Tiwari', year: 2022, role: 'Software engineer', org: 'Cloud company', tags: ['Job', 'Software engineering', 'Python'] },
  { name: 'Farah Siddiqui', year: 2023, role: 'PhD Statistics student', org: 'University in the Netherlands', tags: ['Higher studies', 'Research', 'Statistics'] },
  { name: 'Joel Mathews', year: 2021, role: 'Risk analyst', org: 'Bank', tags: ['Job', 'Finance', 'Statistics'] },
];

type Extra = Pick<CaseSession, 'rating' | 'given'>;
const session = (week: number, outcome: Outcome, by: CaseSession['by'], extra: Extra = {}): CaseSession => ({ week, outcome, by, ...extra });
/** Held in each of these weeks, proposed by the student and the mentor in turn, the student first. */
const held = (weeks: number[], ratings: number[] = [], given?: number) =>
  weeks.map((week, i) => session(week, 'HELD', i % 2 ? 'mentor' : 'student', { rating: ratings[i], given }));
const weeks = (count: number, messages: number) => Array.from({ length: count }, () => messages);

const active = (mentor: number, start: number, sessions: CaseSession[], messages: number[]): CaseMentorship => ({
  mentor, status: 'ACTIVE', start, sessions, messages,
});
const only = (name: string, mentorship: CaseMentorship): ProgressCase => ({ name, mentorships: [mentorship] });

// A session every other week and two messages a week: the usual of the three students below whose activity changes.
const USUAL = weeks(8, 2);
// Six weekly sessions, then none for seven weeks while they keep writing, so only the gap stands out.
const gap = () => held([13, 12, 11, 10, 9, 8]);
const GAP_MESSAGES = [...weeks(6, 2), ...weeks(7, 6)];

export const PROGRESS_CASES: ProgressCase[] = [
  // ---- Attendance
  only('Devansh Rawat', active(0, 12, held([11, 9, 7, 5, 3, 1], [5, 5, 4, 5, 5, 5], 5), weeks(12, 2))),
  only('Ira Menon', active(0, 10, [...held([9, 6, 3, 1], [5, 4, 5]), session(7, 'MENTOR', 'student'), session(4, 'MENTOR', 'mentor'), session(2, 'MENTOR', 'student')], weeks(10, 2))),
  only('Zubin Irani', active(0, 8, [...held([7, 5, 3]), session(1, 'BOTH', 'mentor')], weeks(8, 2))),
  only('Charu Bisht', active(0, 9, [...held([8]), session(6, 'STUDENT', 'mentor'), session(4, 'STUDENT', 'mentor'), session(2, 'STUDENT', 'student')], weeks(9, 2))),
  only('Ojas Kulkarni', active(0, 10, [...held([9, 7, 5, 1]), session(3, 'STUDENT', 'mentor')], weeks(10, 2))),
  only('Mira Joseph', active(1, 14, [...held([13, 11, 9, 5, 3, 1]), session(7, 'UNASKED', 'mentor')], weeks(14, 2))),
  // Cancelled and unmarked sessions aren't due, but were agreed, so they count for initiative.
  only('Hriday Kohli', active(1, 6, [...held([5]), session(4, 'CANCELLED', 'student'), session(3, 'CANCELLED', 'student'), session(1, 'UNMARKED', 'mentor')], weeks(6, 2))),

  // ---- Mentors' ratings
  only('Parth Solanki', active(1, 8, held([7, 5, 3, 1], [2, 3, 2, 3]), weeks(8, 2))),
  only('Tara Wadhwa', active(1, 6, held([5, 4, 3, 1], [1, 2]), weeks(6, 2))),

  // ---- Weekly activity
  only('Advait Deshmukh', active(1, 13, held([13, 11, 9, 7]), [...USUAL, 1, 0, 0, 0, 0])),
  only('Nitya Bhandari', active(2, 15, held([15, 13, 11, 9, 1]), [...USUAL, 0, 0, 0, 0, 0, 5, 3])),
  only('Jatin Anand', active(2, 11, held([11, 9, 7, 5, 3]), [...USUAL, 2, 2, 0])),
  only('Omkar Jadhav', active(2, 5, [], weeks(5, 12))),

  // ---- Time since the last session
  only('Reyansh Tandon', active(2, 13, gap(), GAP_MESSAGES)),
  only('Sahana Gowda', active(2, 13, [...gap(), session(0, 'BOOKED', 'student')], GAP_MESSAGES)),
  only('Ved Thakur', { mentor: 3, status: 'PAUSED', start: 13, sessions: gap(), messages: GAP_MESSAGES }),

  // ---- Initiative: the same record, but for who proposed the sessions
  only('Keya Mathur', active(3, 6, [5, 4, 3, 1].map((week) => session(week, 'HELD', 'student')), weeks(6, 2))),
  only('Laksh Dhillon', active(3, 6, [5, 4, 3, 1].map((week) => session(week, 'HELD', 'mentor')), weeks(6, 2))),

  // ---- Which mentorships count
  only('Anvi Chopra', { mentor: 3, status: 'COMPLETED', start: 24, end: 14, sessions: held([23, 21, 19, 17, 15], [5, 5, 5, 4, 5], 5), messages: weeks(10, 2) }),
  {
    name: 'Rudra Saini',
    mentorships: [
      { mentor: 3, status: 'COMPLETED', start: 20, end: 9, sessions: held([19, 17, 15, 13, 11], [4, 5, 4]), messages: weeks(11, 1) },
      active(4, 2, held([1]), weeks(2, 3)),
    ],
  },
  only('Siya Luthra', active(3, 0, [session(0, 'BOOKED', 'student')], [])),

  // ---- Everything at once
  only('Prisha Oberoi', active(4, 18, [
    ...held([17, 16, 15, 14, 13], [2, 2, 1, 2, 3]),
    ...[10, 9, 8, 7].map((week) => session(week, 'STUDENT', 'mentor')),
  ], [...weeks(8, 4), ...weeks(10, 0)])),
];
