import type { Api } from '@/api/contract';
import { ApiError } from '@/api/errors';

/**
 * Calls the backend hasn't built yet (backend/plan.md, phase 6). Against the real backend they fail
 * with NOT_AVAILABLE, so the built parts of the app work end to end today.
 *
 * Delete a function from this list when its backend phase lands.
 */
const NOT_BUILT = [
  'getFunnel', 'getMentorLoad', 'getResponseTimes', 'getUnmetDemand', 'getFeedbackInsights', 'getPerformance',
  'exportInsightsCsv',
] as const satisfies readonly (keyof Api)[];

async function notAvailable(): Promise<never> {
  throw new ApiError(501, 'NOT_AVAILABLE', "This part of Mentor Connect isn't on the backend yet.");
}

/** The real client, with the calls the backend hasn't built yet answered here. */
export function withPendingEndpoints(api: Api): Api {
  const notBuilt = Object.fromEntries(NOT_BUILT.map((name) => [name, notAvailable]));
  return { ...api, ...notBuilt } as Api;
}
