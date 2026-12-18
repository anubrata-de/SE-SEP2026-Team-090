import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi as api } from '@/mocks/api';
import { isSpecific, writingTips } from '@/mocks/coach';
import { getDb, resetDb } from '@/mocks/core';
import { mockGoogleCredential } from '@/mocks/google';
import { DEMO_ACCOUNTS } from '@/mocks/seed';

const signIn = (key: (typeof DEMO_ACCOUNTS)[number]['key']) =>
  api.signInWithGoogle({ credential: mockGoogleCredential({ email: DEMO_ACCOUNTS.find((a) => a.key === key)!.email }) });
const mentorId = (name: string) => getDb().users.find((u) => u.name === name)!.id;
const TRIED = "Read three firms' careers pages, did two online courses and asked a senior who works in banking.";
const codes = (question: string, tried = TRIED) => writingTips(question, tried, 'Kiran').map((tip) => tip.code);

beforeEach(() => resetDb());

// The same cases are in the backend's tests/requests/test_coach.py.
describe('the request coach: how it is written', () => {
  it('has no tips for a clear, specific question', () => {
    expect(codes('Should I take the analyst offer in Pune or wait for the quant internship results in March?')).toEqual([]);
  });

  it('asks a vague question for details', () => {
    expect(codes('Can you guide me and give any advice on my career please?')).toContain('VAGUE');
  });

  it('asks a statement for a question', () => {
    expect(codes("I like markets and maths and I've been reading about trading firms in Mumbai.")).toContain('NO_QUESTION');
  });

  it('asks a list of questions to pick', () => {
    expect(codes('Is it hard? Which firm? What salary? Should I learn C++? Is Python enough?')).toContain('TOO_MANY_QUESTIONS');
  });

  it.each(['nothing', 'Not yet', 'googled', 'asked one friend'])('asks for more than "%s" tried', (tried) => {
    expect(codes('Should I take the analyst offer in Pune or wait for the quant results?', tried)).toContain('TRIED_THIN');
  });

  it('points out a question that repeats what was tried', () => {
    const question = 'Should I learn C++ or Python first for quant developer interviews at trading firms?';
    expect(codes(question, 'learn C++ or Python first for quant developer interviews at trading firms')).toContain('REPEATS_TRIED');
  });

  it.each([
    ['Should I apply this year or next?', true],
    ['How do I get into data science?', true],
    ['What should I do after 2026?', true],
    ['How do people get hired at Jane Street?', true],
    ['What should I do with my life now?', false],
  ])('judges "%s" specific: %s', (question, specific) => {
    expect(isSpecific(question)).toBe(specific);
  });
});

describe('the request coach: fit with the mentor', () => {
  const QUANT = 'Which quantitative finance skills should I build before applying in 2027?';

  it('calls a shared field a good fit', async () => {
    await signIn('student');
    const { fit } = await api.coachRequest({ mentor_id: mentorId('Kiran Shetty'), question: QUANT, already_tried: TRIED });
    expect(fit).toMatchObject({ level: 'GOOD', message: "Good fit: this is close to Kiran's experience (Quant developer)." });
  });

  it('names closer open mentors when the fit is weak', async () => {
    await signIn('student');
    const { fit } = await api.coachRequest({ mentor_id: mentorId('Kavya Nair'), question: QUANT, already_tried: TRIED });
    expect(fit?.level).toBe('WEAK');
    expect(fit?.better.map((m) => m.name)).toEqual(['Kiran Shetty']);
  });

  it("doesn't judge a question that names no field", async () => {
    await signIn('student');
    const question = 'Should I take the offer in Pune or wait until March for the other one?';
    expect((await api.coachRequest({ mentor_id: mentorId('Kavya Nair'), question, already_tried: TRIED })).fit).toBeNull();
  });

  it("points out a decision the mentor doesn't help with", async () => {
    await signIn('student');
    const research = getDb().tags.find((t) => t.name === 'Research')!;
    const kavya = getDb().mentor_profiles.find((p) => p.user_id === mentorId('Kavya Nair'))!;
    expect(kavya.tag_ids).not.toContain(research.id);
    const { tips } = await api.coachRequest({ mentor_id: kavya.user_id, decision_tag_id: research.id, question: 'Should I take it?', already_tried: TRIED });
    expect(tips).toContainEqual({ code: 'PATHWAY_NOT_OFFERED', message: "Kavya doesn't list Research among the decisions they help with. Say why you chose Kavya." });
  });

  it('saves nothing, and is for students only', async () => {
    await signIn('student');
    const before = getDb().requests.length;
    await api.coachRequest({ mentor_id: mentorId('Kavya Nair'), question: 'Any advice?', already_tried: 'nothing' });
    expect(getDb().requests).toHaveLength(before);
    await signIn('mentor');
    await expect(api.coachRequest({ mentor_id: mentorId('Kavya Nair'), question: 'Any advice?', already_tried: '' })).rejects.toMatchObject({ status: 403 });
  });

  it('refuses a mentor the student cannot see', async () => {
    await signIn('student');
    await expect(api.coachRequest({ mentor_id: 99_999, question: 'Any advice?', already_tried: '' })).rejects.toMatchObject({ status: 404 });
  });
});
