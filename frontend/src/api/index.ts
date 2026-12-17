import { mockApi } from '@/mocks';
import type { Api } from '@/api/contract';
import { httpApi } from '@/api/http';
import { watchMock, watchServer } from '@/api/live';

/** The app calls the real backend unless VITE_USE_MOCKS is exactly "true" (the in-browser mock). */
export const USE_MOCKS = import.meta.env.VITE_USE_MOCKS === 'true';

/**
 * Development sign-in against the real backend without Google: the account chooser sends
 * "dev:<email>:<name>", which the backend accepts when DEV_FAKE_GOOGLE=true. `npm run dev` only,
 * so a production build never contains it.
 */
export const DEV_SIGN_IN = !USE_MOCKS && import.meta.env.DEV && import.meta.env.VITE_DEV_SIGN_IN === 'true';

/** The single entry point for data. Screens never call fetch or the mocks directly. */
export const api: Api = USE_MOCKS ? mockApi : httpApi;

/** Calls back when the signed-in user may have something new. Returns the function that stops it. */
export const watchNotifications = USE_MOCKS ? watchMock : watchServer;

export const {
  signInWithGoogle,
  register,
  applyAsMentor,
  logout,
  getMe,
  updateMe,
  deactivateMe,
  resubmitVerification,
  getVerificationQueue,
  verifyUser,
  rejectUser,
  getStudentProfile,
  updateStudentProfile,
  getMentorProfile,
  updateMentorProfile,
  updateAvailability,
  getStudent,
  listTags,
  listMentors,
  getMentor,
  getMentorSuggestions,
  createRequest,
  listRequests,
  getRequest,
  acceptRequest,
  declineRequest,
  withdrawRequest,
  listMentorships,
  getMentorship,
  getMentorshipAsAdmin,
  pauseMentorship,
  resumeMentorship,
  completeMentorship,
  endMentorship,
  listMessages,
  postMessage,
  listSessions,
  proposeSession,
  confirmSession,
  declineSession,
  cancelSession,
  completeSession,
  markSessionMissed,
  updateSession,
  giveFeedback,
  getFeedbackSummary,
  createReport,
  blockUser,
  unblockUser,
  listReports,
  resolveReport,
  listUsers,
  suspendUser,
  reinstateUser,
  hideProfile,
  unhideProfile,
  suspendMentorshipAsAdmin,
  reinstateMentorshipAsAdmin,
  endMentorshipAsAdmin,
  listAdminTags,
  createTag,
  updateTag,
  getSettings,
  updateSettings,
  getFunnel,
  getMentorLoad,
  getResponseTimes,
  getUnmetDemand,
  getFeedbackInsights,
  getPerformance,
  exportInsightsCsv,
  getAuditLog,
  listNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getAiStatus,
  runAi,
  getAiUsage,
} = api;

export type {
  Api,
  GoogleSignInInput,
  GoogleSignInResult,
  LoggedIn,
  SignupRequired,
  RegisterInput,
  MentorApplicationInput,
} from '@/api/contract';
export { ApiError, isApiError, errorMessage, type ErrorCode } from '@/api/errors';
