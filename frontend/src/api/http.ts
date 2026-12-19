import type { Api } from '@/api/contract';
import { ApiError, type ErrorCode } from '@/api/errors';

// In `npm run dev` the backend runs on its own port; Vite has no proxy, so a relative path would reach Vite.
export const BASE_URL = import.meta.env.VITE_API_BASE_URL || (import.meta.env.DEV ? 'http://localhost:8000/api/v1' : '/api/v1');

type Query = Record<string, string | number | boolean | undefined | null>;

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Could not reach the server. Check your connection.');
  }

  if (!response.ok) {
    let code: ErrorCode = 'VALIDATION';
    let message = response.statusText || 'Request failed';
    let fields: Record<string, string> | undefined;
    try {
      const data = (await response.json()) as { code?: ErrorCode; message?: string; fields?: Record<string, string> };
      code = data.code ?? code;
      message = data.message ?? message;
      fields = data.fields;
    } catch {
      // Non-JSON error body: keep the status text.
    }
    throw new ApiError(response.status, code, message, fields);
  }

  if (response.status === 204) return undefined as T;
  const type = response.headers.get('Content-Type') ?? '';
  return (type.includes('application/json') ? response.json() : response.text()) as Promise<T>;
}

const get = <T>(path: string, query?: Query) => request<T>('GET', withQuery(path, query));
const post = <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {});
const put = <T>(path: string, body: unknown) => request<T>('PUT', path, body);
const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, body);
const del = <T>(path: string) => request<T>('DELETE', path);

/** Real backend client, used when VITE_USE_MOCKS=false (Sprint 1 onwards). */
export const httpApi: Api = {
  signInWithGoogle: (input) => post('/auth/google', input),
  register: (input) => post('/auth/register', input),
  applyAsMentor: (input) => post('/auth/mentor-applications', input),
  logout: () => post('/auth/logout'),
  getMe: () => get('/me'),
  updateMe: (input) => patch('/me', input),
  deactivateMe: () => post('/me/deactivate'),
  resubmitVerification: () => post('/me/resubmit-verification'),
  getVerificationQueue: (params) => get('/admin/verification-queue', params),
  verifyUser: (id) => post(`/admin/users/${id}/verify`),
  rejectUser: (id, reason) => post(`/admin/users/${id}/reject`, { reason }),

  getStudentProfile: () => get('/me/student-profile'),
  updateStudentProfile: (input) => put('/me/student-profile', input),
  getMentorProfile: () => get('/me/mentor-profile'),
  updateMentorProfile: (input) => put('/me/mentor-profile', input),
  updateAvailability: (input) => patch('/me/mentor-profile/availability', input),
  getStudent: (id) => get(`/students/${id}`),
  addStudentTerm: (input) => post('/tags', input),
  matchStudentTerm: (params) => get('/tags/matches', params),
  listTags: (params) => get('/tags', params),

  listMentors: (params) => get('/mentors', params as Query),
  getMentor: (id) => get(`/mentors/${id}`),
  getMentorSuggestions: () => get('/mentors/suggestions'),

  createRequest: (input) => post('/requests', input),
  coachRequest: (input) => post('/requests/coach', input),
  listRequests: (params) => get('/requests', params),
  getRequest: (id) => get(`/requests/${id}`),
  acceptRequest: (id) => post(`/requests/${id}/accept`),
  getReferralSuggestions: (id) => get(`/requests/${id}/referrals`),
  declineRequest: (id, input) => post(`/requests/${id}/decline`, input),
  withdrawRequest: (id) => post(`/requests/${id}/withdraw`),

  listMentorships: (params) => get('/mentorships', params),
  getMentorship: (id) => get(`/mentorships/${id}`),
  getMentorshipAsAdmin: (id) => get(`/mentorships/${id}`),
  pauseMentorship: (id) => post(`/mentorships/${id}/pause`),
  resumeMentorship: (id) => post(`/mentorships/${id}/resume`),
  completeMentorship: (id) => post(`/mentorships/${id}/complete`),
  endMentorship: (id, reason) => post(`/mentorships/${id}/end`, { reason }),
  listMessages: (id) => get(`/mentorships/${id}/messages`),
  postMessage: (id, body) => post(`/mentorships/${id}/messages`, { body }),
  listSessions: (id) => get(`/mentorships/${id}/sessions`),
  proposeSession: (id, input) => post(`/mentorships/${id}/sessions`, input),
  confirmSession: (id) => post(`/sessions/${id}/confirm`),
  declineSession: (id) => post(`/sessions/${id}/decline`),
  cancelSession: (id) => post(`/sessions/${id}/cancel`),
  completeSession: (id) => post(`/sessions/${id}/complete`),
  markSessionMissed: (id, missedBy) => post(`/sessions/${id}/missed`, { missed_by: missedBy }),
  updateSession: (id, input) => patch(`/sessions/${id}`, input),
  giveFeedback: (id, input) => post(`/sessions/${id}/feedback`, input),
  getFeedbackSummary: () => get('/me/feedback-summary'),

  createReport: (input) => post('/reports', input),
  blockUser: (id) => post(`/blocks/${id}`),
  unblockUser: (id) => del(`/blocks/${id}`),

  listReports: (params) => get('/admin/reports', params),
  resolveReport: (id, input) => post(`/admin/reports/${id}/resolve`, input),
  listUsers: (params) => get('/admin/users', params as Query),
  suspendUser: (id) => post(`/admin/users/${id}/suspend`),
  reinstateUser: (id) => post(`/admin/users/${id}/reinstate`),
  hideProfile: (id) => post(`/admin/profiles/${id}/hide`),
  unhideProfile: (id) => post(`/admin/profiles/${id}/unhide`),
  suspendMentorshipAsAdmin: (id) => post(`/admin/mentorships/${id}/suspend`),
  reinstateMentorshipAsAdmin: (id) => post(`/admin/mentorships/${id}/reinstate`),
  endMentorshipAsAdmin: (id, reason) => post(`/admin/mentorships/${id}/end`, { reason }),
  listAdminTags: () => get('/admin/tags'),
  createTag: (input) => post('/admin/tags', input),
  updateTag: (id, input) => patch(`/admin/tags/${id}`, input),
  listTagDuplicates: () => get('/admin/tags/duplicates'),
  dismissTagDuplicate: (tagIds) => post('/admin/tags/duplicates/dismissals', { tag_ids: tagIds }),
  mergeTag: (id, intoId) => post(`/admin/tags/${id}/merge`, { into_id: intoId }),
  getSettings: () => get('/admin/settings'),
  updateSettings: (input) => put('/admin/settings', input),
  getFunnel: (params) => get('/admin/insights/funnel', params),
  getMentorLoad: () => get('/admin/insights/mentor-load'),
  getResponseTimes: (params) => get('/admin/insights/response-times', params),
  getUnmetDemand: (params) => get('/admin/insights/unmet-demand', params),
  getFeedbackInsights: (params) => get('/admin/insights/feedback', params),
  getPerformance: (params) => get('/admin/insights/performance', params),
  getActivity: () => get('/admin/insights/activity'),
  exportInsightsCsv: (params) => get('/admin/insights/export', params),
  getAuditLog: (params) => get('/admin/audit-log', params as Query),

  listNotifications: () => get('/me/notifications'),
  markNotificationRead: (id) => post(`/me/notifications/${id}/read`),
  markAllNotificationsRead: () => post('/me/notifications/read-all'),
};
