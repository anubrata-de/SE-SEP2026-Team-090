import type { Api } from '@/api/contract';
import { ApiError } from '@/api/errors';

/**
 * Calls the backend hasn't built yet (backend/plan.md, phases 4 to 6). Against the real backend,
 * the reads that dashboards and the header need come back empty, and every other call fails with
 * NOT_AVAILABLE, so the built parts of the app work end to end today.
 *
 * Delete a function from these lists when its backend phase lands.
 */
const EMPTY_READS: Partial<Api> = {
  listMentorships: async () => [],
  listMessages: async () => [],
  listSessions: async () => [],
  listReports: async () => [],
  getFeedbackSummary: async () => ({ count: 0, average: null, min_count: 3 }),
};

const NOT_BUILT = [
  'getMentorship', 'getMentorshipAsAdmin', 'pauseMentorship', 'resumeMentorship', 'completeMentorship', 'endMentorship',
  'postMessage', 'proposeSession', 'confirmSession', 'declineSession', 'cancelSession', 'completeSession',
  'markSessionMissed', 'updateSession', 'giveFeedback',
  'createReport', 'blockUser', 'unblockUser', 'resolveReport', 'listUsers', 'suspendUser', 'reinstateUser',
  'hideProfile', 'unhideProfile', 'suspendMentorshipAsAdmin', 'reinstateMentorshipAsAdmin', 'endMentorshipAsAdmin',
  'getAuditLog',
  'getFunnel', 'getMentorLoad', 'getResponseTimes', 'getUnmetDemand', 'getFeedbackInsights', 'getPerformance',
  'exportInsightsCsv',
] as const satisfies readonly (keyof Api)[];

async function notAvailable(): Promise<never> {
  throw new ApiError(501, 'NOT_AVAILABLE', "This part of Mentor Connect isn't on the backend yet. It arrives in Sprint 2.");
}

/** The real client, with the calls the backend hasn't built yet answered here. */
export function withPendingEndpoints(api: Api): Api {
  const notBuilt = Object.fromEntries(NOT_BUILT.map((name) => [name, notAvailable]));
  return { ...api, ...notBuilt, ...EMPTY_READS } as Api;
}
