// What the mock backend refuses, and why. api.test.ts covers the main flows; this file
// covers the checks that stop a request going through: bad input, the wrong person, or
// the wrong status. Each one mirrors a rule the real backend enforces.
import { beforeEach, describe, expect, it } from 'vitest';
import { ApiError } from '@/api/errors';
import { mockApi as api } from '@/mocks/api';
import { clock } from '@/mocks/clock';
import { getDb, resetDb } from '@/mocks/core';
import { mockGoogleCredential, type MockGoogleAccount } from '@/mocks/google';
import { DEMO_ACCOUNTS } from '@/mocks/seed';

const demoEmail = (key: (typeof DEMO_ACCOUNTS)[number]['key']) => DEMO_ACCOUNTS.find((a) => a.key === key)!.email;
const AARAV = demoEmail('student');
const MEERA = demoEmail('mentor');
const ADMIN = demoEmail('admin');

const userNamed = (name: string) => {
  const user = getDb().users.find((u) => u.name === name);
  if (!user) throw new Error(`No seed user ${name}`);
  return user;
};
const idByName = (name: string) => userNamed(name).id;
const session = (id: number) => getDb().sessions.find((s) => s.id === id)!;
const google = (account: MockGoogleAccount) => api.signInWithGoogle({ credential: mockGoogleCredential(account) });
async function as(email: string) {
  const result = await google({ email });
  if (result.status !== 'LOGGED_IN') throw new Error(`No account for ${email}`);
  return result.user;
}
const asName = (name: string) => as(userNamed(name).email);
const inDays = (days: number) => new Date(clock.now().getTime() + days * 86_400_000).toISOString();

async function expectApiError(promise: Promise<unknown>, status: number, code: string, field?: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ status, code });
  if (field) expect(Object.keys((error as ApiError).fields ?? {})).toContain(field);
}

// Seed facts used below: Aarav has an ongoing mentorship with Meera (1) and a one-off with
// Vikram (2). In mentorship 1, session 1 is completed, session 2 is scheduled (Meera proposed
// it) and session 3 is proposed by Aarav. Aarav's requests: 1 to Rohan (pending), 3 to Meera
// (accepted), 4 to Arjun (declined).
const QUESTION = 'What should I prepare for backend interviews, and how did you decide which companies to apply to first?';
const JOB = 1;
const request = (mentor: string, mode: 'ONE_OFF' | 'ONGOING' = 'ONE_OFF') => ({
  mentor_id: idByName(mentor),
  decision_tag_id: JOB,
  already_tried: 'Read two interview guides and practised problems.',
  question: QUESTION,
  mode,
});

beforeEach(() => {
  clock.reset();
  resetDb();
});

describe('sign-in edge cases', () => {
  it('refuses an email that is already linked to another Google account', async () => {
    userNamed('Aarav Sen').google_sub = 'some-other-google-account';
    await expectApiError(google({ email: AARAV }), 409, 'EMAIL_TAKEN');
  });

  it('does not offer sign-up to an admin address with no account', async () => {
    getDb().users = getDb().users.filter((u) => u.email !== ADMIN);
    await expectApiError(google({ email: ADMIN }), 403, 'EMAIL_NOT_ALLOWED');
  });

  it("refuses an account whose role no longer matches its email's", async () => {
    // A student address can only sign in as a student.
    userNamed('Aarav Sen').role = 'MENTOR';
    await expectApiError(google({ email: AARAV }), 403, 'EMAIL_NOT_ALLOWED');
  });

  it('checks the sign-up forms', async () => {
    const student = await google({ email: '24f1008888@ds.study.iitm.ac.in' });
    if (student.status !== 'SIGNUP_REQUIRED') throw new Error('expected a sign-up');
    await expectApiError(api.register({ google_signup_token: student.signup_token, level: 'PHD' as never, expected_graduation: '2027' }), 400, 'VALIDATION', 'level');

    const mentor = await google({ email: 'new.mentor@alumni.iitm.ac.in' });
    if (mentor.status !== 'SIGNUP_REQUIRED') throw new Error('expected a sign-up');
    const form = {
      google_signup_token: mentor.signup_token,
      confirms_graduate: true,
      graduation_year: 2023,
      current_role: 'Data analyst',
      organisation: 'Acme',
      experience: 'Two years in analytics, mostly SQL and dashboards.',
      modes_offered: 'BOTH' as const,
    };
    await expectApiError(api.applyAsMentor({ ...form, confirms_graduate: false }), 400, 'VALIDATION', 'confirms_graduate');
    await expectApiError(api.applyAsMentor({ ...form, modes_offered: 'WEEKLY' as never }), 400, 'VALIDATION', 'modes_offered');
    // Nothing was created by the refused attempts.
    expect(getDb().users.some((u) => u.email === 'new.mentor@alumni.iitm.ac.in')).toBe(false);
  });
});

describe('account status changes', () => {
  it('only deactivates an active account', async () => {
    await as(AARAV);
    userNamed('Aarav Sen').account_status = 'SUSPENDED';
    await expectApiError(api.deactivateMe(), 409, 'INVALID_TRANSITION');
  });

  it('only verifies or rejects someone who is waiting', async () => {
    await as(ADMIN);
    const aarav = idByName('Aarav Sen'); // already verified
    await expectApiError(api.verifyUser(aarav), 409, 'INVALID_TRANSITION');
    await expectApiError(api.rejectUser(aarav, 'Not an IITM student'), 409, 'INVALID_TRANSITION');
  });

  it('only suspends active students and mentors, and only reinstates suspended ones', async () => {
    const admin = await as(ADMIN);
    await expectApiError(api.suspendUser(admin.id), 403, 'FORBIDDEN');
    await expectApiError(api.suspendUser(idByName('Yash Mishra')), 409, 'INVALID_TRANSITION'); // already suspended
    await expectApiError(api.reinstateUser(idByName('Aarav Sen')), 409, 'INVALID_TRANSITION'); // not suspended
  });

  it('cancels the requests waiting for a suspended mentor, and tells the student', async () => {
    const cancelledNotes = () => getDb().notifications.filter((n) => n.user_id === idByName('Aarav Sen') && n.title === 'A request was cancelled');
    expect(cancelledNotes()).toHaveLength(0);
    await as(ADMIN);
    await api.suspendUser(idByName('Rohan Das')); // Aarav's request 1 is waiting for Rohan
    expect(getDb().requests.find((r) => r.id === 1)!.status).toBe('CANCELLED');
    expect(cancelledNotes()).toHaveLength(1);
  });

  it('cancels a suspended student’s requests without notifying the mentors', async () => {
    const rohan = idByName('Rohan Das');
    await as(ADMIN);
    await api.suspendUser(idByName('Aarav Sen'));
    expect(getDb().requests.find((r) => r.id === 1)!.status).toBe('CANCELLED');
    expect(getDb().notifications.filter((n) => n.user_id === rohan && n.title === 'A request was cancelled')).toHaveLength(0);
  });

  it('only hides mentor profiles', async () => {
    await as(ADMIN);
    await expectApiError(api.hideProfile(idByName('Aarav Sen')), 400, 'VALIDATION');
  });
});

describe('profile forms', () => {
  async function studentForm() {
    await as(AARAV);
    const p = await api.getStudentProfile();
    return { level: p.level, expected_graduation: p.expected_graduation, summary: p.summary, tag_ids: [...p.pathways, ...p.domains, ...p.skills].map((t) => t.id) };
  }

  it('checks the student level', async () => {
    const form = await studentForm();
    await expectApiError(api.updateStudentProfile({ ...form, level: 'PHD' as never }), 400, 'VALIDATION', 'level');
  });

  it('only takes active tags from the list', async () => {
    const form = await studentForm();
    const blockchain = getDb().tags.find((t) => t.name === 'Blockchain')!; // switched off by an admin
    await expectApiError(api.updateStudentProfile({ ...form, tag_ids: [blockchain.id] }), 400, 'VALIDATION', 'tag_ids');
    await expectApiError(api.updateStudentProfile({ ...form, tag_ids: [9999] }), 400, 'VALIDATION', 'tag_ids');
    await expectApiError(api.updateStudentProfile({ ...form, tag_ids: 'Python' as never }), 400, 'VALIDATION', 'tag_ids');
  });

  it('refuses links that are not full https addresses, or are too long', async () => {
    const form = await studentForm();
    await expectApiError(api.updateStudentProfile({ ...form, cv_url: 'my-cv.pdf' }), 400, 'VALIDATION', 'cv_url');
    await expectApiError(api.updateStudentProfile({ ...form, cv_url: 'http://example.com/cv.pdf' }), 400, 'VALIDATION', 'cv_url');
    await expectApiError(api.updateStudentProfile({ ...form, cv_url: `https://example.com/${'a'.repeat(300)}` }), 400, 'VALIDATION', 'cv_url');
  });

  it('checks the career path', async () => {
    const form = await studentForm();
    await expectApiError(api.updateStudentProfile({ ...form, career: 'Intern at Acme' as never }), 400, 'VALIDATION', 'career');
    const step = { kind: 'HOBBY', title: 'Intern', organisation: 'Acme', start_year: 2024, end_year: null, summary: '' };
    await expectApiError(api.updateStudentProfile({ ...form, career: [step as never] }), 400, 'VALIDATION', 'career.0.kind');
  });

  it('checks what a mentor offers', async () => {
    await as(MEERA);
    const p = await api.getMentorProfile();
    const form = {
      graduation_year: p.graduation_year,
      current_role: p.current_role,
      organisation: p.organisation,
      experience: p.experience,
      modes_offered: 'WEEKLY' as never,
      tag_ids: [...p.pathways, ...p.domains, ...p.skills].map((t) => t.id),
    };
    await expectApiError(api.updateMentorProfile(form), 400, 'VALIDATION', 'modes_offered');
  });
});

describe('who can see whom', () => {
  it('shows a mentor only the students who asked them', async () => {
    await as(MEERA);
    await expectApiError(api.getStudent(idByName('Rohan Das')), 404, 'NOT_FOUND'); // a mentor, not a student
    await expectApiError(api.getStudent(idByName('Pooja Lal')), 403, 'FORBIDDEN'); // Rohan's mentee
  });

  it('does not open a non-mentor as a mentor profile, even for an admin', async () => {
    await as(ADMIN);
    await expectApiError(api.getMentor(idByName('Aarav Sen')), 404, 'NOT_FOUND');
  });

  it("keeps other people's requests and mentorships private", async () => {
    await as(MEERA);
    await expectApiError(api.getRequest(1), 404, 'NOT_FOUND'); // Aarav to Rohan
    await expectApiError(api.getRequest(9999), 404, 'NOT_FOUND');
    await expectApiError(api.getMentorship(7), 404, 'NOT_FOUND'); // Pooja and Rohan
    await expectApiError(api.confirmSession(9999), 404, 'NOT_FOUND');
  });

  it("does not let anyone mark another user's notification", async () => {
    await as(AARAV);
    const meeras = getDb().notifications.find((n) => n.user_id === idByName('Meera Iyer'))!;
    await expectApiError(api.markNotificationRead(meeras.id), 404, 'NOT_FOUND');
    expect(meeras.read_at).toBeNull();
  });
});

describe('mentor search', () => {
  it('sorts by most recent graduates', async () => {
    await as(AARAV);
    const page = await api.listMentors({ sort: 'recent', page_size: 50 });
    const years = page.items.map((m) => m.graduation_year);
    expect(years).toEqual([...years].sort((a, b) => b - a));
  });

  it('suggests nobody to a student with no profile to match on', async () => {
    const aarav = await as(AARAV);
    getDb().student_profiles = getDb().student_profiles.filter((p) => p.user_id !== aarav.id);
    expect(await api.getMentorSuggestions()).toEqual([]);
  });
});

describe('whether a student may ask this mentor', () => {
  const eligibility = async (mentor: string) => (await api.getMentor(idByName(mentor))).request_eligibility;

  it('waits for the student to be verified', async () => {
    await asName('Neha Bose'); // pending verification
    expect(await eligibility('Imran Qureshi')).toMatchObject({ allowed: false, code: 'NOT_VERIFIED' });
  });

  it('needs an active account', async () => {
    await as(AARAV);
    userNamed('Aarav Sen').account_status = 'SUSPENDED';
    expect(await eligibility('Imran Qureshi')).toMatchObject({ allowed: false, code: 'ACCOUNT_SUSPENDED' });
  });

  it('is closed once either side has blocked the other', async () => {
    await as(AARAV);
    await api.blockUser(idByName('Imran Qureshi'));
    expect(await eligibility('Imran Qureshi')).toMatchObject({ allowed: false, code: 'BLOCKED' });
  });

  it("respects a mentor who isn't taking requests", async () => {
    await as(AARAV);
    expect(await eligibility('Sneha Kulkarni')).toMatchObject({ allowed: false, code: 'NOT_ACCEPTING' });
  });
});

describe('sending a request', () => {
  it('needs a verified student', async () => {
    await asName('Neha Bose');
    await expectApiError(api.createRequest(request('Imran Qureshi')), 403, 'NOT_VERIFIED');
  });

  it('checks the form', async () => {
    await as(AARAV);
    const domainTag = getDb().tags.find((t) => t.type === 'DOMAIN')!.id; // not a decision
    await expectApiError(api.createRequest({ ...request('Imran Qureshi'), decision_tag_id: domainTag }), 400, 'VALIDATION', 'decision_tag_id');
    await expectApiError(api.createRequest({ ...request('Imran Qureshi'), mode: 'WEEKLY' as never }), 400, 'VALIDATION', 'mode');
  });

  it('only goes to a discoverable mentor, for help they offer', async () => {
    await as(AARAV);
    await expectApiError(api.createRequest(request('Bhavna Desai')), 404, 'NOT_FOUND'); // hidden by an admin
    await expectApiError(api.createRequest(request('Gita Murthy', 'ONE_OFF')), 400, 'VALIDATION', 'mode'); // ongoing only
  });

  it('stops at the ongoing mentorship limit', async () => {
    await as(AARAV); // already mentored by Meera, ongoing
    getDb().settings.ongoing_mentorship_limit = 1;
    await expectApiError(api.createRequest(request('Imran Qureshi', 'ONGOING')), 409, 'ONGOING_LIMIT');
    // A one-off call is still allowed.
    expect((await api.createRequest(request('Imran Qureshi', 'ONE_OFF'))).status).toBe('PENDING');
  });
});

describe('answering a request', () => {
  it('does not accept an ongoing request past the student’s limit', async () => {
    await asName('Rohan Das');
    getDb().settings.ongoing_mentorship_limit = 1; // Aarav already has Meera
    getDb().mentor_profiles.find((p) => p.user_id === idByName('Rohan Das'))!.capacity = 3; // room to spare
    await expectApiError(api.acceptRequest(1), 409, 'ONGOING_LIMIT');
    expect(getDb().requests.find((r) => r.id === 1)!.status).toBe('PENDING');
  });

  it('only lets the mentor asked decline, with a listed reason and a real referral', async () => {
    await as(MEERA);
    await expectApiError(api.declineRequest(1, { reason: 'NO_TIME' }), 403, 'FORBIDDEN');

    await asName('Rohan Das');
    await expectApiError(api.declineRequest(1, { reason: 'BUSY' as never }), 400, 'VALIDATION', 'reason');
    await expectApiError(api.declineRequest(1, { reason: 'OUTSIDE_EXPERIENCE', referred_mentor_id: idByName('Rohan Das') }), 400, 'VALIDATION', 'referred_mentor_id');
    await expectApiError(api.declineRequest(1, { reason: 'OUTSIDE_EXPERIENCE', referred_mentor_id: idByName('Bhavna Desai') }), 400, 'VALIDATION', 'referred_mentor_id');
  });

  it('only declines a pending request', async () => {
    await as(MEERA);
    await expectApiError(api.declineRequest(3, { reason: 'NO_TIME' }), 409, 'INVALID_TRANSITION'); // already accepted
  });

  it('only lets the student who sent a pending request withdraw it', async () => {
    await asName('Pooja Lal');
    await expectApiError(api.withdrawRequest(1), 403, 'FORBIDDEN');
    await as(AARAV);
    await expectApiError(api.withdrawRequest(4), 409, 'INVALID_TRANSITION'); // already declined
  });
});

describe('mentorship status changes', () => {
  it('only resumes a paused mentorship', async () => {
    await as(AARAV);
    await expectApiError(api.resumeMentorship(1), 409, 'INVALID_TRANSITION');
  });

  it('lets an admin suspend a mentorship only for a reason', async () => {
    await as(ADMIN);
    // Nobody reported anyone in mentorship 1, and both people are active.
    await expectApiError(api.suspendMentorshipAsAdmin(1), 409, 'INVALID_TRANSITION');
    await expectApiError(api.suspendMentorshipAsAdmin(9999), 404, 'NOT_FOUND');
    await expectApiError(api.reinstateMentorshipAsAdmin(9999), 404, 'NOT_FOUND');
    await expectApiError(api.endMentorshipAsAdmin(9999, 'No longer needed'), 404, 'NOT_FOUND');
  });
});

describe('proposing a session', () => {
  const proposal = { scheduled_at: '', duration_min: 30, agenda: 'Mock interview' };

  it('needs a future time and an https meeting link', async () => {
    await as(AARAV);
    await expectApiError(api.proposeSession(1, { ...proposal, scheduled_at: 'next Tuesday' }), 400, 'VALIDATION', 'scheduled_at');
    await expectApiError(api.proposeSession(1, { ...proposal, scheduled_at: inDays(-1) }), 400, 'VALIDATION', 'scheduled_at');
    await expectApiError(api.proposeSession(1, { ...proposal, scheduled_at: inDays(2), meet_link: 'meet.google.com/abc' }), 400, 'VALIDATION', 'meet_link');
  });

  it('is closed between people who have blocked each other', async () => {
    await as(AARAV);
    await api.blockUser(idByName('Meera Iyer'));
    await expectApiError(api.proposeSession(1, { ...proposal, scheduled_at: inDays(2) }), 409, 'BLOCKED');
  });
});

describe('confirming a session', () => {
  it('is for the other person, not the one who proposed it', async () => {
    await as(AARAV);
    await expectApiError(api.confirmSession(3), 403, 'FORBIDDEN');
  });

  it('is closed after a block', async () => {
    await as(AARAV);
    await api.blockUser(idByName('Meera Iyer'));
    await as(MEERA);
    await expectApiError(api.confirmSession(3), 409, 'BLOCKED');
  });

  it('is too late once the proposed time has passed', async () => {
    session(3).scheduled_at = inDays(1);
    clock.advanceDays(2);
    await as(MEERA);
    await expectApiError(api.confirmSession(3), 409, 'TOO_LATE');
  });

  it('allows only one agreed session in a one-off mentorship', async () => {
    await as(AARAV);
    const first = await api.proposeSession(2, { scheduled_at: inDays(2), duration_min: 30, agenda: 'Resume review' });
    await asName('Vikram Rao');
    await api.confirmSession(first.id);
    // A second proposal can only exist if the two crossed, so it is put in directly.
    const crossed = { ...session(first.id), id: 9000, status: 'PROPOSED' as const, confirmed_at: null, proposed_by: idByName('Aarav Sen') };
    getDb().sessions.push(crossed);
    await expectApiError(api.confirmSession(crossed.id), 409, 'ONE_OFF_USED');
  });
});

describe('declining, cancelling and closing a session', () => {
  it('declines only a proposal from the other person', async () => {
    await as(AARAV);
    await expectApiError(api.declineSession(3), 403, 'FORBIDDEN'); // Aarav's own proposal
    await expectApiError(api.declineSession(2), 409, 'INVALID_TRANSITION'); // already scheduled
  });

  it('cancels only an open session, before it starts', async () => {
    await as(MEERA);
    await expectApiError(api.cancelSession(3), 403, 'FORBIDDEN'); // Aarav proposed it, so Meera declines instead
    await expectApiError(api.cancelSession(1), 409, 'INVALID_TRANSITION'); // completed
    session(2).scheduled_at = inDays(-0.01);
    await expectApiError(api.cancelSession(2), 409, 'TOO_LATE');
  });

  it('marks a session completed or missed only once its time has passed', async () => {
    await as(MEERA);
    session(2).scheduled_at = inDays(2);
    await expectApiError(api.completeSession(2), 409, 'TOO_EARLY');
    await expectApiError(api.markSessionMissed(2, 'STUDENT'), 409, 'TOO_EARLY');
    await expectApiError(api.completeSession(3), 409, 'INVALID_TRANSITION'); // only proposed
    await expectApiError(api.markSessionMissed(3, 'STUDENT'), 409, 'INVALID_TRANSITION');
  });

  it('lets only the mentor say whether a session happened, and who missed it', async () => {
    session(2).scheduled_at = inDays(-0.1);
    await as(AARAV);
    await expectApiError(api.completeSession(2), 403, 'FORBIDDEN');
    await expectApiError(api.markSessionMissed(2, 'MENTOR'), 403, 'FORBIDDEN');
    await as(MEERA);
    await expectApiError(api.markSessionMissed(2, 'NOBODY' as never), 400, 'VALIDATION', 'missed_by');
    expect(await api.markSessionMissed(2, 'MENTOR')).toMatchObject({ status: 'MISSED', missed_by: 'MENTOR' });
  });
});

describe('editing a session', () => {
  it('saves the agenda and clears an empty link, but refuses a link without https', async () => {
    await as(AARAV);
    const saved = await api.updateSession(2, { agenda: 'System design practice', meet_link: '  ' });
    expect(saved).toMatchObject({ agenda: 'System design practice', meet_link: null });
    await expectApiError(api.updateSession(2, { meet_link: 'zoom.us/j/123' }), 400, 'VALIDATION', 'meet_link');
  });

  it('is read-only once the mentorship is closed', async () => {
    await as(MEERA);
    await expectApiError(api.updateSession(5, { agenda: 'Follow-up' }), 409, 'THREAD_CLOSED'); // Rahul's finished one-off
  });
});

describe('session feedback', () => {
  it('opens only after the session is completed', async () => {
    await as(AARAV);
    await expectApiError(api.giveFeedback(2, { rating: 5, comment: '' }), 409, 'INVALID_TRANSITION');
  });

  it('is given once', async () => {
    await as(MEERA); // Meera already rated session 1
    await expectApiError(api.giveFeedback(1, { rating: 4, comment: 'Again' }), 409, 'FEEDBACK_EXISTS');
  });

  it('closes after the feedback window', async () => {
    session(1).completed_at = inDays(-15); // the window is 14 days
    await as(AARAV);
    await expectApiError(api.giveFeedback(1, { rating: 5, comment: '' }), 409, 'FEEDBACK_CLOSED');
  });
});

describe('reports and blocks', () => {
  const REASON = 'Kept asking for my personal phone number after I said no.';

  it('reports only another student or mentor, about a shared mentorship', async () => {
    const aarav = await as(AARAV);
    await expectApiError(api.createReport({ reported_user_id: aarav.id, reason: REASON }), 400, 'VALIDATION', 'reported_user_id');
    await expectApiError(api.createReport({ reported_user_id: idByName('Program Admin'), reason: REASON }), 400, 'VALIDATION', 'reported_user_id');
    // Mentorship 1 is with Meera, not Vikram.
    await expectApiError(api.createReport({ reported_user_id: idByName('Vikram Rao'), mentorship_id: 1, reason: REASON }), 400, 'VALIDATION', 'mentorship_id');
  });

  it('blocks a person once, and never an admin', async () => {
    const aarav = await as(AARAV);
    await expectApiError(api.blockUser(idByName('Program Admin')), 400, 'VALIDATION');
    await api.blockUser(idByName('Imran Qureshi'));
    await api.blockUser(idByName('Imran Qureshi'));
    expect(getDb().blocks.filter((b) => b.blocker_id === aarav.id)).toHaveLength(1);
  });

  it('resolves an open report with a listed action', async () => {
    await as(ADMIN);
    await expectApiError(api.resolveReport(2, { action: 'BAN' as never }), 400, 'VALIDATION', 'action');
    await expectApiError(api.resolveReport(3, { action: 'NONE' }), 409, 'INVALID_TRANSITION'); // already resolved
  });
});

describe('admin settings', () => {
  beforeEach(async () => {
    await as(ADMIN);
  });

  it('takes whole numbers of at least 1', async () => {
    await expectApiError(api.updateSettings({ pending_request_limit: 0 }), 400, 'VALIDATION', 'pending_request_limit');
    await expectApiError(api.updateSettings({ max_capacity: 2.5 }), 400, 'VALIDATION', 'max_capacity');
    await expectApiError(api.updateSettings({ max_capacity: true as never }), 400, 'VALIDATION', 'max_capacity');
  });

  it('takes a switch only as on or off (D-17)', async () => {
    await expectApiError(api.updateSettings({ auto_verify_students: 1 as never }), 400, 'VALIDATION', 'auto_verify_students');
    expect(getDb().settings.auto_verify_students).toBe(false);
  });

  it('keeps related settings in order', async () => {
    // Seed values: questions 50 to 600 characters, capacity 2 of at most 5, reminders on days 3 and 6
    // of 7, a nudge at 30 days and the stale flag at 60.
    await expectApiError(api.updateSettings({ question_min_chars: 600 }), 400, 'VALIDATION', 'question_min_chars');
    await expectApiError(api.updateSettings({ default_capacity: 6 }), 400, 'VALIDATION', 'default_capacity');
    await expectApiError(api.updateSettings({ reminder_second_day: 7 }), 400, 'VALIDATION', 'reminder_first_day');
    await expectApiError(api.updateSettings({ inactivity_nudge_days: 60 }), 400, 'VALIDATION', 'inactivity_nudge_days');
    expect(getDb().settings.question_min_chars).toBe(50); // nothing was saved
  });
});

describe('admin tags', () => {
  it('needs a known type and a name not already in that list', async () => {
    await as(ADMIN);
    await expectApiError(api.createTag({ type: 'COLOUR' as never, name: 'Blue' }), 400, 'VALIDATION', 'type');
    const python = getDb().tags.find((t) => t.name === 'Python')!;
    await expectApiError(api.updateTag(python.id, { name: 'sql' }), 409, 'TAG_EXISTS'); // SQL is another skill
  });
});

describe('admin lists and insights', () => {
  beforeEach(async () => {
    await as(ADMIN);
  });

  it('pages users and the audit log by the size asked for', async () => {
    expect((await api.listUsers({ page_size: 5 })).items).toHaveLength(5);
    expect((await api.getAuditLog({ page_size: 5 })).items).toHaveLength(5);
  });

  it('counts the term between the last 30 days and all time', async () => {
    const [month, term, all] = await Promise.all([api.getFunnel({ period: '30d' }), api.getFunnel({ period: 'term' }), api.getFunnel()]);
    expect(term.requests).toBeGreaterThanOrEqual(month.requests);
    expect(term.requests).toBeLessThanOrEqual(all.requests);
  });

  it('leaves the median reply and average rating blank in the CSV when there is no data', async () => {
    getDb().requests = [];
    getDb().feedback = [];
    const csv = await api.exportInsightsCsv();
    expect(csv).toContain('response time,median days,\n');
    expect(csv).toContain('feedback,average rating,\n');
  });
});
