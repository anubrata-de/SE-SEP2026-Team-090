import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi as api } from '@/mocks/api';
import { clock } from '@/mocks/clock';
import { SIGN_IN_KEEP_DAYS, getDb, placesUsed, resetDb } from '@/mocks/core';
import { mockGoogleCredential, type MockGoogleAccount } from '@/mocks/google';
import { DEMO_ACCOUNTS } from '@/mocks/seed';

const demoEmail = (key: (typeof DEMO_ACCOUNTS)[number]['key']) => DEMO_ACCOUNTS.find((a) => a.key === key)!.email;
const AARAV = demoEmail('student');
const MEERA = demoEmail('mentor');
const ADMIN = demoEmail('admin');

const idOf = (email: string) => {
  const user = getDb().users.find((u) => u.email === email);
  if (!user) throw new Error(`No seed user ${email}`);
  return user.id;
};
const idByName = (name: string) => {
  const user = getDb().users.find((u) => u.name === name);
  if (!user) throw new Error(`No seed user ${name}`);
  return user.id;
};
const google = (account: MockGoogleAccount) => api.signInWithGoogle({ credential: mockGoogleCredential(account) });
/** Sign in as an existing account through mock Google. */
async function as(email: string) {
  const result = await google({ email });
  if (result.status !== 'LOGGED_IN') throw new Error(`No account for ${email}`);
  return result.user;
}
/** Start a sign-up through mock Google and return the sign-up token. */
async function startSignup(account: MockGoogleAccount) {
  const result = await google(account);
  if (result.status !== 'SIGNUP_REQUIRED') throw new Error(`${account.email} already has an account`);
  return result;
}
const asName = (name: string) => as(getDb().users.find((u) => u.name === name)?.email ?? '');
const inDays = (days: number) => new Date(clock.now().getTime() + days * 86_400_000).toISOString();

async function expectApiError(promise: Promise<unknown>, status: number, code: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status, code });
}

const QUESTION = 'What should I prepare for backend interviews, and how did you decide which companies to apply to first?';

/** Aarav asks Imran for a one-off call and Imran accepts: a fresh ACTIVE one-off mentorship. */
async function freshOneOff() {
  await as(AARAV);
  const imran = idByName('Imran Qureshi');
  const request = await api.createRequest({
    mentor_id: imran,
    decision_tag_id: getDb().tags.find((t) => t.name === 'Job')!.id,
    already_tried: 'Read two interview guides and practised problems.',
    question: QUESTION,
    mode: 'ONE_OFF',
  });
  await asName('Imran Qureshi');
  const accepted = await api.acceptRequest(request.id);
  expect(accepted.status).toBe('ACCEPTED');
  return { mentorshipId: accepted.mentorship_id!, imranEmail: getDb().users.find((u) => u.id === imran)!.email };
}

beforeEach(() => {
  clock.reset();
  resetDb();
});

describe('Google sign-in with an IITM account', () => {
  const NEW_STUDENT = '24f1009999@ds.study.iitm.ac.in';
  const PHOTO = 'https://lh3.googleusercontent.com/a/photo-1';
  const STUDENT_FORM = { level: 'DIPLOMA', expected_graduation: '2027' } as const;

  it('logs in an existing account and refreshes its Google photo', async () => {
    const result = await google({ email: AARAV, picture: PHOTO });
    expect(result).toMatchObject({ status: 'LOGGED_IN', user: { email: AARAV, role: 'STUDENT', avatar_url: PHOTO } });
    expect((await api.getMe()).avatar_url).toBe(PHOTO);
  });

  it('signs up a new student only after the form is sent', async () => {
    const signup = await startSignup({ email: NEW_STUDENT, name: 'Asha Rao', picture: PHOTO });
    expect(signup).toMatchObject({ role: 'STUDENT', email: NEW_STUDENT, name: 'Asha Rao', avatar_url: PHOTO });
    await expectApiError(api.getMe(), 401, 'UNAUTHENTICATED');

    const me = await api.register({ google_signup_token: signup.signup_token, ...STUDENT_FORM });
    expect(me).toMatchObject({ name: 'Asha Rao', role: 'STUDENT', verification_status: 'PENDING', avatar_url: PHOTO });
    expect(me.profile_complete).toBe(false);
    expect((await as(NEW_STUDENT)).id).toBe(me.id);
  });

  it('keeps a new account out of the verification queue until it has a pathway and a domain', async () => {
    const signup = await startSignup({ email: NEW_STUDENT, name: 'Asha Rao' });
    const me = await api.register({ google_signup_token: signup.signup_token, ...STUDENT_FORM });
    const tags = await api.listTags();
    const tag = (type: string) => tags.find((t) => t.type === type)?.id as number;
    const save = (...tagIds: number[]) => api.updateStudentProfile({ ...STUDENT_FORM, summary: '', tag_ids: tagIds });
    const queued = async () => {
      await as(ADMIN);
      const ids = (await api.getVerificationQueue()).map((q) => q.user.id);
      await as(NEW_STUDENT);
      return ids.includes(me.id);
    };

    expect(await queued()).toBe(false);
    await save(tag('PATHWAY'), tag('SKILL'));
    expect((await api.getMe()).profile_complete).toBe(false);
    expect(await queued()).toBe(false);

    await save(tag('PATHWAY'), tag('DOMAIN'));
    expect((await api.getMe()).profile_complete).toBe(true);
    expect(await queued()).toBe(true);
    expect((await as(ADMIN)).profile_complete).toBe(true);
  });

  it('seeds a queue of filled-in profiles, with two new accounts still outside it', async () => {
    expect((await as(demoEmail('pending'))).profile_complete).toBe(true);
    await as(ADMIN);
    const names = (await api.getVerificationQueue()).map((q) => q.user.name);
    expect(names).toContain('Neha Bose');
    expect(names).not.toContain('Karan Malhotra');
    expect(names).not.toContain('Harsh Mehta');
  });

  it('decides the role from the email structure', async () => {
    expect((await startSignup({ email: 'jane.doe@alumni.iitm.ac.in' })).role).toBe('MENTOR');
    expect((await startSignup({ email: '22ds1000456@es.study.iitm.ac.in' })).role).toBe('STUDENT');
    expect((await as(ADMIN)).role).toBe('ADMIN');
  });

  it('refuses personal and unknown-structure accounts', async () => {
    await expectApiError(google({ email: 'asha.rao@gmail.com' }), 403, 'EMAIL_NOT_ALLOWED');
    await expectApiError(google({ email: '1234@ds.study.iitm.ac.in' }), 403, 'EMAIL_NOT_ALLOWED');
    await expectApiError(google({ email: '23f1000123@study.iitm.ac.in' }), 403, 'EMAIL_NOT_ALLOWED');
    // A staff address isn't an admin unless it's on the allowlist.
    await expectApiError(google({ email: 'jane.doe@study.iitm.ac.in' }), 403, 'EMAIL_NOT_ALLOWED');
    await expectApiError(api.signInWithGoogle({ credential: 'not-a-credential' }), 401, 'GOOGLE_AUTH_FAILED');
  });

  it('binds the sign-up token to its role and expires it after 10 minutes', async () => {
    const student = await startSignup({ email: NEW_STUDENT });
    await expectApiError(
      api.applyAsMentor({
        google_signup_token: student.signup_token, graduation_year: 2024, current_role: 'Analyst', organisation: 'Acme',
        experience: 'Two years building dashboards for retail teams.', modes_offered: 'BOTH', confirms_graduate: true,
      }),
      403,
      'EMAIL_NOT_ALLOWED',
    );
    clock.advanceHours(1);
    await expectApiError(api.register({ google_signup_token: student.signup_token, ...STUDENT_FORM }), 400, 'SIGNUP_EXPIRED');
  });

  it('refuses a second sign-up and a suspended account', async () => {
    const signup = await startSignup({ email: NEW_STUDENT });
    await api.register({ google_signup_token: signup.signup_token, ...STUDENT_FORM });
    await expectApiError(api.register({ google_signup_token: signup.signup_token, ...STUDENT_FORM }), 409, 'EMAIL_TAKEN');

    const yash = getDb().users.find((u) => u.name === 'Yash Mishra')!;
    await expectApiError(google({ email: yash.email }), 403, 'ACCOUNT_SUSPENDED');
  });
});

describe('one-off sessions (D-13)', () => {
  it('propose A, decline A, propose B, confirm B, complete B', async () => {
    const { mentorshipId, imranEmail } = await freshOneOff();

    await as(AARAV);
    const a = await api.proposeSession(mentorshipId, { scheduled_at: inDays(2), duration_min: 45, agenda: 'Interview prep' });
    await as(imranEmail);
    await api.declineSession(a.id);
    await as(AARAV);
    const b = await api.proposeSession(mentorshipId, { scheduled_at: inDays(3), duration_min: 45, agenda: 'Interview prep, take two' });
    await as(imranEmail);
    await api.confirmSession(b.id);

    clock.advanceDays(4);
    await as(AARAV);
    await expectApiError(api.completeSession(b.id), 403, 'FORBIDDEN'); // Only the mentor says it happened.
    await as(imranEmail);
    await api.completeSession(b.id);

    const sessions = await api.listSessions(mentorshipId);
    const sessionA = sessions.find((s) => s.id === a.id)!;
    expect(sessionA.status).toBe('DECLINED');
    expect(sessionA.confirmed_at).toBeNull();
    expect(sessions.filter((s) => s.confirmed_at !== null)).toHaveLength(1);
    expect(sessions.filter((s) => s.status === 'COMPLETED')).toHaveLength(1);
    expect((await api.getMentorship(mentorshipId)).status).toBe('COMPLETED');
  });

  it('refuses a new proposal once a session was confirmed, even after cancel or missed', async () => {
    const { mentorshipId, imranEmail } = await freshOneOff();
    await as(AARAV);
    const b = await api.proposeSession(mentorshipId, { scheduled_at: inDays(3), duration_min: 30, agenda: 'Call' });
    await as(imranEmail);
    await api.confirmSession(b.id);

    await as(AARAV);
    const before = getDb().sessions.length;
    await expectApiError(api.proposeSession(mentorshipId, { scheduled_at: inDays(5), duration_min: 30, agenda: 'Another' }), 409, 'ONE_OFF_USED');
    expect(getDb().sessions.length).toBe(before);
    expect((await api.getMentorship(mentorshipId)).one_off_used).toBe(true);

    await api.cancelSession(b.id);
    const cancelled = (await api.listSessions(mentorshipId)).find((s) => s.id === b.id)!;
    expect(cancelled.status).toBe('CANCELLED');
    expect(cancelled.confirmed_at).not.toBeNull();
    await expectApiError(api.proposeSession(mentorshipId, { scheduled_at: inDays(6), duration_min: 30, agenda: 'Retry' }), 409, 'ONE_OFF_USED');
  });

  it('keeps the allowance used after a MISSED session', async () => {
    const { mentorshipId, imranEmail } = await freshOneOff();
    await as(AARAV);
    const b = await api.proposeSession(mentorshipId, { scheduled_at: inDays(1), duration_min: 30, agenda: 'Call' });
    await as(imranEmail);
    await api.confirmSession(b.id);
    clock.advanceDays(2);
    expect(await api.markSessionMissed(b.id, 'STUDENT')).toMatchObject({ status: 'MISSED', missed_by: 'STUDENT' });
    await as(AARAV);
    await expectApiError(api.proposeSession(mentorshipId, { scheduled_at: inDays(3), duration_min: 30, agenda: 'Retry' }), 409, 'ONE_OFF_USED');
  });

  it("doesn't let concurrent proposals or confirmations bypass the allowance", async () => {
    const { mentorshipId, imranEmail } = await freshOneOff();
    await as(AARAV);
    const results = await Promise.allSettled([
      api.proposeSession(mentorshipId, { scheduled_at: inDays(2), duration_min: 30, agenda: 'One' }),
      api.proposeSession(mentorshipId, { scheduled_at: inDays(3), duration_min: 30, agenda: 'Two' }),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ status: 409, code: 'PROPOSAL_PENDING' });

    const proposal = (results.find((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{ id: number }>).value;
    await as(imranEmail);
    const confirms = await Promise.allSettled([api.confirmSession(proposal.id), api.confirmSession(proposal.id)]);
    expect(confirms.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(getDb().sessions.filter((s) => s.mentorship_id === mentorshipId && s.confirmed_at)).toHaveLength(1);
  });
});

describe('sessions need an ACTIVE mentorship and ACTIVE accounts', () => {
  const m1 = () => getDb().mentorships.find((m) => m.student_id === idOf(AARAV) && m.mentor_id === idOf(MEERA))!.id;
  const pendingProposal = () => getDb().sessions.find((s) => s.mentorship_id === m1() && s.status === 'PROPOSED')!.id;

  it('refuses propose and confirm while PAUSED', async () => {
    await as(MEERA);
    await api.pauseMentorship(m1());
    await expectApiError(api.confirmSession(pendingProposal()), 409, 'NOT_ACTIVE');
    await expectApiError(api.proposeSession(m1(), { scheduled_at: inDays(4), duration_min: 30, agenda: 'Catch up' }), 409, 'NOT_ACTIVE');
  });

  it('keeps a proposal through suspension and confirms it only after reinstatement', async () => {
    await as(AARAV);
    await api.createReport({ reported_user_id: idOf(MEERA), mentorship_id: m1(), reason: 'Testing the suspension flow with a long enough description.' });
    await as(ADMIN);
    expect((await api.suspendMentorshipAsAdmin(m1())).mentorship_status).toBe('SUSPENDED');

    await as(MEERA);
    await expectApiError(api.confirmSession(pendingProposal()), 409, 'NOT_ACTIVE');
    expect(getDb().sessions.find((s) => s.id === pendingProposal())!.status).toBe('PROPOSED');

    await as(ADMIN);
    await api.reinstateMentorshipAsAdmin(m1());
    await as(MEERA);
    expect((await api.confirmSession(pendingProposal())).status).toBe('SCHEDULED');
  });

  it('refuses confirmation while a participant account is suspended', async () => {
    const proposal = pendingProposal();
    await as(ADMIN);
    await api.suspendUser(idOf(AARAV));
    expect(getDb().mentorships.find((m) => m.id === m1())!.status).toBe('SUSPENDED');
    await api.reinstateMentorshipAsAdmin(m1());

    await as(MEERA);
    await expectApiError(api.confirmSession(proposal), 409, 'NOT_ACTIVE');

    await as(ADMIN);
    await api.reinstateUser(idOf(AARAV));
    await as(MEERA);
    expect((await api.confirmSession(proposal)).status).toBe('SCHEDULED');
  });

  it('refuses proposals on COMPLETED and ENDED mentorships', async () => {
    await as(AARAV);
    await api.completeMentorship(m1());
    await expectApiError(api.proposeSession(m1(), { scheduled_at: inDays(4), duration_min: 30, agenda: 'More' }), 409, 'NOT_ACTIVE');
    await expectApiError(api.postMessage(m1(), 'Hello again'), 409, 'THREAD_CLOSED');

    const m2 = getDb().mentorships.find((m) => m.student_id === idOf(AARAV) && m.mode === 'ONE_OFF' && m.status === 'ACTIVE')!.id;
    await api.endMentorship(m2, 'No longer needed');
    await expectApiError(api.proposeSession(m2, { scheduled_at: inDays(4), duration_min: 30, agenda: 'More' }), 409, 'NOT_ACTIVE');
  });
});

describe('participant safety', () => {
  it.each([
    ['student', AARAV, MEERA],
    ['mentor', MEERA, AARAV],
  ])('lets a %s report and block the other participant', async (_role, reporter, other) => {
    const mentorship = getDb().mentorships.find((m) => m.student_id === idOf(AARAV) && m.mentor_id === idOf(MEERA))!.id;
    await as(reporter);
    const report = await api.createReport({ reported_user_id: idOf(other), mentorship_id: mentorship, reason: 'Asked for my phone number after I said no, twice.' });
    expect(report.status).toBe('OPEN');
    expect(Object.keys(report)).not.toContain('messages');

    await api.blockUser(idOf(other));
    expect((await api.getMentorship(mentorship)).blocked_by_me).toBe(true);
    await expectApiError(api.postMessage(mentorship, 'Hi'), 409, 'BLOCKED');
    await api.unblockUser(idOf(other));
    expect((await api.getMentorship(mentorship)).blocked_by_me).toBe(false);

    await as(ADMIN);
    const reports = await api.listReports({ status: 'OPEN' });
    expect(reports.some((r) => r.id === report.id)).toBe(true);
  });
});

describe('verification retry (D-11)', () => {
  it('student: reject, edit, resubmit', async () => {
    await asName('Diya Reddy');
    await expectApiError(api.resubmitVerification(), 409, 'NO_EDIT_SINCE_REJECTION');
    const profile = await api.getStudentProfile();
    const tagIds = [...profile.pathways, ...profile.domains, ...profile.skills].map((t) => t.id);
    await api.updateStudentProfile({ level: 'DEGREE', expected_graduation: profile.expected_graduation, summary: 'Corrected level', tag_ids: tagIds });
    const me = await api.resubmitVerification();
    expect(me.verification_status).toBe('PENDING');
    expect(me.rejection_reason).toBeNull();
    await expectApiError(api.resubmitVerification(), 409, 'INVALID_TRANSITION');

    await as(ADMIN);
    expect((await api.getVerificationQueue()).some((q) => q.user.id === me.id && q.resubmitted)).toBe(true);
  });

  it('mentor: reject, edit, resubmit', async () => {
    await asName('Tarun Bhat');
    await expectApiError(api.resubmitVerification(), 409, 'NO_EDIT_SINCE_REJECTION');
    const p = await api.getMentorProfile();
    await api.updateMentorProfile({
      graduation_year: 2024,
      current_role: p.current_role,
      organisation: p.organisation,
      experience: 'Analytics consulting for retail and banking clients since graduating.',
      modes_offered: p.modes_offered,
      tag_ids: [...p.pathways, ...p.domains, ...p.skills].map((t) => t.id),
    });
    expect((await api.resubmitVerification()).verification_status).toBe('PENDING');
    await as(ADMIN);
    expect((await api.getVerificationQueue({ role: 'MENTOR' })).some((q) => q.user.name === 'Tarun Bhat')).toBe(true);
  });
});

describe('automatic verification of new students (D-17)', () => {
  const NEW_STUDENT = '24f1009998@ds.study.iitm.ac.in';
  const FORM = { level: 'DIPLOMA', expected_graduation: '2027', summary: '' } as const;
  const tagOf = (type: string) => getDb().tags.find((t) => t.type === type && t.active)!.id;
  const fillIn = () => api.updateStudentProfile({ ...FORM, tag_ids: [tagOf('PATHWAY'), tagOf('DOMAIN')] });
  const verifications = () => getDb().audit.filter((a) => a.action === 'VERIFY');
  async function switchTo(on: boolean) {
    await as(ADMIN);
    await api.updateSettings({ auto_verify_students: on });
  }

  it('is off by default, and each switch is audited as on or off', async () => {
    await as(ADMIN);
    expect((await api.getSettings()).auto_verify_students).toBe(false);
    await switchTo(true);
    await switchTo(false);
    const rows = getDb().audit.filter((a) => a.action === 'SET auto_verify_students');
    expect(rows.map((a) => [a.from_status, a.to_status])).toEqual([
      ['off', 'on'],
      ['on', 'off'],
    ]);
  });

  it('verifies a new student, as the system, once their profile is filled in', async () => {
    await switchTo(true);
    const signup = await startSignup({ email: NEW_STUDENT, name: 'Asha Rao' });
    const me = await api.register({ google_signup_token: signup.signup_token, ...FORM });
    await api.updateStudentProfile({ ...FORM, tag_ids: [tagOf('PATHWAY')] });
    expect((await api.getMe()).verification_status).toBe('PENDING'); // a pathway alone isn't filled in

    await fillIn();
    expect((await api.getMe()).verification_status).toBe('VERIFIED');
    expect(verifications().at(-1)).toMatchObject({ actor_id: null, entity_id: me.id, reason: expect.stringContaining('D-17') });
    expect((await api.listNotifications())[0]).toMatchObject({ type: 'ACCOUNT_VERIFIED', link: '/mentors' });
  });

  it('leaves new students to an admin while it is off', async () => {
    const signup = await startSignup({ email: NEW_STUDENT, name: 'Asha Rao' });
    await api.register({ google_signup_token: signup.signup_token, ...FORM });
    await fillIn();
    expect((await api.getMe()).verification_status).toBe('PENDING');
  });

  it('leaves students already in the queue, and rejected ones, to an admin', async () => {
    await switchTo(true);
    const before = verifications().length;

    await as(demoEmail('pending')); // Neha, filled in and queued before the switch went on
    const neha = await api.getStudentProfile();
    await api.updateStudentProfile({ ...FORM, tag_ids: [...neha.pathways, ...neha.domains].map((t) => t.id) });
    expect((await api.getMe()).verification_status).toBe('PENDING');

    await asName('Diya Reddy'); // rejected: emptied, resubmitted and filled in again
    await api.updateStudentProfile({ ...FORM, tag_ids: [] });
    await api.resubmitVerification();
    await fillIn();
    expect((await api.getMe()).verification_status).toBe('PENDING');
    expect(verifications()).toHaveLength(before);
  });
});

describe('admin privacy (R9, D-12)', () => {
  it('returns only mentorship_status and agreed_session_count', async () => {
    const m1 = getDb().mentorships.find((m) => m.student_id === idOf(AARAV) && m.mentor_id === idOf(MEERA))!.id;
    await as(ADMIN);
    const view = await api.getMentorshipAsAdmin(m1);
    expect(Object.keys(view).sort()).toEqual(['agreed_session_count', 'mentorship_status']);
    expect(view).toEqual({ mentorship_status: 'ACTIVE', agreed_session_count: 2 });
    await expectApiError(api.getMentorship(m1), 403, 'FORBIDDEN');
  });

  it('never returns another user’s email (R7)', async () => {
    await as(AARAV);
    const payload = JSON.stringify([
      await api.listMentors({ page_size: 50 }),
      await api.listRequests(),
      await api.listMentorships(),
    ]);
    expect(payload).not.toMatch(/@alumni\.example\.com/);
    await as(ADMIN);
    expect(JSON.stringify(await api.listUsers({ page_size: 100 }))).not.toMatch(/@/);
  });
});

describe('mentors looking up mentors (D-15)', () => {
  it('lets a verified mentor list other mentors to refer to, but not open their pages', async () => {
    const me = await as(MEERA);
    const names = (await api.listMentors({ page_size: 50 })).items.map((m) => m.name);
    expect(names).toContain('Rohan Das');
    expect(names).not.toContain(me.name);
    await expectApiError(api.getMentor(idByName('Rohan Das')), 403, 'FORBIDDEN');
  });

  it('refuses mentors who are not verified', async () => {
    for (const name of ['Kabir Shah', 'Tarun Bhat']) {
      await asName(name);
      await expectApiError(api.listMentors(), 403, 'NOT_VERIFIED');
    }
  });
});

describe('mentor suggestions (US-10)', () => {
  it('uses cosine similarity to order equal overlaps and keeps directory ordering', async () => {
    const student = await as(AARAV);
    const db = getDb();
    const tagId = (name: string) => db.tags.find((tag) => tag.name === name)!.id;
    const matches = ['Job', 'Data science', 'Python'].map(tagId);
    const tagsByMentor = new Map([
      [idByName('Ananya Pillai'), [...matches, tagId('Finance')]],
      [idByName('Sana Kapoor'), matches],
      [idByName('Imran Qureshi'), matches],
    ]);
    db.student_profiles.find((profile) => profile.user_id === student.id)!.tag_ids = matches;
    for (const profile of db.mentor_profiles) {
      profile.tag_ids = tagsByMentor.get(profile.user_id) ?? [];
      if (tagsByMentor.has(profile.user_id)) profile.capacity = placesUsed(db, profile.user_id) + 1;
    }

    const suggestions = await api.getMentorSuggestions();
    expect(suggestions.slice(0, 3).map(({ name, score, tier }) => [name, score, tier])).toEqual([
      ['Imran Qureshi', 6, 'STRONG'], ['Sana Kapoor', 6, 'STRONG'], ['Ananya Pillai', 6, 'STRONG'],
    ]);
    // The other open mentors share no tag; some come in through their job title, as related fields.
    expect(suggestions.length).toBeLessThanOrEqual(10);
    expect(new Set(suggestions.slice(3).map((s) => s.tier))).toEqual(new Set(['RELATED']));
    const directory = await api.listMentors({ sort: 'best' });
    expect(directory.items.slice(0, 3).map(({ name }) => name)).toEqual(['Ananya Pillai', 'Imran Qureshi', 'Sana Kapoor']);
  });

  it('uses newly added tags and drops a suggestion when its only shared tag is retired', async () => {
    await as(ADMIN);
    const tag = await api.createTag({ type: 'DOMAIN', name: 'Applied computing' });
    await asName('Imran Qureshi');
    const mentor = await api.getMentorProfile();
    await api.updateMentorProfile({ ...mentor, tag_ids: [tag.id] });
    await as(AARAV);
    const student = await api.getStudentProfile();
    await api.updateStudentProfile({ ...student, tag_ids: [tag.id] });

    expect(await api.getMentorSuggestions()).toMatchObject([
      { name: 'Imran Qureshi', score: 2, reasons: ['Same domain: Applied computing'] },
    ]);

    await as(ADMIN);
    await api.updateTag(tag.id, { name: 'Computing' });
    await as(AARAV);
    expect((await api.getMentorSuggestions())[0]?.reasons).toEqual(['Same domain: Computing']);

    await as(ADMIN);
    await api.updateTag(tag.id, { active: false });
    await as(AARAV);
    expect(await api.getMentorSuggestions()).toEqual([]);
  });
});

describe('request rules', () => {
  it('limits pending requests to 3 (R1)', async () => {
    await as(AARAV);
    const decision = getDb().tags.find((t) => t.name === 'Higher studies')!.id;
    await api.createRequest({ mentor_id: idByName('Imran Qureshi'), decision_tag_id: decision, already_tried: 'Shortlisted programmes.', question: QUESTION, mode: 'ONE_OFF' });
    await expectApiError(
      api.createRequest({ mentor_id: idByName('Sana Kapoor'), decision_tag_id: decision, already_tried: 'Shortlisted programmes.', question: QUESTION, mode: 'ONE_OFF' }),
      409,
      'PENDING_LIMIT',
    );
  });

  it('validates the question length (D-06)', async () => {
    await as(AARAV);
    await expectApiError(
      api.createRequest({ mentor_id: idByName('Imran Qureshi'), decision_tag_id: getDb().tags.find((t) => t.name === 'Job')!.id, already_tried: 'Tried things already.', question: 'Too short', mode: 'ONE_OFF' }),
      400,
      'VALIDATION',
    );
  });

  it('blocks re-requesting for 30 days after a decline (D-03)', async () => {
    await as(AARAV);
    const detail = await api.getMentor(idByName('Arjun Menon'));
    expect(detail.request_eligibility).toMatchObject({ allowed: false, code: 'COOLDOWN' });
  });

  it('refuses an accept over capacity (R3) and from another mentor (403)', async () => {
    const request = getDb().requests.find((r) => r.student_id === idOf(AARAV) && r.mentor_id === idByName('Rohan Das') && r.status === 'PENDING')!;
    await asName('Rohan Das');
    await expectApiError(api.acceptRequest(request.id), 409, 'MENTOR_FULL');
    await as(MEERA);
    await expectApiError(api.acceptRequest(request.id), 403, 'FORBIDDEN');
  });

  it('expires requests after 7 days and refuses accepting them (D-02, R13)', async () => {
    const request = getDb().requests.find((r) => r.student_id === idOf(AARAV) && r.mentor_id === idByName('Kavya Nair'))!;
    clock.advanceDays(8);
    await as(AARAV);
    expect((await api.getRequest(request.id)).status).toBe('EXPIRED');
    await asName('Kavya Nair');
    await expectApiError(api.acceptRequest(request.id), 409, 'INVALID_TRANSITION');
  });

  it('hides a mentor average until 3 ratings (D-07)', async () => {
    await as(AARAV);
    expect((await api.getMentor(idByName('Sana Kapoor'))).rating).toMatchObject({ count: 2, average: null });
    expect((await api.getMentor(idOf(MEERA))).rating).toMatchObject({ count: 7, average: 4.6 });
  });
});

describe('mentor career path', () => {
  const profileInput = async () => {
    const p = await api.getMentorProfile();
    return {
      graduation_year: p.graduation_year,
      current_role: p.current_role,
      organisation: p.organisation,
      experience: p.experience,
      modes_offered: p.modes_offered,
      tag_ids: [...p.pathways, ...p.domains, ...p.skills].map((t) => t.id),
    };
  };
  const step = { kind: 'WORK' as const, title: 'Analyst', organisation: 'Bank', start_year: 2024, end_year: null, summary: '' };

  it('saves the path newest first and shows it to students', async () => {
    await as(MEERA);
    const saved = await api.updateMentorProfile({
      ...(await profileInput()),
      career: [
        { kind: 'STUDY', title: 'MS Data Science', organisation: 'University in Germany', start_year: 2023, end_year: 2025, summary: '' },
        { kind: 'WORK', title: 'Machine learning engineer', organisation: 'Health-tech company', start_year: 2025, end_year: null, summary: 'Models in production.' },
      ],
    });
    expect(saved.career.map((c) => c.title)).toEqual(['Machine learning engineer', 'MS Data Science']);
    await as(AARAV);
    expect((await api.getMentor(idOf(MEERA))).career.map((c) => c.title)).toEqual(['Machine learning engineer', 'MS Data Science']);
  });

  it('keeps the path when the field is left out', async () => {
    await as(MEERA);
    const before = (await api.getMentorProfile()).career;
    expect(before.length).toBeGreaterThan(1);
    expect((await api.updateMentorProfile(await profileInput())).career).toEqual(before);
  });

  it('refuses an end year before the start, and more than 8 steps', async () => {
    await as(MEERA);
    const input = await profileInput();
    await expectApiError(api.updateMentorProfile({ ...input, career: [{ ...step, start_year: 2024, end_year: 2022 }] }), 400, 'VALIDATION');
    await expectApiError(api.updateMentorProfile({ ...input, career: Array.from({ length: 9 }, () => step) }), 400, 'VALIDATION');
  });

  it('starts a new mentor with their current role', async () => {
    const signup = await startSignup({ email: 'test.mentor@alumni.iitm.ac.in', name: 'Test Mentor' });
    await api.applyAsMentor({
      google_signup_token: signup.signup_token, graduation_year: 2024,
      current_role: 'MS Statistics student', organisation: 'University in India',
      experience: 'Happy to talk about statistics programmes in India.', modes_offered: 'BOTH', confirms_graduate: true,
    });
    expect((await api.getMentorProfile()).career).toEqual([
      { kind: 'STUDY', title: 'MS Statistics student', organisation: 'University in India', start_year: 2024, end_year: null, summary: '' },
    ]);
  });
});

describe('admin performance insights', () => {
  const ORDER = { HIGH: 0, LOW: 1, STEADY: 2, NEW: 3 } as const;

  it('bands mentors on ratings and replies, highlighted bands first', async () => {
    await as(ADMIN);
    const { mentors } = await api.getPerformance();
    const row = (name: string) => mentors.find((r) => r.mentor.name === name);
    expect(row('Meera Iyer')).toMatchObject({ band: 'HIGH', rating: { count: 7, average: 4.6 }, reply_rate: 1 });
    expect(row('Priya Sharma')).toMatchObject({ band: 'LOW', requests_answered: 0, requests_expired: 2, reply_rate: 0 });
    expect(row('Sana Kapoor')).toMatchObject({ band: 'NEW', rating: { count: 2, average: null } });
    expect(mentors.some((r) => r.band === 'LOW' && r.rating.average !== null && r.rating.average < 3.5)).toBe(true);
    const order = mentors.map((r) => ORDER[r.band]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('bands students by their Progress Index, with its reasons', async () => {
    await as(ADMIN);
    const { students } = await api.getPerformance();
    expect(students.every((row) => row.recent_activity.length === 30)).toBe(true);
    const row = (name: string) => students.find((r) => r.student.name === name)!;
    // 3 of 3 sessions, all proposed by her mentor, and three 5s from mentors, more active lately.
    expect(row('Nandini Reddy')).toMatchObject({ band: 'STEADY', progress: { index: 68, trend: 'UP', flags: [] } });
    expect(row('Nandini Reddy').reasons).toEqual([
      'Attended 3 of 3 agreed sessions',
      'Mentors rate them 5.0 on average (3 ratings)',
      'Proposed 0 of 3 agreed sessions',
      'More active than a month ago',
    ]);
    // One session and one mentor rating are too little to judge, whatever the index.
    expect(row('Aarav Sen')).toMatchObject({ band: 'NEW', progress: { index: 56 }, sessions_completed: 1, feedback_given: 0 });
    expect(row('Devika Rajan')).toMatchObject({ band: 'NEW', progress: { index: null, trend: null } });
    // A held and a missed session, and weeks of little else.
    expect(students.find((r) => r.sessions_completed === 1 && r.sessions_missed === 1)).toMatchObject({ band: 'LOW', attendance: 0.5 });
    const order = students.map((r) => ORDER[r.band]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('follows students as weeks pass, but not once their mentorship has finished', async () => {
    await as(ADMIN);
    const row = async (name: string) => (await api.getPerformance()).students.find((r) => r.student.name === name)!;
    expect(await row('Pallavi Naidu')).toMatchObject({ band: 'STEADY', progress: { index: 66 } });
    clock.advanceDays(70); // Ten silent weeks.
    const quiet = await row('Pallavi Naidu');
    expect(quiet).toMatchObject({ band: 'LOW', progress: { index: 43, trend: 'DOWN', engagement: 0.023 } }); // The EWMA decays towards 0.
    expect(quiet.reasons[0]).toBe('Little activity in recent weeks');
    // Nandini's mentorship is complete, so her weeks stop where it ended. The platform's median activity fell as
    // everyone went quiet, and hers is measured against it, so her index rises a little.
    expect(await row('Nandini Reddy')).toMatchObject({ band: 'STEADY', progress: { index: 72, flags: [] } });
    const lines = (await api.exportInsightsCsv()).split('\n');
    expect(lines).toContain('student progress index,Pallavi Naidu,43');
  });

  it('narrows to the period', async () => {
    await as(ADMIN);
    const all = (await api.getPerformance({ period: 'all' })).mentors.find((r) => r.mentor.name === 'Meera Iyer');
    const recent = (await api.getPerformance({ period: '30d' })).mentors.find((r) => r.mentor.name === 'Meera Iyer');
    expect(recent!.rating.count).toBeLessThan(all!.rating.count);
  });

  it('exports text a spreadsheet shows as written', async () => {
    await as(AARAV);
    await api.updateMe({ name: '=1+1' });
    await as(ADMIN);
    const lines = (await api.exportInsightsCsv()).split('\n');
    expect(lines).toContain("student performance,'=1+1,NEW"); // Not run as a formula.
    expect(lines.find((line) => line.startsWith('mentor load,Meera Iyer,'))).toMatch(/,\d of \d$/); // Not 1/2, which reads as a date.
  });

  it('is admin-only and carries no message, note or feedback text (D-12, R7)', async () => {
    await as(AARAV);
    await expectApiError(api.getPerformance(), 403, 'FORBIDDEN');
    await as(ADMIN);
    const json = JSON.stringify(await api.getPerformance());
    const db = getDb();
    for (const m of db.messages) expect(json).not.toContain(m.body);
    for (const s of db.sessions) {
      expect(json).not.toContain(s.agenda);
      if (s.shared_notes) expect(json).not.toContain(s.shared_notes);
    }
    for (const f of db.feedback) if (f.comment) expect(json).not.toContain(f.comment);
    expect(json).not.toContain('@');
  });
});

describe('sign-ins and activity (D-16)', () => {
  const NEW_STUDENT = { email: '24f1009999@ds.study.iitm.ac.in', name: 'Asha Rao' };
  const signUp = async () => {
    const signup = await startSignup(NEW_STUDENT);
    return api.register({ google_signup_token: signup.signup_token, level: 'DIPLOMA', expected_graduation: '2027' });
  };
  const signInsOf = (id: number) => getDb().sign_ins.filter((s) => s.user_id === id);

  beforeEach(() => {
    // 01:30 on Saturday 12 December in India, while it's still the 11th in UTC.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-11T20:00:00Z'));
    resetDb();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves who signed in and when, on every sign-in and sign-up, but not a refused one', async () => {
    const aarav = idOf(AARAV);
    const before = signInsOf(aarav).length;
    await as(AARAV);
    expect(signInsOf(aarav)).toHaveLength(before + 1);
    const saved = signInsOf(aarav).at(-1)!;
    expect(Object.keys(saved).sort()).toEqual(['id', 'signed_in_at', 'user_id']);
    expect(saved.signed_in_at).toBe(clock.nowIso());

    expect(signInsOf((await signUp()).id)).toHaveLength(1);

    const yash = getDb().users.find((u) => u.name === 'Yash Mishra')!;
    await expectApiError(google({ email: yash.email }), 403, 'ACCOUNT_SUSPENDED');
    expect(signInsOf(yash.id)).toHaveLength(0);
  });

  it('seeds sign-ins only for accounts that can sign in, never before the account existed', () => {
    const db = getDb();
    expect(db.sign_ins.length).toBeGreaterThan(0);
    for (const s of db.sign_ins) {
      const user = db.users.find((u) => u.id === s.user_id)!;
      expect(user.account_status).toBe('ACTIVE');
      expect(s.signed_in_at >= user.created_at).toBe(true);
      expect(s.signed_in_at <= clock.nowIso()).toBe(true);
    }
  });

  it('deletes sign-ins once they are 90 days old', async () => {
    const aarav = idOf(AARAV);
    getDb().sign_ins = [
      { id: 1, user_id: aarav, signed_in_at: inDays(-SIGN_IN_KEEP_DAYS - 0.01) },
      { id: 2, user_id: aarav, signed_in_at: inDays(-SIGN_IN_KEEP_DAYS + 1) },
    ];
    await as(ADMIN); // The sweep runs before every call.
    expect(signInsOf(aarav).map((s) => s.id)).toEqual([2]);
  });

  it('counts each student once a day, by the day in India', async () => {
    getDb().sign_ins = [];
    await as(AARAV);
    vi.setSystemTime(new Date('2026-12-12T06:30:00Z')); // Noon in India, the same day.
    await as(AARAV);
    await as(demoEmail('pending')); // Students waiting for verification count too.
    await as(MEERA); // Mentors and admins don't.
    await as(ADMIN);

    const activity = await api.getActivity();
    expect(activity.student_sign_ins).toHaveLength(30);
    expect(activity.student_sign_ins[0]!.date).toBe('2026-11-13');
    expect(activity.student_sign_ins.slice(-2)).toEqual([
      { date: '2026-12-11', count: 0 },
      { date: '2026-12-12', count: 2 },
    ]);
    expect(activity.students_signed_in).toBe(2);
    const students = getDb().users.filter((u) => u.role === 'STUDENT');
    expect(activity.students_total).toBe(students.filter((u) => u.account_status === 'ACTIVE').length);
    expect(activity.students_total).toBeLessThan(students.length); // Suspended students can't sign in.
  });

  it("counts each week's sign-ups, verifications, requests and agreed sessions, weeks starting on Monday", async () => {
    await as(ADMIN);
    const before = await api.getActivity();
    expect(before.weeks).toHaveLength(12);
    expect(before.weeks[0]!.week_start).toBe('2026-09-21');
    expect(before.weeks.at(-1)!.week_start).toBe('2026-12-07');

    const asha = await signUp();
    const { mentorshipId, imranEmail } = await freshOneOff(); // One request.
    await as(AARAV);
    const proposed = await api.proposeSession(mentorshipId, { scheduled_at: inDays(2), duration_min: 30, agenda: 'Call' });
    await as(imranEmail);
    await api.confirmSession(proposed.id);
    await as(ADMIN);
    await api.verifyUser(idOf(demoEmail('pending')));
    expect(asha.verification_status).toBe('PENDING'); // Not verified, but signed up.

    const week = before.weeks.at(-1)!;
    expect((await api.getActivity()).weeks.at(-1)).toEqual({
      ...week,
      sign_ups: week.sign_ups + 1,
      verified: week.verified + 1,
      requests: week.requests + 1,
      sessions: week.sessions + 1,
    });
  });

  it('is admin-only, and the CSV export carries the same counts', async () => {
    await as(AARAV);
    await expectApiError(api.getActivity(), 403, 'FORBIDDEN');
    await as(ADMIN);
    const activity = await api.getActivity();
    const lines = (await api.exportInsightsCsv()).split('\n');
    expect(lines).toContain(`activity,"students signed in, last 30 days",${activity.students_signed_in}`);
    expect(lines).toContain(`activity,student accounts,${activity.students_total}`);
    expect(lines).toContain(`students signing in,2026-12-12,${activity.student_sign_ins.at(-1)!.count}`);
    expect(lines).toContain(`weekly activity,week of 2026-12-07: agreed sessions,${activity.weeks.at(-1)!.sessions}`);
    expect(lines.filter((line) => line.startsWith('students signing in,'))).toHaveLength(30);
    expect(lines.filter((line) => line.startsWith('weekly activity,'))).toHaveLength(48);
  });
});

describe('student experience timeline', () => {
  it('saves newest first and shows it to a linked mentor', async () => {
    const me = await as(AARAV);
    const profile = await api.getStudentProfile();
    const intern = { kind: 'WORK', title: 'Data analyst intern', organisation: 'Retail company', start_year: 2024, end_year: 2024, summary: '' } as const;
    const study = { kind: 'STUDY', title: 'BS in Data Science', organisation: 'IIT Madras', start_year: 2022, end_year: null, summary: '' } as const;
    const saved = await api.updateStudentProfile({
      level: profile.level,
      expected_graduation: profile.expected_graduation,
      summary: profile.summary,
      career: [intern, study],
      tag_ids: [...profile.pathways, ...profile.domains, ...profile.skills].map((t) => t.id),
    });
    expect(saved.career.map((c) => c.title)).toEqual(['BS in Data Science', 'Data analyst intern']);

    await as(MEERA); // Meera mentors Aarav, so she may see his profile.
    expect((await api.getStudent(me.id)).career.map((c) => c.title)).toEqual(['BS in Data Science', 'Data analyst intern']);
  });
});

describe('profile links', () => {
  it('saves https links on the right sites, refuses others, and shows them to a linked mentor', async () => {
    const me = await as(AARAV);
    const p = await api.getStudentProfile();
    const base = { level: p.level, expected_graduation: p.expected_graduation, summary: p.summary, tag_ids: [...p.pathways, ...p.domains, ...p.skills].map((t) => t.id) };
    const saved = await api.updateStudentProfile({ ...base, linkedin_url: 'https://www.linkedin.com/in/aarav-sen', github_url: 'https://github.com/aaravsen' });
    expect([saved.linkedin_url, saved.github_url, saved.cv_url]).toEqual(['https://www.linkedin.com/in/aarav-sen', 'https://github.com/aaravsen', null]);
    await expectApiError(api.updateStudentProfile({ ...base, github_url: 'https://gitlab.com/aarav' }), 400, 'VALIDATION');
    await expectApiError(api.updateStudentProfile({ ...base, cv_url: 'javascript:alert(1)' }), 400, 'VALIDATION');
    // Left out: kept. Empty: cleared.
    expect((await api.updateStudentProfile({ ...base, github_url: '' })).linkedin_url).toBe('https://www.linkedin.com/in/aarav-sen');

    await as(MEERA);
    const seen = await api.getStudent(me.id);
    expect([seen.linkedin_url, seen.github_url]).toEqual(['https://www.linkedin.com/in/aarav-sen', null]);
  });
});

describe('possible duplicate tags', () => {
  const tagNamed = (name: string) => getDb().tags.find((t) => t.name === name)!;
  const uses = (id: number) =>
    [...getDb().student_profiles, ...getDb().mentor_profiles].filter((p) => p.tag_ids.includes(id)).length;

  it('lists pairs by type with their uses, the more used first', async () => {
    await as(ADMIN);
    expect(await api.listTagDuplicates()).toEqual([]); // The demo tags have none.
    const python = tagNamed('Python');
    const pythons = await api.createTag({ type: 'SKILL', name: 'Pythons' });
    await api.createTag({ type: 'DOMAIN', name: 'Pythons' }); // Another type: never paired with the skill.
    const sqls = await api.createTag({ type: 'SKILL', name: 'SQLs' });
    await api.updateTag(sqls.id, { active: false }); // Inactive tags aren't listed.
    expect(await api.listTagDuplicates()).toEqual([
      {
        tags: [{ ...python, uses: uses(python.id) }, { ...pythons, uses: 0 }],
        signal: 'SAME_TERM',
        score: 1,
      },
    ]);
  });

  it('leaves out a pair marked as not the same', async () => {
    await as(ADMIN);
    const java = await api.createTag({ type: 'SKILL', name: 'Java' });
    const javascript = await api.createTag({ type: 'SKILL', name: 'JavaScript' });
    expect((await api.listTagDuplicates()).map((d) => d.signal)).toEqual(['SHORTENED']);
    await api.dismissTagDuplicate([javascript.id, java.id]);
    await api.dismissTagDuplicate([java.id, javascript.id]); // Saying it twice is fine.
    expect(getDb().tag_dismissals).toHaveLength(1);
    expect(await api.listTagDuplicates()).toEqual([]);
    await expectApiError(api.dismissTagDuplicate([java.id, java.id]), 400, 'VALIDATION');
    await expectApiError(api.dismissTagDuplicate([java.id, tagNamed('Job').id]), 400, 'VALIDATION');
    await expectApiError(api.dismissTagDuplicate([java.id, 9999]), 404, 'NOT_FOUND');
  });

  it('merges a tag: profiles and requests move, and the merged tag is switched off and audited', async () => {
    await as(ADMIN);
    const job = tagNamed('Job');
    const jobs = await api.createTag({ type: 'PATHWAY', name: 'Jobs' });
    const aarav = getDb().student_profiles.find((p) => p.user_id === idOf(AARAV))!;
    const meera = getDb().mentor_profiles.find((p) => p.user_id === idOf(MEERA))!;
    aarav.tag_ids = [...aarav.tag_ids.filter((id) => id !== job.id), jobs.id];
    meera.tag_ids = [...new Set([...meera.tag_ids, job.id, jobs.id])];
    const request = getDb().requests[0]!;
    request.decision_tag_id = jobs.id;

    const result = await api.mergeTag(jobs.id, job.id);
    expect(result).toEqual({ kept: job, merged: { ...jobs, active: false }, profiles_moved: 1 });
    expect(aarav.tag_ids.filter((id) => id === job.id || id === jobs.id)).toEqual([job.id]);
    expect(meera.tag_ids.filter((id) => id === job.id || id === jobs.id)).toEqual([job.id]);
    expect(request.decision_tag_id).toBe(job.id);
    expect(getDb().audit.at(-1)).toMatchObject({
      entity_id: jobs.id, action: 'MERGE', from_status: 'Jobs', to_status: 'Job', reason: `Merged into tag ${job.id}; 1 profiles moved.`,
    });
  });

  it('leads a student who types a merged term to the kept tag, until the merged tag is switched back on', async () => {
    await as(ADMIN);
    const golang = await api.createTag({ type: 'SKILL', name: 'Golang' });
    const go = await api.createTag({ type: 'SKILL', name: 'Go' });
    await api.mergeTag(golang.id, go.id);
    // Merging Go on into a third tag carries Golang with it.
    const goLanguage = await api.createTag({ type: 'SKILL', name: 'Go language' });
    await api.mergeTag(go.id, goLanguage.id);
    await as(AARAV);
    expect((await api.addStudentTerm({ type: 'SKILL', name: 'golang' })).id).toBe(goLanguage.id);

    await as(ADMIN);
    await api.updateTag(golang.id, { active: true });
    await as(AARAV);
    expect((await api.addStudentTerm({ type: 'SKILL', name: 'golang' })).id).toBe(golang.id);
  });

  it('merges only two tags of one type into an active one, and only for admins', async () => {
    await as(ADMIN);
    const python = tagNamed('Python');
    const sql = tagNamed('SQL');
    await expectApiError(api.mergeTag(python.id, python.id), 400, 'VALIDATION');
    await expectApiError(api.mergeTag(python.id, tagNamed('Job').id), 400, 'VALIDATION');
    await expectApiError(api.mergeTag(python.id, 9999), 404, 'NOT_FOUND');
    await api.updateTag(sql.id, { active: false });
    await expectApiError(api.mergeTag(python.id, sql.id), 409, 'TAG_INACTIVE');
    await as(AARAV);
    await expectApiError(api.listTagDuplicates(), 403, 'FORBIDDEN');
    await expectApiError(api.mergeTag(python.id, sql.id), 403, 'FORBIDDEN');
    await expectApiError(api.dismissTagDuplicate([python.id, sql.id]), 403, 'FORBIDDEN');
  });
});

describe('matching a term a student types', () => {
  const matches = async (q: string, type: 'DOMAIN' | 'SKILL' = 'SKILL') => {
    const { term, can_add, suggestions } = await api.matchStudentTerm({ type, q });
    return [term, can_add, suggestions.map((t) => t.name)];
  };

  it('ranks the same term, then names and words that start with the text, then lookalikes', async () => {
    await as(AARAV);
    expect(await matches('ml')).toEqual(['Machine learning', false, ['Machine learning']]);
    expect(await matches('s')).toEqual([null, false, ['SQL', 'Statistics', 'System design']]);
    expect(await matches('des')).toEqual(['Des', true, ['System design']]);
    expect(await matches('Machne learning')).toEqual(['Machne learning', true, ['Machine learning']]);
    expect(await matches('interview preparation')).toEqual(['Interview preparation', true, ['Interview prep']]);
    expect(await matches('golang')).toEqual(['Golang', true, []]);
    expect(await matches('   ')).toEqual([null, false, []]);
    expect(await matches('python', 'DOMAIN')).toEqual(['Python', true, []]);
  });

  it('neither offers nor adds a retired term, and leads a merged one to the kept tag', async () => {
    await as(AARAV);
    expect(await matches('blockchain', 'DOMAIN')).toEqual(['Blockchain', false, []]);
    await as(ADMIN);
    const golang = await api.createTag({ type: 'SKILL', name: 'Golang' });
    const go = await api.createTag({ type: 'SKILL', name: 'Go' });
    await api.mergeTag(golang.id, go.id);
    await as(AARAV);
    expect(await matches('golang')).toEqual(['Golang', false, ['Go']]);
  });

  it('is for students, about interests and skills', async () => {
    await as(AARAV);
    await expectApiError(api.matchStudentTerm({ type: 'PATHWAY' as 'SKILL', q: 'job' }), 400, 'VALIDATION');
    await expectApiError(api.matchStudentTerm({ type: 'SKILL', q: 'x'.repeat(161) }), 400, 'VALIDATION');
    await as(MEERA);
    await expectApiError(api.matchStudentTerm({ type: 'SKILL', q: 'py' }), 403, 'FORBIDDEN');
  });
});
