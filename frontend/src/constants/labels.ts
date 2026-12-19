import type {
  AccountStatus,
  AdminAction,
  Availability,
  DeclineReason,
  DuplicateSignal,
  Mode,
  ModesOffered,
  MentorshipStatus,
  ProgressFlag,
  ReportStatus,
  RequestStatus,
  Role,
  SessionStatus,
  StudentLevel,
  SuggestionTier,
  TagType,
  Trend,
  VerificationStatus,
} from '@/types';
import type { Tone } from '@/constants/tone';

/** Status colours follow the colour key in src/lib/tone.ts. */
export type BadgeTone = Tone;

interface Display {
  label: string;
  tone: BadgeTone;
}

export const REQUEST_STATUS: Record<RequestStatus, Display> = {
  PENDING: { label: 'Pending', tone: 'default' },
  ACCEPTED: { label: 'Accepted', tone: 'success' },
  DECLINED: { label: 'Declined', tone: 'destructive' },
  WITHDRAWN: { label: 'Withdrawn', tone: 'neutral' },
  EXPIRED: { label: 'Expired', tone: 'warning' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export const MENTORSHIP_STATUS: Record<MentorshipStatus, Display> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  PAUSED: { label: 'Paused', tone: 'warning' },
  COMPLETED: { label: 'Completed', tone: 'neutral' },
  ENDED: { label: 'Ended', tone: 'neutral' },
  SUSPENDED: { label: 'Suspended', tone: 'destructive' },
};

export const SESSION_STATUS: Record<SessionStatus, Display> = {
  PROPOSED: { label: 'Proposed', tone: 'default' },
  SCHEDULED: { label: 'Scheduled · agreed by both', tone: 'success' },
  DECLINED: { label: 'Declined', tone: 'destructive' },
  COMPLETED: { label: 'Completed', tone: 'neutral' },
  MISSED: { label: 'Missed', tone: 'destructive' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
};

export const VERIFICATION_STATUS: Record<VerificationStatus, Display> = {
  PENDING: { label: 'Pending verification', tone: 'warning' },
  VERIFIED: { label: 'Verified', tone: 'success' },
  REJECTED: { label: 'Not verified', tone: 'destructive' },
};

export const ACCOUNT_STATUS: Record<AccountStatus, Display> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  SUSPENDED: { label: 'Suspended', tone: 'destructive' },
  DEACTIVATED: { label: 'Deactivated', tone: 'neutral' },
};

export const REPORT_STATUS: Record<ReportStatus, Display> = {
  OPEN: { label: 'Open', tone: 'warning' },
  RESOLVED: { label: 'Resolved', tone: 'neutral' },
};

export const AVAILABILITY: Record<Availability, Display> = {
  OPEN: { label: 'Open', tone: 'success' },
  FULL: { label: 'Full', tone: 'warning' },
  NOT_ACCEPTING: { label: 'Not accepting', tone: 'neutral' },
};

/** Suggestion tiers: green for a strong match, blue for a related field. The label always says which. */
export const SUGGESTION_TIER: Record<SuggestionTier, Display & { hint: string }> = {
  STRONG: { label: 'Strong match', tone: 'success', hint: 'Shares your pathway and most of your interests' },
  RELATED: { label: 'Related field', tone: 'default', hint: 'Shares some of your interests, or works in a related field' },
};

export const MODE_LABEL: Record<Mode, string> = {
  ONE_OFF: 'One-off call',
  ONGOING: 'Ongoing mentorship',
};

export const MODE_SHORT: Record<Mode, string> = {
  ONE_OFF: 'One-off',
  ONGOING: 'Ongoing',
};

export const MODES_OFFERED_LABEL: Record<ModesOffered, string> = {
  ONE_OFF: 'One-off calls',
  ONGOING: 'Ongoing mentorship',
  BOTH: 'One-off calls and ongoing mentorship',
};

export const LEVEL_LABEL: Record<StudentLevel, string> = {
  FOUNDATION: 'Foundation level',
  DIPLOMA: 'Diploma level',
  DEGREE: 'Degree level',
};

export const DECLINE_REASON_LABEL: Record<DeclineReason, string> = {
  OUTSIDE_EXPERIENCE: 'Outside my experience',
  NO_TIME: 'No time right now',
  NOT_A_FIT: 'Not a good fit',
  OTHER: 'Other',
};

export const ADMIN_ACTION_LABEL: Record<AdminAction, string> = {
  NONE: 'No action',
  WARNING: 'Warning',
  SUSPENSION: 'Suspension',
};

export const ROLE_LABEL: Record<Role, string> = {
  STUDENT: 'Student',
  MENTOR: 'Mentor',
  ADMIN: 'Admin',
};

export const TAG_TYPE_LABEL: Record<TagType, string> = {
  PATHWAY: 'Pathways',
  DOMAIN: 'Domains',
  SKILL: 'Skills',
};

/** Why two tags are listed as possible duplicates (docs/TAGS.md). */
export const DUPLICATE_SIGNAL_LABEL: Record<DuplicateSignal, string> = {
  SAME_TERM: 'Same term',
  INITIALS: 'Initials',
  SHORTENED: 'Shortened form',
  SPELLING: 'Similar spelling',
  MEANING: 'Similar meaning',
};

/** Needs-help flags from a student's Progress Index, on the admin performance table. */
export const PROGRESS_FLAG_LABEL: Record<ProgressFlag, string> = {
  OVERDUE_SESSION: 'Overdue session',
  ACTIVITY_DROPPING: 'Activity dropping',
  ATTENDANCE_CONCERN: 'Low attendance',
  RATING_CONCERN: 'Low mentor rating',
};

/** A student's weekly activity now against 4 weeks ago. */
export const TREND_LABEL: Record<Trend, string> = {
  UP: 'More active than a month ago',
  FLAT: 'About as active as a month ago',
  DOWN: 'Less active than a month ago',
};
