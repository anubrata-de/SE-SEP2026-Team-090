import type {
  AccountStatus,
  AdminAction,
  AuditEntityType,
  Availability,
  CareerKind,
  DeclineReason,
  Mode,
  ModesOffered,
  MentorshipStatus,
  MissedBy,
  NotificationType,
  PerformanceBand,
  ProgressFlag,
  ReportStatus,
  RequestStatus,
  Role,
  SessionStatus,
  StudentLevel,
  TagType,
  Trend,
  VerificationStatus,
} from '@/types/status';

/** ISO 8601 timestamp string, as the API returns it. */
export type IsoDate = string;

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

/** The logged-in user. The only place an email address is ever returned (R7). */
export interface Me {
  id: number;
  name: string;
  email: string;
  role: Role;
  account_status: AccountStatus;
  verification_status: VerificationStatus;
  rejection_reason: string | null;
  /** True when REJECTED and the profile was edited after the rejection. */
  can_resubmit: boolean;
  /** The Google account's profile photo, refreshed on every sign-in. */
  avatar_url: string | null;
  created_at: IsoDate;
  /**
   * The profile has at least one pathway and one domain, so the account is in the admin's verification
   * queue. Until then a new student or mentor is sent to their profile. Always true for admins.
   */
  profile_complete: boolean;
}

/** Another user as everyone else sees them: name and role, never contact details (R7). */
export interface PersonSummary {
  id: number;
  name: string;
  role: Role;
}

export interface Tag {
  id: number;
  type: TagType;
  name: string;
  active: boolean;
}

/** Existing tags for what a student is typing (GET /tags/matches), best first. */
export interface TermMatches {
  /** The name adding the text would save, or null when it can't be a tag. */
  term: string | null;
  /** False when a tag already has this term (it comes first in suggestions) or the term was retired. */
  can_add: boolean;
  suggestions: Tag[];
}

/** Why two tags are listed as possible duplicates (backend app/modules/tags/duplicates.py). */
export type DuplicateSignal = 'SAME_TERM' | 'INITIALS' | 'SHORTENED' | 'SPELLING' | 'MEANING';

export interface TagUsage extends Tag {
  /** Profiles with the tag. */
  uses: number;
}

/** Two active tags of one type that may name the same thing. The more used one comes first. */
export interface PossibleDuplicate {
  tags: [TagUsage, TagUsage];
  signal: DuplicateSignal;
  score: number;
}

export interface TagMergeResult {
  kept: Tag;
  /** Now switched off. */
  merged: Tag;
  profiles_moved: number;
}

export interface TagGroups {
  pathways: Tag[];
  domains: Tag[];
  skills: Tag[];
}

/** Optional public links on a profile, shown as icons. https only; LinkedIn and GitHub on their own sites. */
export interface ProfileLinks {
  linkedin_url: string | null;
  github_url: string | null;
  cv_url: string | null;
}

export interface StudentProfile extends TagGroups, ProfileLinks {
  user_id: number;
  level: StudentLevel;
  expected_graduation: string;
  summary: string;
  /** Experience so far (jobs, internships, study), newest first. */
  career: CareerEntry[];
}

/** Links left out are kept; an empty string clears one. */
export interface StudentProfileInput extends Partial<ProfileLinks> {
  level: StudentLevel;
  expected_graduation: string;
  summary: string;
  /** Replaces the whole timeline when given; left unchanged when omitted. At most 8 entries. */
  career?: CareerEntry[];
  tag_ids: number[];
}

/** What a mentor sees about a student who requested them (limited fields). */
export interface StudentView extends TagGroups, ProfileLinks {
  id: number;
  name: string;
  level: StudentLevel;
  expected_graduation: string;
  summary: string;
  career: CareerEntry[];
}

/** One entry on a student's or mentor's career timeline, shown on their profile. */
export interface CareerEntry {
  kind: CareerKind;
  /** The role ("Data analyst") or the programme ("MS Data Science"). */
  title: string;
  organisation: string;
  start_year: number;
  /** Null while this is still what they do. */
  end_year: number | null;
  /** Optional, up to 300 characters. Empty string when not given. */
  summary: string;
}

export interface MentorProfile extends TagGroups, ProfileLinks {
  user_id: number;
  graduation_year: number;
  current_role: string;
  organisation: string;
  experience: string;
  /** Newest first: current entries, then by end year and start year. */
  career: CareerEntry[];
  modes_offered: ModesOffered;
  capacity: number;
  accepting_requests: boolean;
  places_used: number;
}

export interface MentorProfileInput extends Partial<ProfileLinks> {
  graduation_year: number;
  current_role: string;
  organisation: string;
  experience: string;
  /** Replaces the whole career path when given; left unchanged when omitted. At most 8 entries. */
  career?: CareerEntry[];
  modes_offered: ModesOffered;
  tag_ids: number[];
}

export interface AvailabilityInput {
  capacity?: number;
  accepting_requests?: boolean;
}

/** Why a student can or can't send this mentor a request right now. */
export type MentorRelationship =
  | { kind: 'PENDING_REQUEST'; request_id: number }
  | { kind: 'MENTORSHIP'; mentorship_id: number }
  | { kind: 'COOLDOWN'; until: IsoDate };

export interface MentorCard extends TagGroups {
  id: number;
  name: string;
  graduation_year: number;
  current_role: string;
  organisation: string;
  modes_offered: ModesOffered;
  /** Whether the mentor can take a request. Students never see place counts. */
  availability: Availability;
  /** Only for the calling student; null for admins or when there is no link. */
  relationship: MentorRelationship | null;
}

/** STRONG: shares the student's pathway, with close tags. RELATED: something in common, shared or related. */
export type SuggestionTier = 'STRONG' | 'RELATED';

export interface MentorSuggestion extends MentorCard {
  score: number;
  reasons: string[];
  /** Strong matches come first, then related fields. */
  tier: SuggestionTier;
}

export interface RatingSummary {
  count: number;
  /** Null until the mentor has at least `rating_min_count` ratings (D-07). */
  average: number | null;
  min_count: number;
}

export interface Eligibility {
  allowed: boolean;
  code: string | null;
  message: string | null;
}

export interface MentorDetail extends MentorCard, ProfileLinks {
  experience: string;
  career: CareerEntry[];
  rating: RatingSummary;
  median_reply_days: number | null;
  request_eligibility: Eligibility;
  /** R4: the calling student already has the most ongoing mentorships allowed. */
  ongoing_limit_reached: boolean;
}

export interface MentorSearchParams {
  q?: string;
  pathway?: number;
  domain?: number;
  skill?: number;
  mode?: Mode;
  sort?: 'best' | 'free' | 'recent';
  page?: number;
  page_size?: number;
}

export interface StudentBrief extends PersonSummary {
  level: StudentLevel;
  expected_graduation: string;
}

export interface MentoringRequest {
  id: number;
  student: StudentBrief;
  mentor: PersonSummary;
  decision: Tag;
  already_tried: string;
  question: string;
  mode: Mode;
  status: RequestStatus;
  decline_reason: DeclineReason | null;
  decline_note: string | null;
  referred_mentor: PersonSummary | null;
  created_at: IsoDate;
  expires_at: IsoDate;
  decided_at: IsoDate | null;
  mentorship_id: number | null;
  /** End of the 30-day cooldown after DECLINED or EXPIRED (D-03). */
  can_request_again_at: IsoDate | null;
}

export interface CreateRequestInput {
  mentor_id: number;
  decision_tag_id: number;
  already_tried: string;
  question: string;
  mode: Mode;
}

/** A mentor to refer a student to, for the mentor declining their request. Best match first. */
export interface ReferralSuggestion {
  id: number;
  name: string;
  current_role: string;
  organisation: string;
  reasons: string[];
}

export interface Referrals {
  suggestions: ReferralSuggestion[];
  /** Everyone else on the request's pathway the student could ask now, by name. */
  others: { id: number; name: string; pathways: string[] }[];
}

/** A draft request, for the request coach. Nothing is saved. */
export interface CoachInput {
  mentor_id: number;
  decision_tag_id?: number | null;
  already_tried: string;
  question: string;
}

export type CoachTipCode = 'NO_QUESTION' | 'TOO_MANY_QUESTIONS' | 'VAGUE' | 'TRIED_THIN' | 'REPEATS_TRIED' | 'PATHWAY_NOT_OFFERED';
export type FitLevel = 'GOOD' | 'PARTIAL' | 'WEAK';

export interface CoachTip {
  code: CoachTipCode;
  message: string;
}

export interface CoachMentor {
  id: number;
  name: string;
  current_role: string;
}

export interface CoachFit {
  level: FitLevel;
  message: string;
  /** Open mentors whose experience is closer to the question, when the fit is weak. */
  better: CoachMentor[];
}

export interface CoachResult {
  tips: CoachTip[];
  /** Null when the draft is too short to judge, or (without the text model) names no field. */
  fit: CoachFit | null;
}

export interface DeclineRequestInput {
  reason: DeclineReason;
  note?: string;
  referred_mentor_id?: number | null;
}

export interface FeedbackGiven {
  rating: number;
  comment: string;
  created_at: IsoDate;
}

export interface Session {
  id: number;
  mentorship_id: number;
  scheduled_at: IsoDate;
  duration_min: number;
  meet_link: string | null;
  agenda: string;
  shared_notes: string;
  status: SessionStatus;
  proposed_by: PersonSummary;
  confirmed_at: IsoDate | null;
  created_at: IsoDate;
  completed_at: IsoDate | null;
  /** Who the mentor said missed it. Null unless MISSED, and for sessions marked before this was asked. */
  missed_by: MissedBy | null;
  feedback: {
    open: boolean;
    closes_at: IsoDate | null;
    mine: FeedbackGiven | null;
  };
}

export interface ProposeSessionInput {
  scheduled_at: IsoDate;
  duration_min: number;
  agenda: string;
  meet_link?: string;
}

export interface UpdateSessionInput {
  agenda?: string;
  meet_link?: string;
  shared_notes?: string;
}

export interface Mentorship {
  id: number;
  request_id: number;
  mode: Mode;
  status: MentorshipStatus;
  started_at: IsoDate;
  ended_at: IsoDate | null;
  end_reason: string | null;
  student: PersonSummary;
  mentor: PersonSummary;
  decision: Tag;
  last_activity_at: IsoDate;
  agreed_session_count: number;
  pending_proposals: number;
  next_session: Session | null;
  /** One-off only: a session has been confirmed, so no new proposals (D-13). */
  one_off_used: boolean;
  blocked_by_me: boolean;
  is_stale: boolean;
}

/** The only fields an admin receives for GET /mentorships/{id} (R9, D-12). */
export interface AdminMentorshipView {
  mentorship_status: MentorshipStatus;
  agreed_session_count: number;
}

export interface Message {
  id: number;
  mentorship_id: number;
  sender: PersonSummary;
  body: string;
  created_at: IsoDate;
}

export interface Notification {
  id: number;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  created_at: IsoDate;
  read_at: IsoDate | null;
}

export interface CreateReportInput {
  reported_user_id: number;
  mentorship_id?: number | null;
  reason: string;
}

export interface Report {
  id: number;
  reporter: PersonSummary;
  reported: PersonSummary & { account_status: AccountStatus };
  mentorship_id: number | null;
  reason: string;
  status: ReportStatus;
  admin_action: AdminAction | null;
  created_at: IsoDate;
  resolved_at: IsoDate | null;
  resolved_by: PersonSummary | null;
}

export interface VerificationQueueItem {
  user: PersonSummary;
  submitted_at: IsoDate;
  resubmitted: boolean;
  /** Facts the admin checks. Mentor facts are self-declared claims. */
  details: string[];
  iitm_email: boolean;
}

export interface AdminUserRow {
  id: number;
  name: string;
  role: Role;
  account_status: AccountStatus;
  verification_status: VerificationStatus;
  hidden: boolean;
  created_at: IsoDate;
  open_reports: number;
}

export interface AdminUserSearchParams {
  q?: string;
  role?: Role;
  account_status?: AccountStatus;
  page?: number;
  page_size?: number;
}

export interface AuditEntry {
  id: number;
  /** Null means SYSTEM (a scheduled job). */
  actor: PersonSummary | null;
  entity_type: AuditEntityType;
  entity_id: number;
  action: string;
  from_status: string | null;
  to_status: string | null;
  reason: string | null;
  created_at: IsoDate;
}

export interface AuditSearchParams {
  entity_type?: AuditEntityType;
  entity_id?: number;
  page?: number;
  page_size?: number;
}

/** Admin-editable rule values (R14, D-09), and one on/off switch (D-17). */
export interface Settings {
  pending_request_limit: number;
  request_expiry_days: number;
  reminder_first_day: number;
  reminder_second_day: number;
  rerequest_cooldown_days: number;
  default_capacity: number;
  max_capacity: number;
  ongoing_mentorship_limit: number;
  question_min_chars: number;
  question_max_chars: number;
  feedback_window_days: number;
  rating_min_count: number;
  inactivity_nudge_days: number;
  stale_flag_days: number;
  /** D-17: a new student whose profile is filled in is verified without waiting for an admin. */
  auto_verify_students: boolean;
}

export interface FunnelInsight {
  requests: number;
  accepted: number;
  first_session: number;
  continued: number;
  outcomes: Record<RequestStatus, number>;
}

export interface MentorLoadRow {
  mentor: PersonSummary;
  places_used: number;
  capacity: number;
  availability: Availability;
}

export interface MentorLoadInsight {
  rows: MentorLoadRow[];
  stale_mentorships: number;
}

export interface ResponseTimeInsight {
  median_days: number | null;
  buckets: { label: string; count: number }[];
}

export interface UnmetDemandRow {
  tag: Tag;
  /** Verified students whose profile lists this pathway or domain. */
  students: number;
  mentors_total: number;
  mentors_with_room: number;
}

export interface FeedbackInsight {
  average: number | null;
  count: number;
  distribution: { rating: number; count: number }[];
}

/** A mentor's results for the period. Counts only, never message or note content (D-12). */
export interface MentorPerformanceRow {
  mentor: PersonSummary;
  band: PerformanceBand;
  /** Plain-language facts behind the band, e.g. "Average rating 4.6 from 7". */
  reasons: string[];
  /** Ratings from students. The average stays null below `min_count` ratings (D-07). */
  rating: RatingSummary;
  requests_received: number;
  /** Accepted or declined before the request expired. */
  requests_answered: number;
  requests_expired: number;
  /** answered / (answered + expired); null when neither happened. */
  reply_rate: number | null;
  median_reply_days: number | null;
  sessions_completed: number;
  sessions_missed: number;
}

/** A student's results for the period. Counts only (D-12). */
/** The Progress Index (PROGRESS-TRACKING.md), as of now: from all of a student's history, whatever the period. */
export interface StudentProgress {
  /** 0 to 100; null until an agreed session is due. */
  index: number | null;
  /** Null until there are 5 complete weeks of activity. */
  trend: Trend | null;
  flags: ProgressFlag[];
  /** The parts of the index, each 0 to 1, null without data. */
  attendance: number | null;
  rating: number | null;
  engagement: number | null;
  /** The share of agreed sessions the student proposed. */
  initiative: number | null;
}

export interface StudentPerformanceRow {
  student: PersonSummary;
  /** From the Progress Index: 75+ HIGH, 50 to 74 STEADY, under 50 or any flag LOW, too little evidence NEW. */
  band: PerformanceBand;
  /** The facts behind the index, the ones behind a flag first. */
  reasons: string[];
  progress: StudentProgress;
  sessions_completed: number;
  sessions_missed: number;
  /** completed / (completed + missed); null before any agreed session has happened. */
  attendance: number | null;
  /** Ratings mentors gave their sessions with this student. Average null below `min_count`. */
  rating: RatingSummary;
  /** Completed sessions this student has rated. */
  feedback_given: number;
  /**
   * What they did on each of the last 30 days, oldest first, today last, whatever the period: sessions held, messages
   * sent (counted, never read) and feedback given. No sign-ins (D-16).
   */
  recent_activity: DayCount[];
}

export interface PerformanceInsight {
  mentors: MentorPerformanceRow[];
  students: StudentPerformanceRow[];
  /** Verified students left out because they have no mentorship yet. */
  students_without_mentorship: number;
}

/** A day in India time (D-16), as YYYY-MM-DD. */
export interface DayCount {
  date: string;
  count: number;
}

export interface ActivityWeek {
  /** The Monday the week starts on, in India time, as YYYY-MM-DD. */
  week_start: string;
  /** Student and mentor accounts created, and verified, that week. Admins aren't counted. */
  sign_ups: number;
  verified: number;
  requests: number;
  /** Agreed that week (D-13). */
  sessions: number;
}

export interface ActivityInsight {
  /** Students who signed in on each of the last 30 days, oldest first, today last. Each student counts once a day. */
  student_sign_ins: DayCount[];
  /** Different students who signed in at least once in those 30 days. */
  students_signed_in: number;
  /** Student accounts that can sign in: active, whether verified or not. */
  students_total: number;
  /** The last 12 weeks, oldest first, this week last. */
  weeks: ActivityWeek[];
}
