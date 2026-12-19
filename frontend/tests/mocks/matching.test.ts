import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi as api } from '@/mocks/api';
import { getDb, placesUsed, resetDb } from '@/mocks/core';
import { mockGoogleCredential } from '@/mocks/google';
import { DEMO_ACCOUNTS } from '@/mocks/seed';
import { closeness } from '@/mocks/semantics';
import { termName } from '@/mocks/terms';

const signIn = (key: (typeof DEMO_ACCOUNTS)[number]['key']) =>
  api.signInWithGoogle({ credential: mockGoogleCredential({ email: DEMO_ACCOUNTS.find((a) => a.key === key)!.email }) });

beforeEach(() => resetDb());

// Both lists of cases are also in the backend: tests/tags/test_terms.py and tests/discovery/test_semantics.py.
describe('the name a typed term gets (D-18)', () => {
  it.each([
    ['  neural   NETWORKS ', 'Neural network'],
    ['Case studies', 'Case study'],
    ['Analyses', 'Analysis'],
    ['ML', 'Machine learning'],
    ['ml engineering', 'ML engineering'],
    ['apis', 'API'],
    ['LLMs', 'LLM'],
    ['javascript', 'JavaScript'],
    ['natural language processing', 'NLP'],
    ['c++', 'C++'],
    ['statistics', 'Statistics'],
    ['saas', 'SaaS'],
    ['Keras', 'Keras'],
    ['gis', 'GIS'],
    ['business', 'Business'],
    ['DevOps', 'DevOps'],
  ])('%j becomes %s', (typed, name) => {
    expect(termName(typed)).toBe(name);
    expect(termName(name)).toBe(name);
  });
});

describe('how close two terms are (D-18)', () => {
  it.each([
    ['Data science', 'AI engineer', 0.8],
    ['Machine learning', 'Deep learning', 0.8],
    ['Quantitative finance', 'Finance', 0.7],
    ['Entrepreneurship', 'Co-founder', 0.8],
    ['Finance', 'finance', 1],
    ['Finance', 'Data analyst', 0],
    ['Maintenance', 'ML engineer', 0],
    ['Beekeeping', 'Pottery', 0],
  ])('%s and %s: %d', (a, b, expected) => {
    expect(closeness(a, b)).toBe(expected);
    expect(closeness(b, a)).toBe(expected);
  });
});

describe('suggestions and added terms', () => {
  it('suggests a related mentor below one who shares the tag', async () => {
    const db = getDb();
    const tagId = (name: string) => db.tags.find((tag) => tag.name === name)!.id;
    const setUp = { 'Sana Kapoor': ['Data science', 'Museum curator'], 'Imran Qureshi': ['Finance', 'AI engineer'] } as const;
    for (const profile of db.mentor_profiles) {
      const [tag, role] = setUp[db.users.find((u) => u.id === profile.user_id)!.name as keyof typeof setUp] ?? [];
      profile.tag_ids = tag ? [tagId(tag)] : [];
      profile.current_role = role ?? 'Museum curator';
      if (tag) profile.capacity = placesUsed(db, profile.user_id) + 1;
    }
    const aarav = db.users.find((u) => u.name === 'Aarav Sen')!;
    db.student_profiles.find((p) => p.user_id === aarav.id)!.tag_ids = [tagId('Data science')];

    await signIn('student');
    expect((await api.getMentorSuggestions()).map((s) => [s.name, s.score, s.reasons])).toEqual([
      ['Sana Kapoor', 2, ['Same domain: Data science']],
      ['Imran Qureshi', 0, ['Related: Data science and AI engineer']],
    ]);
  });

  it('reuses a term however it is spelled, and refuses retired, unusable and non-student ones', async () => {
    await signIn('student');
    const tag = await api.addStudentTerm({ type: 'SKILL', name: 'neural networks' });
    expect(tag).toMatchObject({ type: 'SKILL', name: 'Neural network', active: true });
    expect((await api.addStudentTerm({ type: 'SKILL', name: ' Neural  NETWORK' })).id).toBe(tag.id);
    await expect(api.addStudentTerm({ type: 'SKILL', name: '!!' })).rejects.toMatchObject({ status: 400, code: 'VALIDATION' });
    await expect(api.addStudentTerm({ type: 'DOMAIN', name: 'blockchains' })).rejects.toMatchObject({ status: 409, code: 'TAG_INACTIVE' });
    await signIn('mentor');
    await expect(api.addStudentTerm({ type: 'SKILL', name: 'Rust' })).rejects.toMatchObject({ status: 403 });
  });
});
