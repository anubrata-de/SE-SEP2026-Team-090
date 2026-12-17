/** Machine-readable error codes. Mirrors the backend contract (REQUIREMENTS-ANALYSIS.md §3). */
export type ErrorCode =
  | 'VALIDATION'
  | 'UNAUTHENTICATED'
  | 'GOOGLE_AUTH_FAILED'
  | 'GOOGLE_UNAVAILABLE'
  | 'EMAIL_NOT_ALLOWED'
  | 'SIGNUP_EXPIRED'
  | 'ACCOUNT_SUSPENDED'
  | 'ACCOUNT_DEACTIVATED'
  | 'EMAIL_TAKEN'
  | 'FORBIDDEN'
  | 'NOT_VERIFIED'
  | 'NOT_FOUND'
  | 'INVALID_TRANSITION'
  | 'PENDING_LIMIT'
  | 'DUPLICATE_PENDING'
  | 'ALREADY_MENTORED'
  | 'COOLDOWN'
  | 'MENTOR_FULL'
  | 'NOT_ACCEPTING'
  | 'ONGOING_LIMIT'
  | 'MODE_NOT_OFFERED'
  | 'BLOCKED'
  | 'NOT_ACTIVE'
  | 'PROPOSAL_PENDING'
  | 'ONE_OFF_USED'
  | 'TOO_EARLY'
  | 'TOO_LATE'
  | 'FEEDBACK_CLOSED'
  | 'FEEDBACK_EXISTS'
  | 'THREAD_CLOSED'
  | 'NO_EDIT_SINCE_REJECTION'
  | 'TAG_INACTIVE'
  | 'TAG_EXISTS'
  | 'AI_OFF'
  | 'AI_LIMIT'
  | 'AI_UNAVAILABLE'
  | 'NETWORK';

/** Every API failure is thrown as this, in mock mode and against the real backend. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode;
  readonly fields: Record<string, string> | undefined;

  constructor(status: number, code: ErrorCode, message: string, fields?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** A message that's safe to show the user for any thrown value. */
export function errorMessage(error: unknown): string {
  if (isApiError(error)) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}
