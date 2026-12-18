import type {
  AccountStatus,
  AdminAction,
  AuditEntityType,
  CareerEntry,
  DeclineReason,
  Mode,
  ModesOffered,
  MentorshipStatus,
  NotificationType,
  ReportStatus,
  RequestStatus,
  Role,
  MissedBy,
  SessionStatus,
  Settings,
  StudentLevel,
  Tag,
  VerificationStatus,
} from '@/types';

// Rows as the backend would store them (REQUIREMENTS-ANALYSIS.md §2).
// Never returned directly: core.ts builds the public views from these.

export interface UserRow {
  id: number;
  email: string;
  /** The Google account's stable ID. Sign-in finds accounts by this, never by email. */
  google_sub: string;
  avatar_url: string | null;
  name: string;
  role: Role;
  account_status: AccountStatus;
  verification_status: VerificationStatus;
  rejection_reason: string | null;
  rejected_at: string | null;
  profile_edited_at: string | null;
  submitted_at: string;
  resubmitted: boolean;
  verified_at: string | null;
  hidden: boolean;
  created_at: string;
}

export interface StudentProfileRow {
  user_id: number;
  level: StudentLevel;
  expected_graduation: string;
  summary: string;
  career: CareerEntry[];
  linkedin_url: string | null;
  github_url: string | null;
  cv_url: string | null;
  tag_ids: number[];
}

export interface MentorProfileRow {
  user_id: number;
  graduation_year: number;
  current_role: string;
  organisation: string;
  experience: string;
  /** Stored newest first (see sortCareer in core.ts). */
  career: CareerEntry[];
  modes_offered: ModesOffered;
  capacity: number;
  accepting_requests: boolean;
  linkedin_url: string | null;
  github_url: string | null;
  cv_url: string | null;
  tag_ids: number[];
}

export interface RequestRow {
  id: number;
  student_id: number;
  mentor_id: number;
  decision_tag_id: number;
  already_tried: string;
  question: string;
  mode: Mode;
  status: RequestStatus;
  decline_reason: DeclineReason | null;
  decline_note: string | null;
  referred_mentor_id: number | null;
  created_at: string;
  expires_at: string;
  decided_at: string | null;
  reminders_sent: number;
}

export interface MentorshipRow {
  id: number;
  request_id: number;
  student_id: number;
  mentor_id: number;
  mode: Mode;
  status: MentorshipStatus;
  started_at: string;
  ended_at: string | null;
  end_reason: string | null;
  last_activity_at: string;
  nudged_at: string | null;
}

export interface MessageRow {
  id: number;
  mentorship_id: number;
  sender_id: number;
  body: string;
  created_at: string;
}

export interface SessionRow {
  id: number;
  mentorship_id: number;
  scheduled_at: string;
  duration_min: number;
  meet_link: string | null;
  agenda: string;
  shared_notes: string;
  status: SessionStatus;
  proposed_by: number;
  confirmed_at: string | null;
  created_at: string;
  completed_at: string | null;
  /** Who the mentor said missed it; null unless MISSED. */
  missed_by: MissedBy | null;
}

export interface FeedbackRow {
  id: number;
  session_id: number;
  given_by: number;
  rating: number;
  comment: string;
  created_at: string;
}

export interface ReportRow {
  id: number;
  reporter_id: number;
  reported_user_id: number;
  mentorship_id: number | null;
  reason: string;
  status: ReportStatus;
  admin_action: AdminAction | null;
  created_at: string;
  resolved_at: string | null;
  resolved_by: number | null;
}

export interface BlockRow {
  blocker_id: number;
  blocked_id: number;
  created_at: string;
}

export interface NotificationRow {
  id: number;
  user_id: number;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  created_at: string;
  read_at: string | null;
}

export interface AuditRow {
  id: number;
  actor_id: number | null;
  entity_type: AuditEntityType;
  entity_id: number;
  action: string;
  from_status: string | null;
  to_status: string | null;
  reason: string | null;
  created_at: string;
}

/** One sign-in, sign-up included: who and when, nothing else (D-16). Deleted after SIGN_IN_KEEP_DAYS. */
export interface SignInRow {
  id: number;
  user_id: number;
  signed_in_at: string;
}

/** A tag merged into another (backend tag_merges): a student who types its name gets the kept tag. */
export interface TagMergeRow {
  tag_id: number;
  into_tag_id: number;
  merged_by: number;
  merged_at: string;
}

/** Two tags an admin said are not the same (backend tag_pair_dismissals). tag_id is the lower id. */
export interface TagDismissalRow {
  tag_id: number;
  other_tag_id: number;
  dismissed_by: number;
  dismissed_at: string;
}

export interface Db {
  version: number;
  seq: Partial<Record<Table, number>>;
  current_user_id: number | null;
  users: UserRow[];
  student_profiles: StudentProfileRow[];
  mentor_profiles: MentorProfileRow[];
  tags: Tag[];
  tag_merges: TagMergeRow[];
  tag_dismissals: TagDismissalRow[];
  requests: RequestRow[];
  mentorships: MentorshipRow[];
  messages: MessageRow[];
  sessions: SessionRow[];
  feedback: FeedbackRow[];
  reports: ReportRow[];
  blocks: BlockRow[];
  notifications: NotificationRow[];
  audit: AuditRow[];
  sign_ins: SignInRow[];
  settings: Settings;
}

// Bump when the shape changes, so a copy saved by an older build is discarded.
export const DB_VERSION = 10;
const STORAGE_KEY = 'mentor-connect.mock-db';

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPersisted(): Db | null {
  const store = storage();
  if (!store) return null;
  try {
    const raw = store.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Db;
    return parsed.version === DB_VERSION ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Calls `handler` with the database each time another tab of the demo saves it. A `storage` event never
 * fires in the tab that saved, so a tab doesn't hear its own saves.
 */
export function onPersistedByOtherTab(handler: (db: Db) => void): void {
  if (typeof window === 'undefined') return;
  window.addEventListener('storage', (event) => {
    if (event.key !== STORAGE_KEY || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as Db;
      if (parsed.version === DB_VERSION) handler(parsed);
    } catch {
      // A broken copy: keep this tab's own.
    }
  });
}

export function persist(db: Db): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Quota or privacy mode: the demo still works in memory.
  }
}

export function clearPersisted(): void {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}

export type Table =
  | 'users'
  | 'tags'
  | 'requests'
  | 'mentorships'
  | 'messages'
  | 'sessions'
  | 'feedback'
  | 'reports'
  | 'notifications'
  | 'audit'
  | 'sign_ins';

/** Next id for a table, like a database sequence. */
export function nextId(db: Db, table: Table): number {
  const next = (db.seq[table] ?? 0) + 1;
  db.seq[table] = next;
  return next;
}
