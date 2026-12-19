import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockApi as api } from '@/mocks/api';
import { getDb, resetDb } from '@/mocks/core';
import { mockGoogleCredential } from '@/mocks/google';
import { CASE_MENTORS, PROGRESS_CASES } from '@/mocks/progressCases';
import type { PerformanceBand, ProgressFlag, StudentPerformanceRow, Trend } from '@/types';

/** The demo's edge cases, and what docs/PROGRESS-INDEX.md says each one shows. */
const EXPECTED: Record<string, [index: number | null, band: PerformanceBand, trend: Trend | null, flags: ProgressFlag[], reason: string]> = {
  'Devansh Rawat': [87, 'HIGH', 'FLAT', [], 'Attended 6 of 6 agreed sessions'],
  'Ira Menon': [84, 'HIGH', 'UP', [], 'Attended 4 of 4 agreed sessions'], // The mentor missed three more.
  'Zubin Irani': [72, 'STEADY', 'DOWN', [], 'Attended 3 of 4 agreed sessions'], // One missed by both.
  'Charu Bisht': [49, 'LOW', 'FLAT', ['OVERDUE_SESSION', 'ATTENDANCE_CONCERN'], 'Attended 1 of 4 agreed sessions'],
  'Ojas Kulkarni': [77, 'HIGH', 'FLAT', [], 'Attended 4 of 5 agreed sessions'], // One miss isn't a concern.
  'Mira Joseph': [80, 'HIGH', 'FLAT', [], 'Attended 6 of 7 agreed sessions'],
  'Hriday Kohli': [66, 'LOW', 'DOWN', ['OVERDUE_SESSION'], 'Attended 1 of 1 agreed session'], // One held, over 30 days ago.
  'Parth Solanki': [75, 'LOW', 'FLAT', ['RATING_CONCERN'], 'Mentors rate them 2.5 on average (4 ratings)'],
  'Tara Wadhwa': [82, 'HIGH', 'UP', [], '2 mentor ratings so far, too few to count'],
  'Advait Deshmukh': [53, 'LOW', 'DOWN', ['ACTIVITY_DROPPING'], 'Less active than their usual for several weeks'],
  'Nitya Bhandari': [81, 'HIGH', 'UP', [], 'More active than a month ago'],
  'Jatin Anand': [73, 'STEADY', 'DOWN', [], 'Less active than a month ago'],
  'Omkar Jadhav': [null, 'LOW', 'FLAT', ['OVERDUE_SESSION'], 'No session held yet, 35 days after their mentorship began'],
  'Reyansh Tandon': [85, 'LOW', 'FLAT', ['OVERDUE_SESSION'], 'No session for 56 days, long for them (usually one every 15 days)'],
  'Sahana Gowda': [86, 'HIGH', 'FLAT', [], 'Proposed 4 of 7 agreed sessions'],
  'Ved Thakur': [85, 'HIGH', 'FLAT', [], 'Attended 6 of 6 agreed sessions'],
  'Keya Mathur': [86, 'HIGH', 'UP', [], 'Proposed 4 of 4 agreed sessions'],
  'Laksh Dhillon': [78, 'HIGH', 'UP', [], 'Proposed 0 of 4 agreed sessions'],
  'Anvi Chopra': [80, 'HIGH', 'FLAT', [], 'Attended 5 of 5 agreed sessions'],
  'Rudra Saini': [80, 'HIGH', 'UP', [], 'Attended 6 of 6 agreed sessions'],
  'Siya Luthra': [null, 'NEW', null, [], 'No agreed sessions due yet'],
  'Prisha Oberoi': [
    36, 'LOW', 'DOWN', ['OVERDUE_SESSION', 'ACTIVITY_DROPPING', 'ATTENDANCE_CONCERN', 'RATING_CONCERN'],
    'No session for 91 days, long for them (usually one every 22 days)',
  ],
};

async function students(): Promise<Map<string, StudentPerformanceRow>> {
  resetDb();
  await api.signInWithGoogle({ credential: mockGoogleCredential({ email: 'mentoring.admin@study.iitm.ac.in' }) });
  const { students: rows } = await api.getPerformance({ period: 'all' });
  return new Map(rows.map((row) => [row.student.name, row]));
}

afterEach(() => vi.useRealTimers());

describe('the Progress Index edge cases in the demo', () => {
  // Monday to Sunday, at noon India time: the demo is built around today, and weeks start on Monday.
  it.each(['14', '15', '16', '17', '18', '19', '20'])('give the same results on every day of the week (%s December)', async (day) => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(`2026-12-${day}T06:30:00Z`) });
    const rows = await students();
    const found = PROGRESS_CASES.map(({ name }) => {
      const { progress, band, reasons } = rows.get(name)!;
      const reason = EXPECTED[name]![4];
      return [name, [progress.index, band, progress.trend, progress.flags, reasons.includes(reason) ? reason : reasons]];
    });
    expect(Object.fromEntries(found)).toEqual(EXPECTED);
  });

  it('adds people with their own names and addresses, whose mentors take no new requests', () => {
    resetDb();
    const db = getDb();
    expect(new Set(db.users.map((user) => user.name)).size).toBe(db.users.length);
    expect(new Set(db.users.map((user) => user.email)).size).toBe(db.users.length);
    for (const { name } of CASE_MENTORS) {
      const { id } = db.users.find((user) => user.name === name)!;
      const profile = db.mentor_profiles.find((p) => p.user_id === id)!;
      expect(profile.accepting_requests).toBe(false);
      expect(db.mentorships.filter((m) => m.mentor_id === id && ['ACTIVE', 'PAUSED'].includes(m.status)).length).toBeLessThanOrEqual(profile.capacity);
    }
  });

  it('keeps a miss from before anyone was asked who missed it', () => {
    resetDb();
    const missed = getDb().sessions.filter((session) => session.status === 'MISSED').map((session) => session.missed_by);
    expect(new Set(missed)).toEqual(new Set(['STUDENT', 'MENTOR', 'BOTH', null]));
  });
});
