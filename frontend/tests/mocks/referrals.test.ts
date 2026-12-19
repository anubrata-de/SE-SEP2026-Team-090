import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi as api } from '@/mocks/api';
import { getDb, resetDb } from '@/mocks/core';
import { mockGoogleCredential } from '@/mocks/google';
import { DEMO_ACCOUNTS } from '@/mocks/seed';
import { suggestReferrals } from '@/mocks/referrals';

const signIn = (key: (typeof DEMO_ACCOUNTS)[number]['key']) =>
  api.signInWithGoogle({ credential: mockGoogleCredential({ email: DEMO_ACCOUNTS.find((a) => a.key === key)!.email }) });
const id = (name: string) => getDb().users.find((u) => u.name === name)!.id;
const waiting = () => getDb().requests.find((r) => r.status === 'PENDING' && r.student_id === id('Tanvi Rao') && r.mentor_id === id('Meera Iyer'))!;
const names = () => suggestReferrals(getDb(), waiting()).map((m) => m.name);
const refused = (requestId: number, status: number, code: string) =>
  expect(api.getReferralSuggestions(requestId)).rejects.toMatchObject({ status, code });

beforeEach(() => resetDb());

// The same rules are tested on the backend in tests/requests/test_referrals.py.
describe('referral suggestions (US-05)', () => {
  it('gives up to three open mentors with reasons, never the one declining', () => {
    const found = suggestReferrals(getDb(), waiting());
    expect(found.length).toBeGreaterThan(0);
    expect(found.length).toBeLessThanOrEqual(3);
    expect(found.every((m) => m.reasons.length > 0 && m.reasons.length <= 3)).toBe(true);
    expect(found.map((m) => m.name)).not.toContain('Meera Iyer');
    expect(names()).not.toContain('Rohan Das'); // full
    expect(names()).not.toContain('Sneha Kulkarni'); // not accepting
  });

  it('puts a mentor in the field the question names first', () => {
    const d = getDb();
    const target = d.mentor_profiles.find((p) => p.user_id === id('Sana Kapoor'))!;
    waiting().question = 'Which quantitative finance skills should I build before applying?';
    for (const p of d.mentor_profiles) if (p !== target) Object.assign(p, { current_role: 'Teacher', experience: 'Teaching.', tag_ids: [] });
    target.current_role = 'Quant developer';
    const [best] = suggestReferrals(d, waiting());
    expect(best).toMatchObject({ name: 'Sana Kapoor', reasons: expect.arrayContaining(['Works in a field the question mentions']) });
  });

  it("leaves out mentors the student can't ask, or who don't offer that kind of help", () => {
    const d = getDb();
    const first = names()[0]!;
    d.blocks.push({ blocker_id: id(first), blocked_id: id('Tanvi Rao') } as (typeof d.blocks)[number]);
    const second = names()[0]!;
    expect(second).not.toBe(first);
    d.mentor_profiles.find((p) => p.user_id === id(second))!.modes_offered = 'ONE_OFF'; // Tanvi asked for ongoing help.
    expect(names()).not.toContain(second);
  });

  it('is only for the mentor it was sent to, while it waits', async () => {
    const requestId = waiting().id;
    await signIn('student');
    await refused(requestId, 403, 'FORBIDDEN');
    await signIn('mentor');
    const others = getDb().requests.find((r) => r.mentor_id !== id('Meera Iyer'))!;
    await refused(others.id, 403, 'FORBIDDEN');
    await refused(99_999, 404, 'NOT_FOUND');
    waiting().status = 'WITHDRAWN';
    await refused(requestId, 409, 'INVALID_TRANSITION');
  });
});
