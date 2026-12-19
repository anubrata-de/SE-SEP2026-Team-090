import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from '@/api/contract';
import { ApiError } from '@/api/errors';
import { httpApi } from '@/api/http';

// VITE_API_BASE_URL is fixed for tests in vite.config.ts.
const BASE = 'http://api.test/api/v1';

const fetchMock = vi.fn<typeof fetch>();

function json(body: unknown, init: ResponseInit = {}) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' }, ...init });
}

/** The method, URL and parsed body of the nth fetch call. */
function call(n = 0) {
  const [url, init] = fetchMock.mock.calls[n]!;
  return { url, method: init?.method, body: init?.body === undefined ? undefined : JSON.parse(init.body as string), init };
}

beforeEach(() => {
  fetchMock.mockReset();
  // A fresh response per call: a body can only be read once.
  fetchMock.mockImplementation(async () => json({}));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('every call goes to the backend route in the API contract', () => {
  // [function, arguments, method, path, body]. Keeps the client and the backend's routes in step.
  const routes: [keyof Api, unknown[], string, string, unknown?][] = [
    ['signInWithGoogle', [{ credential: 'tok' }], 'POST', '/auth/google', { credential: 'tok' }],
    ['register', [{ google_signup_token: 't' }], 'POST', '/auth/register', { google_signup_token: 't' }],
    ['applyAsMentor', [{ google_signup_token: 't' }], 'POST', '/auth/mentor-applications', { google_signup_token: 't' }],
    ['logout', [], 'POST', '/auth/logout', {}],
    ['getMe', [], 'GET', '/me'],
    ['updateMe', [{ name: 'A' }], 'PATCH', '/me', { name: 'A' }],
    ['deactivateMe', [], 'POST', '/me/deactivate', {}],
    ['resubmitVerification', [], 'POST', '/me/resubmit-verification', {}],
    ['getVerificationQueue', [{ role: 'MENTOR' }], 'GET', '/admin/verification-queue?role=MENTOR'],
    ['verifyUser', [4], 'POST', '/admin/users/4/verify', {}],
    ['rejectUser', [4, 'No proof'], 'POST', '/admin/users/4/reject', { reason: 'No proof' }],
    ['getStudentProfile', [], 'GET', '/me/student-profile'],
    ['updateStudentProfile', [{ summary: 's' }], 'PUT', '/me/student-profile', { summary: 's' }],
    ['getMentorProfile', [], 'GET', '/me/mentor-profile'],
    ['updateMentorProfile', [{ capacity: 3 }], 'PUT', '/me/mentor-profile', { capacity: 3 }],
    ['updateAvailability', [{ accepting_requests: false }], 'PATCH', '/me/mentor-profile/availability', { accepting_requests: false }],
    ['getStudent', [7], 'GET', '/students/7'],
    ['addStudentTerm', [{ type: 'SKILL', name: 'Networks' }], 'POST', '/tags', { type: 'SKILL', name: 'Networks' }],
    ['matchStudentTerm', [{ type: 'SKILL', q: 'sys design' }], 'GET', '/tags/matches?type=SKILL&q=sys+design'],
    ['listTags', [{ type: 'SKILL' }], 'GET', '/tags?type=SKILL'],
    ['listMentors', [{ q: 'data', page: 2 }], 'GET', '/mentors?q=data&page=2'],
    ['getMentor', [5], 'GET', '/mentors/5'],
    ['getMentorSuggestions', [], 'GET', '/mentors/suggestions'],
    ['createRequest', [{ mentor_id: 5 }], 'POST', '/requests', { mentor_id: 5 }],
    ['coachRequest', [{ mentor_id: 5 }], 'POST', '/requests/coach', { mentor_id: 5 }],
    ['listRequests', [{ status: 'PENDING' }], 'GET', '/requests?status=PENDING'],
    ['getRequest', [3], 'GET', '/requests/3'],
    ['acceptRequest', [3], 'POST', '/requests/3/accept', {}],
    ['getReferralSuggestions', [3], 'GET', '/requests/3/referrals'],
    ['declineRequest', [3, { reason: 'NO_TIME' }], 'POST', '/requests/3/decline', { reason: 'NO_TIME' }],
    ['withdrawRequest', [3], 'POST', '/requests/3/withdraw', {}],
    ['listMentorships', [{ status: 'ACTIVE' }], 'GET', '/mentorships?status=ACTIVE'],
    ['getMentorship', [9], 'GET', '/mentorships/9'],
    ['getMentorshipAsAdmin', [9], 'GET', '/mentorships/9'],
    ['pauseMentorship', [9], 'POST', '/mentorships/9/pause', {}],
    ['resumeMentorship', [9], 'POST', '/mentorships/9/resume', {}],
    ['completeMentorship', [9], 'POST', '/mentorships/9/complete', {}],
    ['endMentorship', [9, 'Moved on'], 'POST', '/mentorships/9/end', { reason: 'Moved on' }],
    ['listMessages', [9], 'GET', '/mentorships/9/messages'],
    ['postMessage', [9, 'Hi'], 'POST', '/mentorships/9/messages', { body: 'Hi' }],
    ['listSessions', [9], 'GET', '/mentorships/9/sessions'],
    ['proposeSession', [9, { duration_min: 45 }], 'POST', '/mentorships/9/sessions', { duration_min: 45 }],
    ['confirmSession', [2], 'POST', '/sessions/2/confirm', {}],
    ['declineSession', [2], 'POST', '/sessions/2/decline', {}],
    ['cancelSession', [2], 'POST', '/sessions/2/cancel', {}],
    ['completeSession', [2], 'POST', '/sessions/2/complete', {}],
    ['markSessionMissed', [2], 'POST', '/sessions/2/missed', {}],
    ['updateSession', [2, { agenda: 'a' }], 'PATCH', '/sessions/2', { agenda: 'a' }],
    ['giveFeedback', [2, { rating: 5, comment: '' }], 'POST', '/sessions/2/feedback', { rating: 5, comment: '' }],
    ['getFeedbackSummary', [], 'GET', '/me/feedback-summary'],
    ['createReport', [{ reason: 'r' }], 'POST', '/reports', { reason: 'r' }],
    ['blockUser', [8], 'POST', '/blocks/8', {}],
    ['unblockUser', [8], 'DELETE', '/blocks/8'],
    ['listReports', [{ status: 'OPEN' }], 'GET', '/admin/reports?status=OPEN'],
    ['resolveReport', [1, { action: 'NONE' }], 'POST', '/admin/reports/1/resolve', { action: 'NONE' }],
    ['listUsers', [{ role: 'MENTOR' }], 'GET', '/admin/users?role=MENTOR'],
    ['suspendUser', [8], 'POST', '/admin/users/8/suspend', {}],
    ['reinstateUser', [8], 'POST', '/admin/users/8/reinstate', {}],
    ['hideProfile', [8], 'POST', '/admin/profiles/8/hide', {}],
    ['unhideProfile', [8], 'POST', '/admin/profiles/8/unhide', {}],
    ['suspendMentorshipAsAdmin', [9], 'POST', '/admin/mentorships/9/suspend', {}],
    ['reinstateMentorshipAsAdmin', [9], 'POST', '/admin/mentorships/9/reinstate', {}],
    ['endMentorshipAsAdmin', [9, 'Abuse'], 'POST', '/admin/mentorships/9/end', { reason: 'Abuse' }],
    ['listAdminTags', [], 'GET', '/admin/tags'],
    ['createTag', [{ name: 'Go' }], 'POST', '/admin/tags', { name: 'Go' }],
    ['updateTag', [6, { active: false }], 'PATCH', '/admin/tags/6', { active: false }],
    ['listTagDuplicates', [], 'GET', '/admin/tags/duplicates'],
    ['dismissTagDuplicate', [[6, 7]], 'POST', '/admin/tags/duplicates/dismissals', { tag_ids: [6, 7] }],
    ['mergeTag', [7, 6], 'POST', '/admin/tags/7/merge', { into_id: 6 }],
    ['getSettings', [], 'GET', '/admin/settings'],
    ['updateSettings', [{ pending_limit: 4 }], 'PUT', '/admin/settings', { pending_limit: 4 }],
    ['getFunnel', [{ period: '30d' }], 'GET', '/admin/insights/funnel?period=30d'],
    ['getMentorLoad', [], 'GET', '/admin/insights/mentor-load'],
    ['getResponseTimes', [{ period: 'term' }], 'GET', '/admin/insights/response-times?period=term'],
    ['getUnmetDemand', [{ period: 'all' }], 'GET', '/admin/insights/unmet-demand?period=all'],
    ['getFeedbackInsights', [{ period: 'all' }], 'GET', '/admin/insights/feedback?period=all'],
    ['getPerformance', [{ period: 'all' }], 'GET', '/admin/insights/performance?period=all'],
    ['getActivity', [], 'GET', '/admin/insights/activity'],
    ['exportInsightsCsv', [{ period: 'all' }], 'GET', '/admin/insights/export?period=all'],
    ['getAuditLog', [{ page: 3 }], 'GET', '/admin/audit-log?page=3'],
    ['listNotifications', [], 'GET', '/me/notifications'],
    ['markNotificationRead', [11], 'POST', '/me/notifications/11/read', {}],
    ['markAllNotificationsRead', [], 'POST', '/me/notifications/read-all', {}],
  ];

  it('covers the whole contract', () => {
    expect(routes.map(([name]) => name).sort()).toEqual(Object.keys(httpApi).sort());
  });

  it.each(routes)('%s', async (name, args, method, path, body) => {
    const fn = httpApi[name] as (...a: unknown[]) => Promise<unknown>;
    await fn(...args);
    expect(call()).toMatchObject({ url: `${BASE}${path}`, method, body });
    expect(call().init?.credentials).toBe('include');
  });
});

describe('building requests', () => {
  it('leaves out empty query values', async () => {
    await httpApi.listUsers({ q: 'meera', role: undefined, account_status: '' as never, page: null as never });
    expect(call().url).toBe(`${BASE}/admin/users?q=meera`);
  });

  it('drops the question mark when every query value is empty', async () => {
    await httpApi.listUsers({ q: '' });
    expect(call().url).toBe(`${BASE}/admin/users`);
  });

  it('sends JSON only when there is a body', async () => {
    await httpApi.getMe();
    expect(call().init?.headers).toBeUndefined();
    await httpApi.updateMe({ name: 'Aarav' });
    expect(call(1).init?.headers).toEqual({ 'Content-Type': 'application/json' });
  });
});

describe('reading responses', () => {
  it('parses JSON bodies', async () => {
    fetchMock.mockResolvedValue(json({ id: 1, name: 'Aarav' }));
    await expect(httpApi.getMe()).resolves.toEqual({ id: 1, name: 'Aarav' });
  });

  it('returns nothing for 204 No Content', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(httpApi.logout()).resolves.toBeUndefined();
  });

  it('returns plain text for other content types, such as the CSV export', async () => {
    fetchMock.mockResolvedValue(new Response('a,b\n1,2', { status: 200, headers: { 'Content-Type': 'text/csv' } }));
    await expect(httpApi.exportInsightsCsv({ period: 'all' })).resolves.toBe('a,b\n1,2');
  });

  it('treats a response with no content type as text', async () => {
    fetchMock.mockResolvedValue(new Response('ok', { status: 200 }));
    const response = await httpApi.getMe();
    expect(response).toBe('ok');
  });
});

describe('errors', () => {
  it("turns the backend's error body into an ApiError", async () => {
    fetchMock.mockResolvedValue(
      json({ code: 'PENDING_LIMIT', message: 'You have 3 pending requests.', fields: { q: 'Too short' } }, { status: 409 }),
    );
    const error = await httpApi.createRequest({} as never).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, code: 'PENDING_LIMIT', message: 'You have 3 pending requests.', fields: { q: 'Too short' } });
  });

  it('falls back to VALIDATION and the status text when the body leaves them out', async () => {
    fetchMock.mockResolvedValue(json({}, { status: 422, statusText: 'Unprocessable Entity' }));
    await expect(httpApi.getMe()).rejects.toMatchObject({ status: 422, code: 'VALIDATION', message: 'Unprocessable Entity' });
  });

  it('keeps the status text when the error body is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }));
    await expect(httpApi.getMe()).rejects.toMatchObject({ status: 502, code: 'VALIDATION', message: 'Bad Gateway' });
  });

  it('says "Request failed" when there is no status text either', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 500 }));
    await expect(httpApi.getMe()).rejects.toMatchObject({ status: 500, message: 'Request failed' });
  });

  it('reports a failed connection as NETWORK, status 0', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(httpApi.getMe()).rejects.toMatchObject({ status: 0, code: 'NETWORK' });
  });
});

describe('the base URL', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function freshClient() {
    vi.resetModules();
    return (await import('@/api/http')).httpApi;
  }

  it('uses the backend on localhost:8000 in development when none is set', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('DEV', true);
    await (await freshClient()).getMe();
    expect(call().url).toBe('http://localhost:8000/api/v1/me');
  });

  it('uses the same origin in a production build when none is set', async () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    vi.stubEnv('DEV', false);
    await (await freshClient()).getMe();
    expect(call().url).toBe('/api/v1/me');
  });
});
