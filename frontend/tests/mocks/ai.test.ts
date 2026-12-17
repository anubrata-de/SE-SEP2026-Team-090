import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import { aiStatus, aiUsage, DEMO_DAILY_LIMIT, runMockAi, sentence } from '@/mocks/ai';
import { mockApi as api } from '@/mocks/api';
import { clock } from '@/mocks/clock';
import { getDb, resetDb } from '@/mocks/core';
import { mockGoogleCredential } from '@/mocks/google';
import { DEMO_ACCOUNTS } from '@/mocks/seed';
import type { AiInput, AiTask } from '@/types';

const email = (key: (typeof DEMO_ACCOUNTS)[number]['key']) => DEMO_ACCOUNTS.find((a) => a.key === key)!.email;
const userNamed = (name: string) => getDb().users.find((u) => u.name === name)!;
const tagNamed = (name: string) => getDb().tags.find((t) => t.name === name)!;

async function as(who: string) {
  const result = await api.signInWithGoogle({ credential: mockGoogleCredential({ email: who }) });
  if (result.status !== 'LOGGED_IN') throw new Error(`No account for ${who}`);
  return result.user;
}
const run = <K extends AiTask>(task: K, input: AiInput<K>) => runMockAi(getDb(), task, input);

function refusal(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ApiError);
    return e as ApiError;
  }
  throw new Error('Expected a refusal');
}

beforeEach(() => {
  clock.reset();
  resetDb();
});

describe('sentence', () => {
  it('tidies text into one sentence', () => {
    expect(sentence('  hello   there ')).toBe('Hello there.');
    expect(sentence('Done?')).toBe('Done?');
    expect(sentence('')).toBe('');
    expect(sentence(undefined)).toBe('');
  });
});

describe('student help', () => {
  beforeEach(() => as(email('student')));

  it('drafts a request from nothing and polishes one in progress', () => {
    const meera = userNamed('Meera Iyer').id;
    const blank = run('request-coach', { mentor_id: meera });
    expect(blank.question.length).toBeGreaterThanOrEqual(getDb().settings.question_min_chars);
    expect(blank.already_tried).toMatch(/career guides/);
    expect(blank.decision_tag_id).not.toBeNull();
    expect(blank.tips).toHaveLength(2);

    const again = run('request-coach', { mentor_id: meera, question: 'should i do a masters', already_tried: 'read blogs', decision_tag_id: 3, previous_request_id: 9 });
    expect(again.question).toMatch(/^Should i do a masters\. I need to decide/);
    expect(again.already_tried).toBe('Read blogs.');
    expect(again.decision_tag_id).toBe(3);
    expect(again.tips[0]).toMatch(/changed since your last request/);
  });

  it('falls back to the first pathway when the mentor lists none', () => {
    const meera = userNamed('Meera Iyer').id;
    const profile = getDb().mentor_profiles.find((p) => p.user_id === meera)!;
    profile.tag_ids = profile.tag_ids.filter((id) => getDb().tags.find((t) => t.id === id)!.type !== 'PATHWAY');
    const first = getDb().tags.find((t) => t.active && t.type === 'PATHWAY')!;
    expect(run('request-coach', { mentor_id: meera }).decision_tag_id).toBe(first.id);
    getDb().tags.forEach((t) => (t.active = false));
    expect(run('request-coach', { mentor_id: meera }).decision_tag_id).toBeNull();
  });

  it('writes a profile summary, or tidies the one given', () => {
    expect(run('profile-summary', {}).text).toMatch(/level student graduating in/);
    expect(run('profile-summary', { text: 'i want help' }).text).toBe('I want help.');
    const me = getDb().student_profiles.find((p) => p.user_id === getDb().current_user_id)!;
    me.tag_ids = [];
    expect(run('profile-summary', {}).text).toMatch(/interested in a few fields/);
  });

  it('suggests tags it can see in the text, with a reason, and never ones already chosen', () => {
    const skill = getDb().tags.find((t) => t.active && t.type === 'SKILL' && !getDb().student_profiles[0]!.tag_ids.includes(t.id))!;
    const mine = getDb().student_profiles.find((p) => p.user_id === getDb().current_user_id)!;
    mine.tag_ids = mine.tag_ids.filter((id) => id !== skill.id);
    const named = run('profile-tags', { text: `I am learning ${skill.name}` }).suggestions;
    expect(named.map((s) => s.tag_id)).toContain(skill.id);
    expect(named[0]!.why).toMatch(/You mention/);
    const guessed = run('profile-tags', { text: 'zzz' }).suggestions;
    expect(guessed).toHaveLength(2);
    expect(guessed[0]!.why).toMatch(/Often chosen/);
    expect(guessed.every((s) => !mine.tag_ids.includes(s.tag_id))).toBe(true);
    mine.summary = `Exploring ${skill.name}`;
    expect(run('profile-tags', {}).suggestions.map((s) => s.tag_id)).toContain(skill.id);
  });

  it('turns a description into filters', () => {
    const pathway = tagNamed('Higher studies');
    const found = run('mentor-search', { query: `${pathway.name}, ongoing, someone free` });
    expect(found).toMatchObject({ q: null, pathway: pathway.id, mode: 'ONGOING', sort: 'free' });
    expect(found.explanation).toContain(pathway.name);
    const words = run('mentor-search', { query: 'a one-off chat with a recent grad' });
    expect(words).toMatchObject({ q: 'a one-off chat with a recent grad', pathway: null, domain: null, skill: null, mode: 'ONE_OFF', sort: 'recent' });
    expect(words.explanation).toContain('"a one-off chat');
    expect(run('mentor-search', { query: 'anyone' })).toMatchObject({ mode: null, sort: 'best' });
  });

  it('says why a mentor fits, with or without shared tags', () => {
    const meera = userNamed('Meera Iyer').id;
    expect(run('why-mentor', { mentor_id: meera }).text).toMatch(/You share .* with Meera/);
    getDb().student_profiles.find((p) => p.user_id === getDb().current_user_id)!.tag_ids = [];
    expect(run('why-mentor', { mentor_id: meera }).text).toMatch(/doesn't share your tags yet/);
  });

  it('is refused for features of other roles', () => {
    expect(refusal(() => run('inbox-digest', {}))).toMatchObject({ status: 403 });
    expect(refusal(() => run('admin/briefing', {}))).toMatchObject({ status: 403 });
  });
});

describe('help inside a mentorship', () => {
  let mentorshipId: number;
  let sessionId: number;
  beforeEach(async () => {
    await as(email('student'));
    const me = getDb().current_user_id;
    const m = getDb().mentorships.find((row) => row.student_id === me && getDb().sessions.some((s) => s.mentorship_id === row.id && s.shared_notes))!;
    mentorshipId = m.id;
    sessionId = getDb().sessions.find((s) => s.mentorship_id === m.id && s.shared_notes)!.id;
  });

  it('prepares, summarises notes and recaps', () => {
    expect(run('session-prep', { session_id: sessionId }).questions).toHaveLength(3);
    const notes = run('session-notes', { session_id: sessionId }).text;
    expect(notes).toMatch(/^Key points\n- /);
    expect(notes).toMatch(/Next steps\n- Follow up on:/);
    expect(run('progress-recap', { mentorship_id: mentorshipId }).text).toMatch(/sessions? so far, \d+ completed/);
    expect(run('smart-replies', { mentorship_id: mentorshipId }).replies).toHaveLength(3);
    expect(run('session-agenda', { mentorship_id: mentorshipId, duration_min: 30 }).text).toMatch(/^1\. Where things stand \(30 min\)/);
    expect(run('session-agenda', { mentorship_id: mentorshipId }).text).toMatch(/^1\. Where things stand: /);
  });

  it('asks for notes before summarising them', () => {
    getDb().sessions.find((s) => s.id === sessionId)!.shared_notes = ' ';
    expect(refusal(() => run('session-notes', { session_id: sessionId }))).toMatchObject({ status: 400, code: 'VALIDATION' });
  });

  it("refuses someone else's mentorship or session", () => {
    const other = getDb().mentorships.find((row) => row.student_id !== getDb().current_user_id)!;
    const otherSession = getDb().sessions.find((s) => s.mentorship_id === other.id)!;
    expect(refusal(() => run('progress-recap', { mentorship_id: other.id }))).toMatchObject({ status: 404 });
    expect(refusal(() => run('session-prep', { session_id: otherSession.id }))).toMatchObject({ status: 404 });
    expect(refusal(() => run('session-prep', { session_id: 99999 }))).toMatchObject({ status: 404 });
  });

  it('polishes, warns about contact details or rudeness, and translates', () => {
    expect(run('polish', { text: 'thanks so much' })).toEqual({ text: 'Thanks so much.', warning: null });
    expect(run('polish', { text: 'mail me at a@b.c', kind: 'FEEDBACK' }).warning).toMatch(/contact details/);
    expect(run('polish', { text: 'that was useless', kind: 'NOTES' }).warning).toMatch(/rude/);
    expect(run('translate', { text: 'Hello', language: 'Hindi' }).text).toBe('[Hindi] Hello');
  });

  it('answers questions about using the site', () => {
    const ask = (content: string) => run('assistant', { messages: [{ role: 'user', content }] }).text;
    expect(ask('How do I send a request?')).toMatch(/Request mentoring/);
    expect(ask('booking a session')).toMatch(/propose a time/);
    expect(ask('why am I not verified')).toMatch(/admin checks/);
    expect(ask('hello')).toMatch(/I can help with/);
  });
});

describe('mentor help', () => {
  beforeEach(() => as(email('mentor')));
  const waiting = () => getDb().requests.filter((r) => r.mentor_id === getDb().current_user_id && r.status === 'PENDING');

  it('summarises the inbox, soonest expiry first', () => {
    const digest = run('inbox-digest', {});
    expect(digest.items).toHaveLength(waiting().length);
    expect(digest.overview).toMatch(/requests? waiting; .*'s expires first/);
    waiting().forEach((r) => (r.status = 'WITHDRAWN'));
    expect(run('inbox-digest', {})).toEqual({ overview: 'No requests are waiting for you.', items: [] });
  });

  it('writes a kind decline note, naming a referral when there is one', () => {
    const request = waiting()[0]!;
    const plain = run('decline-note', { request_id: request.id, reason: 'NO_TIME' }).text;
    expect(plain).toMatch(/^Hi \w+, thank you .* I don't have time/);
    const rohan = userNamed('Rohan Das');
    expect(run('decline-note', { request_id: request.id, reason: 'OTHER', referred_mentor_id: rohan.id }).text).toContain('Rohan would be a great person');
    expect(refusal(() => run('decline-note', { request_id: 99999, reason: 'OTHER' }))).toMatchObject({ status: 404 });
  });

  it('suggests mentors on the same pathway with room', () => {
    const request = waiting()[0]!;
    const picks = run('referral', { request_id: request.id }).suggestions;
    expect(picks.length).toBeLessThanOrEqual(3);
    for (const pick of picks) {
      expect(pick.mentor_id).not.toBe(getDb().current_user_id);
      expect(pick.reason).toMatch(/has a free place/);
    }
  });

  it('drafts a welcome and a profile', () => {
    const mine = getDb().mentorships.find((m) => m.mentor_id === getDb().current_user_id)!;
    expect(run('welcome-message', { mentorship_id: mine.id }).text).toMatch(/^Hi \w+, welcome!/);
    expect(run('mentor-profile', {}).text).toMatch(/^I work as a/);
    expect(run('mentor-profile', { text: 'happy to help' }).text).toBe('Happy to help.');
    expect(run('profile-tags', { text: 'zzz' }).suggestions.length).toBeGreaterThan(0);
  });
});

describe('admin help', () => {
  beforeEach(() => as(email('admin')));

  it('briefs on the counts, or answers a question about them', () => {
    expect(run('admin/briefing', {}).text).toMatch(/What's going well\n- \d+ requests, \d+ accepted/);
    expect(run('admin/briefing', { period: 'all', question: 'Why?' }).text).toMatch(/demo answer to "Why\?"/);
    expect(run('admin/recruiting-note', {}).text).toMatch(/students are looking for mentors in/);
  });

  it('suggests tag clean-ups and rule changes', () => {
    getDb().tags.push({ ...getDb().tags[0]!, id: 9999, name: 'Unused topic' });
    const cleanup = run('admin/tag-suggestions', {});
    expect(cleanup.merge).toEqual([]);
    expect(cleanup.retire).toContainEqual({ tag_id: 9999, name: 'Unused topic', reason: 'No profile uses it.' });
    expect(cleanup.related).toHaveLength(1);
    getDb().tags.forEach((t) => t.type === 'DOMAIN' && (t.active = false));
    expect(run('admin/tag-suggestions', {}).related).toEqual([]);

    getDb().requests.forEach((r) => r.status === 'EXPIRED' && (r.status = 'WITHDRAWN'));
    expect(run('admin/rules-advice', {}).advice).toEqual([]);
    getDb().requests[0]!.status = 'EXPIRED';
    const [advice] = run('admin/rules-advice', {}).advice;
    expect(advice).toMatchObject({ key: 'request_expiry_days', suggested: advice!.current + 3 });
  });

  it('checks applications for both roles', () => {
    const pending = (role: string) => getDb().users.find((u) => u.verification_status === 'PENDING' && u.role === role)!;
    expect(run('admin/verification-check', { user_id: pending('MENTOR').id }).checks[0]).toMatch(/alumni record/);
    expect(run('admin/verification-check', { user_id: pending('STUDENT').id }).checks[0]).toMatch(/roll number/);
    const verified = getDb().users.find((u) => u.verification_status === 'VERIFIED' && u.role === 'STUDENT')!;
    expect(refusal(() => run('admin/verification-check', { user_id: verified.id }))).toMatchObject({ status: 404 });
  });

  it('triages reports by what they describe', () => {
    const report = getDb().reports[0]!;
    report.reason = 'He threatened me';
    expect(run('admin/report-triage', { report_id: report.id })).toMatchObject({ urgency: 'HIGH', reason: 'It describes a safety risk.' });
    report.reason = 'Always late to calls';
    expect(run('admin/report-triage', { report_id: report.id }).urgency).toBe('LOW');
    report.reason = 'Rude';
    expect(run('admin/report-triage', { report_id: report.id })).toMatchObject({ urgency: 'MEDIUM', summary: expect.stringMatching(/^A \w+ reported a \w+\.$/) });
    expect(refusal(() => run('admin/report-triage', { report_id: 99999 }))).toMatchObject({ status: 404 });
  });

  it("explains a record's history", () => {
    const row = getDb().audit.find((r) => r.entity_type === 'USER')!;
    expect(run('admin/audit-explain', { entity_type: 'USER', entity_id: row.entity_id }).text).toMatch(/changes?: register/);
    expect(run('admin/audit-explain', { entity_type: 'USER', entity_id: 99999 }).text).toMatch(/no history/);
    getDb().audit.push({ ...row, id: 99999, entity_id: 88888, from_status: null, to_status: null });
    expect(run('admin/audit-explain', { entity_type: 'USER', entity_id: 88888 }).text).toBe(`1 change: ${row.action.toLowerCase()}  → .`);
  });

  it('reports usage and tests the connection without counting it', () => {
    run('admin/briefing', {});
    run('admin/recruiting-note', {});
    run('admin/briefing', {});
    expect(run('admin/test', {}).results[0]).toMatchObject({ ok: true });
    const usage = aiUsage(getDb());
    expect(usage.days).toHaveLength(14);
    expect(usage.days.at(-1)!.calls).toBe(3);
    expect(usage.features).toEqual([
      { feature: 'briefing', calls: 2 },
      { feature: 'recruiting-note', calls: 1 },
    ]);
  });

  it('ties features with the same count in name order', () => {
    run('admin/recruiting-note', {});
    run('admin/briefing', {});
    expect(aiUsage(getDb()).features.map((f) => f.feature)).toEqual(['briefing', 'recruiting-note']);
  });
});

describe('limits', () => {
  it('stops at the daily limit and starts again the next day', async () => {
    await as(email('student'));
    for (let i = 0; i < DEMO_DAILY_LIMIT; i++) run('translate', { text: 'hi', language: 'Tamil' });
    expect(aiStatus(getDb())).toMatchObject({ enabled: true, used_today: DEMO_DAILY_LIMIT });
    expect(refusal(() => run('translate', { text: 'hi', language: 'Tamil' }))).toMatchObject({ status: 429, code: 'AI_LIMIT' });
    clock.advanceDays(1);
    expect(aiStatus(getDb()).used_today).toBe(0);
    expect(run('translate', { text: 'hi', language: 'Tamil' }).text).toBe('[Tamil] hi');
  });

  it('shows usage to admins only', async () => {
    await as(email('student'));
    expect(refusal(() => aiUsage(getDb()))).toMatchObject({ status: 403 });
    await expect(api.getAiUsage()).rejects.toMatchObject({ status: 403 });
    expect(await api.getAiStatus()).toMatchObject({ enabled: true });
    expect(await api.runAi('translate', { text: 'x', language: 'Hindi' })).toEqual({ text: '[Hindi] x' });
  });
});
