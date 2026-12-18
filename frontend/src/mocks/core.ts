import { ApiError, type ErrorCode } from '@/api/errors';
import type {
  AuditEntityType,
  Availability,
  Me,
  MentorCard,
  MentorProfile,
  MentorRelationship,
  MentoringRequest,
  Mentorship,
  NotificationType,
  PersonSummary,
  RatingSummary,
  Role,
  Session,
  StudentProfile,
  Tag,
  TagGroups,
} from '@/types';
import { sortCareer } from '@/utils/career';
import { addDays, clock, daysBetween } from '@/mocks/clock';
import {
  clearPersisted,
  loadPersisted,
  nextId,
  onPersistedByOtherTab,
  persist,
  type Db,
  type MentorProfileRow,
  type MentorshipRow,
  type RequestRow,
  type SessionRow,
  type UserRow,
} from '@/mocks/db';
import { createSeed } from '@/mocks/seed';

// ---- Store -------------------------------------------------------------------

let db: Db = loadPersisted() ?? createSeed();
// Tabs of the demo share one database, and so one session, as tabs share the backend's cookie.
onPersistedByOtherTab((saved) => {
  db = saved;
});

export function getDb(): Db {
  return db;
}

export function resetDb(): void {
  clearPersisted();
  db = createSeed();
  persist(db);
}

const DELAY_MS =
  import.meta.env.MODE === 'test' ? 0 : Number(import.meta.env.VITE_MOCK_DELAY_MS ?? 250) || 0;

/**
 * Runs one mock request. The handler body is synchronous, so every check and
 * write inside it is atomic: two concurrent calls can't both pass a limit.
 */
export async function handle<T>(fn: (db: Db) => T): Promise<T> {
  if (DELAY_MS > 0) {
    await new Promise((resolve) => setTimeout(resolve, DELAY_MS * (0.6 + Math.random() * 0.8)));
  }
  try {
    sweep(db);
    const result = fn(db);
    return result === undefined ? result : structuredClone(result);
  } finally {
    persist(db);
  }
}

// ---- Errors ------------------------------------------------------------------

export function fail(status: number, code: ErrorCode, message: string, fields?: Record<string, string>): never {
  throw new ApiError(status, code, message, fields);
}

export function invalid(message: string, fields?: Record<string, string>): never {
  return fail(400, 'VALIDATION', message, fields);
}

export function conflict(code: ErrorCode, message: string): never {
  return fail(409, code, message);
}

export function forbidden(message = "You don't have permission to do that."): never {
  return fail(403, 'FORBIDDEN', message);
}

export function notFound(what = 'That record'): never {
  return fail(404, 'NOT_FOUND', `${what} wasn't found.`);
}

// ---- Auth guards -------------------------------------------------------------

export function currentUser(d: Db): UserRow {
  const user = d.users.find((u) => u.id === d.current_user_id);
  if (!user) fail(401, 'UNAUTHENTICATED', 'Please log in to continue.');
  return user;
}

export function requireRole(d: Db, ...roles: Role[]): UserRow {
  const user = currentUser(d);
  if (!roles.includes(user.role)) forbidden();
  return user;
}

export function requireActiveAccount(user: UserRow): void {
  if (user.account_status === 'SUSPENDED') fail(403, 'ACCOUNT_SUSPENDED', 'Your account is suspended.');
  if (user.account_status === 'DEACTIVATED') fail(403, 'ACCOUNT_DEACTIVATED', 'This account is deactivated.');
}

export function requireVerified(user: UserRow): void {
  if (user.verification_status !== 'VERIFIED') {
    fail(403, 'NOT_VERIFIED', 'Your account is waiting for admin verification.');
  }
}

export function userById(d: Db, id: number): UserRow {
  return d.users.find((u) => u.id === id) ?? notFound('That user');
}

// ---- Side effects ------------------------------------------------------------

export function audit(
  d: Db,
  actorId: number | null,
  entityType: AuditEntityType,
  entityId: number,
  action: string,
  from: string | null,
  to: string | null,
  reason: string | null = null,
): void {
  d.audit.push({
    id: nextId(d, 'audit'),
    actor_id: actorId,
    entity_type: entityType,
    entity_id: entityId,
    action,
    from_status: from,
    to_status: to,
    reason,
    created_at: clock.nowIso(),
  });
}

export function notify(
  d: Db,
  userId: number,
  type: NotificationType,
  title: string,
  body: string,
  link: string | null,
): void {
  d.notifications.push({
    id: nextId(d, 'notifications'),
    user_id: userId,
    type,
    title,
    body,
    link,
    created_at: clock.nowIso(),
    read_at: null,
  });
}

// ---- Scheduled jobs, run before every call -----------------------------------

/** Sign-ins are kept this long, then deleted (D-16). */
export const SIGN_IN_KEEP_DAYS = 90;

/**
 * The backend's periodic job (D-02, D-08, D-16), plus the read-time check that
 * keeps an expired request from ever showing as pending.
 */
export function sweep(d: Db): void {
  const now = clock.nowIso();
  const s = d.settings;
  const keepFrom = addDays(now, -SIGN_IN_KEEP_DAYS);
  if (d.sign_ins.some((r) => r.signed_in_at < keepFrom)) {
    d.sign_ins = d.sign_ins.filter((r) => r.signed_in_at >= keepFrom);
  }
  for (const r of d.requests) {
    if (r.status !== 'PENDING') continue;
    if (r.expires_at <= now) {
      r.status = 'EXPIRED';
      r.decided_at = r.expires_at;
      audit(d, null, 'MENTORING_REQUEST', r.id, 'EXPIRE', 'PENDING', 'EXPIRED');
      const mentor = firstName(d, r.mentor_id);
      notify(d, r.student_id, 'REQUEST_EXPIRED', `Your request to ${mentor} expired`, 'No reply within 7 days. Try one of your suggested mentors.', '/mentors');
      continue;
    }
    const age = daysBetween(r.created_at, now);
    const due = (age >= s.reminder_second_day ? 2 : 0) || (age >= s.reminder_first_day ? 1 : 0);
    if (due > r.reminders_sent) {
      r.reminders_sent = due;
      const daysLeft = Math.max(1, Math.ceil(daysBetween(now, r.expires_at)));
      notify(d, r.mentor_id, 'REQUEST_REMINDER', `Reminder: ${firstName(d, r.student_id)} is waiting for a reply`, `The request expires in ${daysLeft} day${daysLeft === 1 ? '' : 's'}.`, '/mentor/requests');
    }
  }
  for (const m of d.mentorships) {
    if (m.status !== 'ACTIVE' && m.status !== 'PAUSED') continue;
    if (m.nudged_at === null && daysBetween(m.last_activity_at, now) >= s.inactivity_nudge_days) {
      m.nudged_at = now;
      for (const uid of [m.student_id, m.mentor_id]) {
        notify(d, uid, 'INACTIVITY_NUDGE', 'Your mentorship has been quiet for a while', 'Send a message or propose a session to keep it going.', `/mentorships/${m.id}`);
      }
    }
  }
}

// ---- Derived facts -----------------------------------------------------------

export function firstName(d: Db, id: number): string {
  return d.users.find((u) => u.id === id)?.name.split(' ')[0] ?? 'Someone';
}

export function person(d: Db, id: number): PersonSummary {
  const u = userById(d, id);
  return { id: u.id, name: u.name, role: u.role };
}

export function tagById(d: Db, id: number): Tag {
  return d.tags.find((t) => t.id === id) ?? notFound('That tag');
}

export function groupTags(d: Db, ids: number[]): TagGroups {
  const tags = ids.map((id) => d.tags.find((t) => t.id === id)).filter((t): t is Tag => Boolean(t));
  const byName = (a: Tag, b: Tag) => a.name.localeCompare(b.name);
  return {
    pathways: tags.filter((t) => t.type === 'PATHWAY').sort(byName),
    domains: tags.filter((t) => t.type === 'DOMAIN').sort(byName),
    skills: tags.filter((t) => t.type === 'SKILL').sort(byName),
  };
}

export function mentorProfileRow(d: Db, userId: number): MentorProfileRow {
  return d.mentor_profiles.find((p) => p.user_id === userId) ?? notFound('That mentor profile');
}

const OPEN_MENTORSHIP: MentorshipRow['status'][] = ['ACTIVE', 'PAUSED'];

/** R3: ACTIVE plus PAUSED mentorships count against capacity. */
export function placesUsed(d: Db, mentorId: number): number {
  return d.mentorships.filter((m) => m.mentor_id === mentorId && OPEN_MENTORSHIP.includes(m.status)).length;
}

export function availability(d: Db, profile: MentorProfileRow): Availability {
  if (!profile.accepting_requests) return 'NOT_ACCEPTING';
  return placesUsed(d, profile.user_id) >= profile.capacity ? 'FULL' : 'OPEN';
}

/** R5: only verified mentors with active, visible accounts are discoverable. */
export function isDiscoverableMentor(user: UserRow | undefined): user is UserRow {
  return Boolean(
    user &&
      user.role === 'MENTOR' &&
      user.verification_status === 'VERIFIED' &&
      user.account_status === 'ACTIVE' &&
      !user.hidden,
  );
}

/** R4: ongoing mentorships a student holds (one-off calls don't count). */
export function ongoingCount(d: Db, studentId: number): number {
  return d.mentorships.filter(
    (m) => m.student_id === studentId && m.mode === 'ONGOING' && OPEN_MENTORSHIP.includes(m.status),
  ).length;
}

export function pendingCount(d: Db, studentId: number): number {
  return d.requests.filter((r) => r.student_id === studentId && r.status === 'PENDING').length;
}

export function isBlockedPair(d: Db, a: number, b: number): boolean {
  return d.blocks.some((x) => (x.blocker_id === a && x.blocked_id === b) || (x.blocker_id === b && x.blocked_id === a));
}

export function cooldownEnd(d: Db, r: RequestRow): string | null {
  if ((r.status !== 'DECLINED' && r.status !== 'EXPIRED') || !r.decided_at) return null;
  return addDays(r.decided_at, d.settings.rerequest_cooldown_days);
}

/** R2 and D-03: how this student currently relates to this mentor. */
export function relationship(d: Db, studentId: number, mentorId: number): MentorRelationship | null {
  const pending = d.requests.find((r) => r.student_id === studentId && r.mentor_id === mentorId && r.status === 'PENDING');
  if (pending) return { kind: 'PENDING_REQUEST', request_id: pending.id };
  const ms = d.mentorships.find((m) => m.student_id === studentId && m.mentor_id === mentorId && OPEN_MENTORSHIP.includes(m.status));
  if (ms) return { kind: 'MENTORSHIP', mentorship_id: ms.id };
  const now = clock.nowIso();
  const cooldowns = d.requests
    .filter((r) => r.student_id === studentId && r.mentor_id === mentorId)
    .map((r) => cooldownEnd(d, r))
    .filter((end): end is string => Boolean(end && end > now))
    .sort();
  const until = cooldowns[cooldowns.length - 1];
  return until ? { kind: 'COOLDOWN', until } : null;
}

export function ratingSummary(d: Db, mentorId: number): RatingSummary {
  const sessionIds = new Set(
    d.sessions
      .filter((s) => d.mentorships.some((m) => m.id === s.mentorship_id && m.mentor_id === mentorId))
      .map((s) => s.id),
  );
  const ratings = d.feedback.filter((f) => sessionIds.has(f.session_id) && f.given_by !== mentorId).map((f) => f.rating);
  const min = d.settings.rating_min_count;
  const average = ratings.length >= min ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null;
  return { count: ratings.length, average, min_count: min };
}

export function medianReplyDays(d: Db, mentorId: number): number | null {
  const days = d.requests
    .filter((r) => r.mentor_id === mentorId && (r.status === 'ACCEPTED' || r.status === 'DECLINED') && r.decided_at)
    .map((r) => daysBetween(r.created_at, r.decided_at as string))
    .sort((a, b) => a - b);
  if (!days.length) return null;
  const mid = Math.floor(days.length / 2);
  const median = days.length % 2 ? (days[mid] as number) : ((days[mid - 1] as number) + (days[mid] as number)) / 2;
  return Math.round(median * 10) / 10;
}

export function isStale(d: Db, m: MentorshipRow): boolean {
  return OPEN_MENTORSHIP.includes(m.status) && daysBetween(m.last_activity_at, clock.nowIso()) >= d.settings.stale_flag_days;
}

// ---- Views (what the API returns) ---------------------------------------------

/**
 * A pathway and a domain, the tags matching runs on: a new account joins the verification queue once its
 * profile has both. Always true for admins.
 */
export function profileComplete(d: Db, u: UserRow): boolean {
  if (u.role === 'ADMIN') return true;
  const profiles = u.role === 'STUDENT' ? d.student_profiles : d.mentor_profiles;
  const tagIds = profiles.find((p) => p.user_id === u.id)?.tag_ids ?? [];
  const types = new Set(tagIds.map((id) => d.tags.find((t) => t.id === id)?.type));
  return types.has('PATHWAY') && types.has('DOMAIN');
}

export function meView(d: Db, u: UserRow): Me {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    account_status: u.account_status,
    verification_status: u.verification_status,
    rejection_reason: u.rejection_reason,
    can_resubmit:
      u.verification_status === 'REJECTED' &&
      Boolean(u.profile_edited_at && u.rejected_at && u.profile_edited_at > u.rejected_at),
    avatar_url: u.avatar_url,
    created_at: u.created_at,
    profile_complete: profileComplete(d, u),
  };
}

export function studentProfileView(d: Db, userId: number): StudentProfile {
  const p = d.student_profiles.find((x) => x.user_id === userId) ?? notFound('That student profile');
  return {
    user_id: p.user_id,
    level: p.level,
    expected_graduation: p.expected_graduation,
    summary: p.summary,
    career: sortCareer(p.career),
    linkedin_url: p.linkedin_url,
    github_url: p.github_url,
    cv_url: p.cv_url,
    ...groupTags(d, p.tag_ids),
  };
}

export function mentorProfileView(d: Db, userId: number): MentorProfile {
  const p = mentorProfileRow(d, userId);
  return {
    user_id: p.user_id,
    graduation_year: p.graduation_year,
    current_role: p.current_role,
    organisation: p.organisation,
    experience: p.experience,
    career: sortCareer(p.career),
    modes_offered: p.modes_offered,
    capacity: p.capacity,
    accepting_requests: p.accepting_requests,
    places_used: placesUsed(d, userId),
    linkedin_url: p.linkedin_url,
    github_url: p.github_url,
    cv_url: p.cv_url,
    ...groupTags(d, p.tag_ids),
  };
}

export function mentorCard(d: Db, mentorId: number, viewer: UserRow): MentorCard {
  const u = userById(d, mentorId);
  const p = mentorProfileRow(d, mentorId);
  return {
    id: u.id,
    name: u.name,
    graduation_year: p.graduation_year,
    current_role: p.current_role,
    organisation: p.organisation,
    modes_offered: p.modes_offered,
    availability: availability(d, p),
    relationship: viewer.role === 'STUDENT' ? relationship(d, viewer.id, mentorId) : null,
    ...groupTags(d, p.tag_ids),
  };
}

export function requestView(d: Db, r: RequestRow): MentoringRequest {
  const student = userById(d, r.student_id);
  const sp = d.student_profiles.find((p) => p.user_id === r.student_id);
  const ms = d.mentorships.find((m) => m.request_id === r.id);
  return {
    id: r.id,
    student: {
      id: student.id,
      name: student.name,
      role: student.role,
      level: sp?.level ?? 'DEGREE',
      expected_graduation: sp?.expected_graduation ?? '',
    },
    mentor: person(d, r.mentor_id),
    decision: tagById(d, r.decision_tag_id),
    already_tried: r.already_tried,
    question: r.question,
    mode: r.mode,
    status: r.status,
    decline_reason: r.decline_reason,
    decline_note: r.decline_note,
    referred_mentor: r.referred_mentor_id ? person(d, r.referred_mentor_id) : null,
    created_at: r.created_at,
    expires_at: r.expires_at,
    decided_at: r.decided_at,
    mentorship_id: ms?.id ?? null,
    can_request_again_at: cooldownEnd(d, r),
  };
}

export function sessionView(d: Db, s: SessionRow, viewerId: number): Session {
  const mine = d.feedback.find((f) => f.session_id === s.id && f.given_by === viewerId) ?? null;
  const closesAt = s.completed_at ? addDays(s.completed_at, d.settings.feedback_window_days) : null;
  return {
    id: s.id,
    mentorship_id: s.mentorship_id,
    scheduled_at: s.scheduled_at,
    duration_min: s.duration_min,
    meet_link: s.meet_link,
    agenda: s.agenda,
    shared_notes: s.shared_notes,
    status: s.status,
    proposed_by: person(d, s.proposed_by),
    confirmed_at: s.confirmed_at,
    created_at: s.created_at,
    completed_at: s.completed_at,
    missed_by: s.status === 'MISSED' ? (s.missed_by ?? null) : null,
    feedback: {
      open: s.status === 'COMPLETED' && !mine && closesAt !== null && closesAt > clock.nowIso(),
      closes_at: closesAt,
      mine: mine ? { rating: mine.rating, comment: mine.comment, created_at: mine.created_at } : null,
    },
  };
}

export function mentorshipView(d: Db, m: MentorshipRow, viewerId: number): Mentorship {
  const sessions = d.sessions.filter((s) => s.mentorship_id === m.id);
  const now = clock.nowIso();
  const upcoming = sessions
    .filter((s) => s.status === 'SCHEDULED' && s.scheduled_at >= now)
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0];
  const proposed = sessions
    .filter((s) => s.status === 'PROPOSED')
    .sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at))[0];
  const next = upcoming ?? proposed ?? null;
  const other = viewerId === m.student_id ? m.mentor_id : m.student_id;
  const request = d.requests.find((r) => r.id === m.request_id);
  return {
    id: m.id,
    request_id: m.request_id,
    mode: m.mode,
    status: m.status,
    started_at: m.started_at,
    ended_at: m.ended_at,
    end_reason: m.end_reason,
    student: person(d, m.student_id),
    mentor: person(d, m.mentor_id),
    decision: request ? tagById(d, request.decision_tag_id) : (d.tags[0] as Tag),
    last_activity_at: m.last_activity_at,
    agreed_session_count: sessions.filter((s) => s.confirmed_at !== null).length,
    pending_proposals: sessions.filter((s) => s.status === 'PROPOSED').length,
    next_session: next ? sessionView(d, next, viewerId) : null,
    one_off_used: m.mode === 'ONE_OFF' && sessions.some((s) => s.confirmed_at !== null),
    blocked_by_me: d.blocks.some((b) => b.blocker_id === viewerId && b.blocked_id === other),
    is_stale: isStale(d, m),
  };
}

// ---- Validation helpers ----------------------------------------------------------

export function requireText(value: unknown, field: string, label: string, min = 1, max = 2000): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < min) invalid(`${label} ${min > 1 ? `needs at least ${min} characters` : 'is required'}.`, { [field]: 'required' });
  if (text.length > max) invalid(`${label} can be at most ${max} characters.`, { [field]: 'too_long' });
  return text;
}

export function requireInt(value: unknown, field: string, label: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    invalid(`${label} must be a whole number from ${min} to ${max}.`, { [field]: 'range' });
  }
  return value;
}

export function touch(m: MentorshipRow): void {
  m.last_activity_at = clock.nowIso();
  m.nudged_at = null;
}
