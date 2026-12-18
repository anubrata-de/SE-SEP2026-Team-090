// Every status is a string union taken from PRODUCT.md §3 (D-14), so a status
// the design doesn't allow fails to compile.

export const ROLES = ['STUDENT', 'MENTOR', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DEACTIVATED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const VERIFICATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const REQUEST_STATUSES = [
  'PENDING',
  'ACCEPTED',
  'DECLINED',
  'WITHDRAWN',
  'EXPIRED',
  'CANCELLED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const MENTORSHIP_STATUSES = ['ACTIVE', 'PAUSED', 'COMPLETED', 'ENDED', 'SUSPENDED'] as const;
export type MentorshipStatus = (typeof MENTORSHIP_STATUSES)[number];

export const SESSION_STATUSES = [
  'PROPOSED',
  'SCHEDULED',
  'DECLINED',
  'COMPLETED',
  'MISSED',
  'CANCELLED',
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

/** Who the mentor says missed a MISSED session. Only the student's misses count against them. */
export const MISSED_BY = ['STUDENT', 'MENTOR', 'BOTH'] as const;
export type MissedBy = (typeof MISSED_BY)[number];

export const REPORT_STATUSES = ['OPEN', 'RESOLVED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const ADMIN_ACTIONS = ['NONE', 'WARNING', 'SUSPENSION'] as const;
export type AdminAction = (typeof ADMIN_ACTIONS)[number];

export const MODES = ['ONE_OFF', 'ONGOING'] as const;
export type Mode = (typeof MODES)[number];

export const MODES_OFFERED = ['ONE_OFF', 'ONGOING', 'BOTH'] as const;
export type ModesOffered = (typeof MODES_OFFERED)[number];

export const TAG_TYPES = ['PATHWAY', 'DOMAIN', 'SKILL'] as const;
export type TagType = (typeof TAG_TYPES)[number];

export const STUDENT_LEVELS = ['FOUNDATION', 'DIPLOMA', 'DEGREE'] as const;
export type StudentLevel = (typeof STUDENT_LEVELS)[number];

export const DECLINE_REASONS = ['OUTSIDE_EXPERIENCE', 'NO_TIME', 'NOT_A_FIT', 'OTHER'] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

/** One step on a mentor's career path: a job, or a course of study after the BS. */
export const CAREER_KINDS = ['WORK', 'STUDY'] as const;
export type CareerKind = (typeof CAREER_KINDS)[number];

/** How an admin insight rates a mentor or student. Derived from counts, never stored. */
export const PERFORMANCE_BANDS = ['HIGH', 'STEADY', 'LOW', 'NEW'] as const;
export type PerformanceBand = (typeof PERFORMANCE_BANDS)[number];

/** A student's weekly activity now, against 4 weeks ago (the Progress Index). */
export const TRENDS = ['UP', 'FLAT', 'DOWN'] as const;
export type Trend = (typeof TRENDS)[number];

/** Needs-help signals from the Progress Index. Any one makes a student LOW, whatever the index. */
export const PROGRESS_FLAGS = ['OVERDUE_SESSION', 'ACTIVITY_DROPPING', 'ATTENDANCE_CONCERN', 'RATING_CONCERN'] as const;
export type ProgressFlag = (typeof PROGRESS_FLAGS)[number];

/** Whether a mentor can take a new request right now (R5). Not a status: derived. */
export type Availability = 'OPEN' | 'FULL' | 'NOT_ACCEPTING';

export type NotificationType =
  | 'REQUEST_RECEIVED'
  | 'REQUEST_ACCEPTED'
  | 'REQUEST_DECLINED'
  | 'REQUEST_EXPIRED'
  | 'REQUEST_REMINDER'
  | 'SESSION_PROPOSED'
  | 'SESSION_CONFIRMED'
  | 'SESSION_DECLINED'
  | 'SESSION_CANCELLED'
  | 'FEEDBACK_OPEN'
  | 'MENTORSHIP_CHANGED'
  | 'NEW_MESSAGE'
  | 'ACCOUNT_VERIFIED'
  | 'ACCOUNT_REJECTED'
  | 'INACTIVITY_NUDGE';

export type AuditEntityType =
  | 'USER'
  | 'MENTORING_REQUEST'
  | 'MENTORSHIP'
  | 'SESSION'
  | 'REPORT'
  | 'TAG'
  | 'SETTING';

export type InsightsPeriod = '30d' | 'term' | 'all';
