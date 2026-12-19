import type { Api, GoogleSignInResult } from '@/api/contract';
import type { ErrorCode } from '@/api/errors';
import { ADMIN_EMAIL, MENTOR_EMAIL, STUDENT_EMAIL, isIitmDomain } from '@/constants/iitmEmail';
import {
  CAREER_KINDS,
  DECLINE_REASONS,
  MODES,
  MISSED_BY,
  MODES_OFFERED,
  REQUEST_STATUSES,
  STUDENT_LEVELS,
  TAG_TYPES,
  type ActivityInsight,
  type DayCount,
  type AdminMentorshipView,
  type AdminUserRow,
  type AuditEntry,
  type CareerEntry,
  type Eligibility,
  type InsightsPeriod,
  type MentorDetail,
  type MentorPerformanceRow,
  type MentorSuggestion,
  type SuggestionTier,
  type Paginated,
  type PerformanceBand,
  type PerformanceInsight,
  type PossibleDuplicate,
  type RatingSummary,
  type Report,
  type RequestStatus,
  type Settings,
  type StudentPerformanceRow,
  type Tag,
  type TagGroups,
  type TagUsage,
  type VerificationQueueItem,
} from '@/types';
import { CAREER_EARLIEST_YEAR, CAREER_MAX_ENTRIES, sortCareer } from '@/utils/career';
import { HEALTH } from '@/utils/health';
import { addDays, clock, daysBetween } from '@/mocks/clock';
import { nextId, type Db, type MentorshipRow, type RequestRow, type SessionRow, type UserRow } from '@/mocks/db';
import { MATCH_WEIGHTS, relatedReason, similarity } from '@/mocks/semantics';
import { coach } from '@/mocks/coach';
import { suggestReferrals } from '@/mocks/referrals';
import { ENGAGEMENT_MIN_WEEKS, RATING_PRIOR_FALLBACK, assess, baseline, weeklyActivity, type Evidence, type Platform, type Progress } from '@/mocks/progress';

// Suggestion tiers, as in the backend's discovery/constants.py.
const SUGGESTION_LIMIT = 10;
const STRONG_MATCH_LIMIT = 6;
const STRONG_MATCH_MIN_COSINE = 0.5;
import { likeness } from '@/mocks/tagDuplicates';
import { knownTerm, termMatches, validTerm } from '@/mocks/tagMatches';
import { termName } from '@/mocks/terms';
import { makeMockSignupToken, readMockGoogleCredential, readMockSignupToken, type MockSignupClaims } from '@/mocks/google';
import { DEFAULT_SETTINGS, MOCK_ADMIN_EMAILS } from '@/mocks/seed';
import {
  audit,
  availability,
  conflict,
  currentUser,
  fail,
  firstName,
  forbidden,
  groupTags,
  handle,
  invalid,
  isBlockedPair,
  isDiscoverableMentor,
  isStale,
  medianReplyDays,
  meView,
  profileComplete,
  mentorCard,
  mentorProfileRow,
  mentorProfileView,
  mentorshipView,
  notFound,
  notify,
  ongoingCount,
  pendingCount,
  person,
  placesUsed,
  ratingSummary,
  relationship,
  requestView,
  requireActiveAccount,
  requireInt,
  requireRole,
  requireText,
  requireVerified,
  sessionView,
  studentProfileView,
  tagById,
  touch,
  userById,
} from '@/mocks/core';

const LEVEL_LABEL = { FOUNDATION: 'Foundation level', DIPLOMA: 'Diploma level', DEGREE: 'Degree level' } as const;
const MODE_LABEL = { ONE_OFF: 'one-off calls', ONGOING: 'ongoing mentorship', BOTH: 'one-off calls and ongoing mentorship' } as const;

function paginate<T>(items: T[], page = 1, pageSize = 20): Paginated<T> {
  const size = Math.max(1, Math.min(100, pageSize));
  const p = Math.max(1, page);
  return { items: items.slice((p - 1) * size, p * size), total: items.length, page: p, page_size: size };
}

function periodStart(period: InsightsPeriod | undefined): string {
  if (period === '30d') return addDays(clock.nowIso(), -30);
  if (period === 'term') return addDays(clock.nowIso(), -120);
  return '';
}

const AUTO_VERIFY_REASON = 'Verified automatically: a new student filled in their profile (D-17)';

/** PENDING → VERIFIED, audited and notified. `actorId` null is the system (D-17). */
function markVerified(d: Db, user: UserRow, actorId: number | null, reason: string | null = null): void {
  user.verification_status = 'VERIFIED';
  user.verified_at = clock.nowIso();
  audit(d, actorId, 'USER', user.id, 'VERIFY', 'PENDING', 'VERIFIED', reason);
  const student = user.role === 'STUDENT';
  notify(d, user.id, 'ACCOUNT_VERIFIED', 'Your account is verified', student ? 'You can now send mentoring requests.' : 'Students can now find you and send requests.', student ? '/mentors' : '/mentor');
}

/**
 * D-17: while the switch is on, a student whose profile is filled in for the first time is verified at
 * once. Students already in the queue, and anyone an admin rejected, still wait for an admin.
 */
function verifyNewStudent(d: Db, user: UserRow): void {
  if (d.settings.auto_verify_students && user.verification_status === 'PENDING' && !user.rejected_at) {
    markVerified(d, user, null, AUTO_VERIFY_REASON);
  }
}

function markProfileEdited(user: UserRow): void {
  user.profile_edited_at = clock.nowIso();
}

function validateTagIds(d: Db, ids: unknown): number[] {
  if (!Array.isArray(ids)) invalid('Tags must be a list.', { tag_ids: 'invalid' });
  const unique = [...new Set(ids)];
  for (const id of unique) {
    const tag = d.tags.find((t) => t.id === id);
    if (!tag || !tag.active) invalid('Pick tags from the list.', { tag_ids: 'unknown_tag' });
  }
  return unique as number[];
}

/** A career path from the profile form: up to 8 entries with sensible years. */
const LINK_RULES = {
  linkedin_url: { label: 'LinkedIn profile', hosts: ['linkedin.com'] },
  github_url: { label: 'GitHub profile', hosts: ['github.com'] },
  cv_url: { label: 'CV', hosts: [] as string[] },
} as const;

/** Profile links (backend/app/modules/profiles/schemas.py): https only, on the right site; empty clears; left out is kept. */
function saveLinks(row: { linkedin_url: string | null; github_url: string | null; cv_url: string | null }, input: Record<string, unknown>): void {
  for (const [field, rule] of Object.entries(LINK_RULES) as [keyof typeof LINK_RULES, (typeof LINK_RULES)[keyof typeof LINK_RULES]][]) {
    if (input[field] === undefined) continue;
    const value = typeof input[field] === 'string' ? input[field].trim() : '';
    if (!value) {
      row[field] = null;
      continue;
    }
    let host = '';
    try {
      const url = new URL(value);
      host = url.protocol === 'https:' ? url.hostname.toLowerCase() : '';
    } catch {
      host = '';
    }
    if (!host) invalid(`Paste the full link to your ${rule.label}, starting with https://.`, { [field]: 'format' });
    if (value.length > 300) invalid('Keep the link to at most 300 characters.', { [field]: 'too_long' });
    if (rule.hosts.length && !rule.hosts.some((h) => host === h || host.endsWith(`.${h}`))) invalid(`That isn't a ${rule.label} link.`, { [field]: 'site' });
    row[field] = value;
  }
}

function validateCareer(value: unknown): CareerEntry[] {
  if (!Array.isArray(value)) invalid('The career path must be a list.', { career: 'invalid' });
  if (value.length > CAREER_MAX_ENTRIES) invalid(`Add at most ${CAREER_MAX_ENTRIES} steps to your career path.`, { career: 'too_many' });
  const thisYear = clock.now().getFullYear();
  const entries = value.map((raw: Partial<CareerEntry>, i): CareerEntry => {
    const field = `career.${i}`;
    if (!raw || !CAREER_KINDS.includes(raw.kind as CareerEntry['kind'])) invalid('Choose work or study for each step.', { [`${field}.kind`]: 'required' });
    const start = requireInt(raw.start_year, `${field}.start_year`, 'Start year', CAREER_EARLIEST_YEAR, thisYear);
    const end = raw.end_year === null || raw.end_year === undefined ? null : requireInt(raw.end_year, `${field}.end_year`, 'End year', start, thisYear);
    return {
      kind: raw.kind as CareerEntry['kind'],
      title: requireText(raw.title, `${field}.title`, 'Role or programme', 2, 80),
      organisation: requireText(raw.organisation, `${field}.organisation`, 'Organisation', 2, 80),
      start_year: start,
      end_year: end,
      summary: typeof raw.summary === 'string' ? requireText(raw.summary, `${field}.summary`, 'Summary', 0, 300) : '',
    };
  });
  return sortCareer(entries);
}

/** The first step on a new mentor's path: what they do now, since they graduated. */
function startingCareer(role: string, organisation: string, graduationYear: number): CareerEntry[] {
  const kind = /\b(student|ms|msc|mba|phd|master)/i.test(role) ? 'STUDY' : 'WORK';
  return [{ kind, title: role, organisation, start_year: graduationYear, end_year: null, summary: '' }];
}

// ---- Google sign-in (mirrors backend/app/security/email_rules.py) ---------------

function notAllowed(message: string): never {
  return fail(403, 'EMAIL_NOT_ALLOWED', message);
}

/** The role this Google account signs in as. The email's structure decides it. */
function roleForGoogleAccount(email: string, hostedDomain: string | null): UserRow['role'] {
  if (!isIitmDomain(hostedDomain)) notAllowed('Sign in with your IITM Google account.');
  if (MOCK_ADMIN_EMAILS.includes(email) && ADMIN_EMAIL.test(email)) return 'ADMIN';
  if (STUDENT_EMAIL.test(email)) return 'STUDENT';
  if (MENTOR_EMAIL.test(email)) return 'MENTOR';
  return notAllowed("This IITM email address can't be used for a student or mentor account.");
}

function signupClaims(token: unknown, role: 'STUDENT' | 'MENTOR'): MockSignupClaims {
  const claims =
    readMockSignupToken(token) ?? fail(400, 'SIGNUP_EXPIRED', 'Your Google sign-in has expired. Continue with Google again.');
  if (claims.role !== role) notAllowed(`This Google account can't sign up as a ${role.toLowerCase()}.`);
  return claims;
}

function newUser(d: Db, claims: MockSignupClaims, name: string): UserRow {
  if (d.users.some((u) => u.google_sub === claims.sub || u.email.toLowerCase() === claims.email)) {
    conflict('EMAIL_TAKEN', 'An account already exists for this Google account. Log in instead.');
  }
  const now = clock.nowIso();
  const user: UserRow = {
    id: nextId(d, 'users'),
    email: claims.email,
    google_sub: claims.sub,
    avatar_url: claims.picture,
    name,
    role: claims.role,
    account_status: 'ACTIVE',
    verification_status: 'PENDING',
    rejection_reason: null,
    rejected_at: null,
    profile_edited_at: now,
    submitted_at: now,
    resubmitted: false,
    verified_at: null,
    hidden: false,
    created_at: now,
  };
  d.users.push(user);
  d.current_user_id = user.id;
  audit(d, user.id, 'USER', user.id, 'REGISTER', null, 'PENDING');
  noteSignIn(d, user.id); // Signing up signs them in.
  return user;
}

/** Saves a sign-in for the activity chart: who and when, nothing else (D-16). */
function noteSignIn(d: Db, userId: number): void {
  d.sign_ins.push({ id: nextId(d, 'sign_ins'), user_id: userId, signed_in_at: clock.nowIso() });
}

// ---- Request eligibility (R1, R2, R3, R5, D-03) --------------------------------

function eligibility(d: Db, student: UserRow, mentorId: number): Eligibility {
  const ok: Eligibility = { allowed: true, code: null, message: null };
  const no = (code: string, message: string): Eligibility => ({ allowed: false, code, message });
  const mentor = userById(d, mentorId);
  const profile = mentorProfileRow(d, mentorId);
  const name = firstName(d, mentorId);
  const s = d.settings;
  if (student.verification_status !== 'VERIFIED') {
    return no('NOT_VERIFIED', 'Your account is waiting for admin verification. You can send requests once it is verified.');
  }
  if (student.account_status !== 'ACTIVE') return no('ACCOUNT_SUSPENDED', 'Your account is not active.');
  if (!isDiscoverableMentor(mentor)) return no('NOT_FOUND', "This mentor isn't available.");
  const rel = relationship(d, student.id, mentorId);
  if (rel?.kind === 'PENDING_REQUEST') return no('DUPLICATE_PENDING', `You already have a pending request with ${name}.`);
  if (rel?.kind === 'MENTORSHIP') return no('ALREADY_MENTORED', `You already have a mentorship with ${name}.`);
  if (rel?.kind === 'COOLDOWN') {
    const date = new Date(rel.until).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return no('COOLDOWN', `You can ask ${name} again from ${date}.`);
  }
  if (isBlockedPair(d, student.id, mentorId)) return no('BLOCKED', "You can't send a request to this mentor.");
  if (pendingCount(d, student.id) >= s.pending_request_limit) {
    return no(
      'PENDING_LIMIT',
      `You already have ${s.pending_request_limit} pending requests, the most allowed. Withdraw one or wait for a reply before sending another.`,
    );
  }
  const avail = availability(d, profile);
  if (avail === 'NOT_ACCEPTING') return no('NOT_ACCEPTING', `${name} isn't accepting requests right now.`);
  if (avail === 'FULL') {
    return no('MENTOR_FULL', `${name} is full right now. Try a suggested mentor, or check back later.`);
  }
  return ok;
}

// ---- Matching (US-10) ------------------------------------------------------------

function matchScore(d: Db, studentId: number, mentorId: number): { score: number; reasons: string[] } {
  const sp = d.student_profiles.find((p) => p.user_id === studentId);
  const mp = mentorProfileRow(d, mentorId);
  if (!sp) return { score: 0, reasons: [] };
  return matchTags(groupTags(d, sp.tag_ids), new Set(mp.tag_ids));
}

function matchTags(mine: TagGroups, theirs: ReadonlySet<number>): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  for (const t of mine.pathways.filter((x) => theirs.has(x.id))) {
    score += MATCH_WEIGHTS.PATHWAY;
    reasons.push(`Same pathway: ${t.name}`);
  }
  for (const t of mine.domains.filter((x) => theirs.has(x.id))) {
    score += MATCH_WEIGHTS.DOMAIN;
    reasons.push(`Same domain: ${t.name}`);
  }
  const skills = mine.skills.filter((x) => theirs.has(x.id)).length;
  if (skills) {
    score += skills * MATCH_WEIGHTS.SKILL;
    reasons.push(`${skills} of your skills match`);
  }
  return { score, reasons };
}

// ---- Mentorship and session helpers -----------------------------------------------

function ownMentorship(d: Db, user: UserRow, mentorshipId: number): MentorshipRow {
  const m = d.mentorships.find((x) => x.id === mentorshipId);
  if (!m) notFound('That mentorship');
  if (m.student_id !== user.id && m.mentor_id !== user.id) notFound('That mentorship');
  return m;
}

function otherParticipant(m: MentorshipRow, userId: number): number {
  return m.student_id === userId ? m.mentor_id : m.student_id;
}

function ownSession(d: Db, user: UserRow, sessionId: number): { s: SessionRow; m: MentorshipRow } {
  const s = d.sessions.find((x) => x.id === sessionId) ?? notFound('That session');
  return { s, m: ownMentorship(d, user, s.mentorship_id) };
}

/** Only the mentor says whether a session happened, so a student can't mark their own attendance, or rate a session
 * that didn't take place. */
function requireMentorOf(user: UserRow, m: MentorshipRow): void {
  if (user.id !== m.mentor_id) forbidden('Only the mentor can mark whether a session happened.');
}

/** D-13: proposals and confirmations need an ACTIVE mentorship and two ACTIVE accounts. */
function requireSessionsOpen(d: Db, m: MentorshipRow): void {
  if (m.status !== 'ACTIVE') {
    conflict('NOT_ACTIVE', `Sessions can only be booked while the mentorship is active. It is ${m.status.toLowerCase()}.`);
  }
  const both = [userById(d, m.student_id), userById(d, m.mentor_id)];
  if (both.some((u) => u.account_status !== 'ACTIVE')) {
    conflict('NOT_ACTIVE', 'Both participants need active accounts to book a session.');
  }
}

function transitionMentorship(
  d: Db,
  m: MentorshipRow,
  actor: number | null,
  allowedFrom: MentorshipRow['status'][],
  to: MentorshipRow['status'],
  action: string,
  reason: string | null = null,
): void {
  if (!allowedFrom.includes(m.status)) {
    conflict('INVALID_TRANSITION', `This mentorship is ${m.status.toLowerCase()}, so it can't be ${to.toLowerCase()}.`);
  }
  const from = m.status;
  m.status = to;
  if (to === 'COMPLETED' || to === 'ENDED') {
    m.ended_at = clock.nowIso();
    m.end_reason = reason;
  }
  audit(d, actor, 'MENTORSHIP', m.id, action, from, to, reason);
}

function notifyMentorshipChange(d: Db, m: MentorshipRow, actorId: number | null, text: string): void {
  for (const uid of [m.student_id, m.mentor_id]) {
    if (uid === actorId) continue;
    notify(d, uid, 'MENTORSHIP_CHANGED', text, '', `/mentorships/${m.id}`);
  }
}

// ---- R10: knock-on effects of suspending or deactivating a user ------------------

function cancelPendingRequestsOf(d: Db, userId: number): void {
  for (const r of d.requests) {
    if (r.status === 'PENDING' && (r.student_id === userId || r.mentor_id === userId)) {
      r.status = 'CANCELLED';
      r.decided_at = clock.nowIso();
      audit(d, null, 'MENTORING_REQUEST', r.id, 'CANCEL', 'PENDING', 'CANCELLED', 'A participant is no longer active');
      const other = r.student_id === userId ? r.mentor_id : r.student_id;
      if (r.student_id === other) {
        notify(d, other, 'REQUEST_DECLINED', 'A request was cancelled', "The mentor's account is no longer active.", '/student/requests');
      }
    }
  }
}

function adminMentorshipView(d: Db, m: MentorshipRow): AdminMentorshipView {
  return {
    mentorship_status: m.status,
    agreed_session_count: d.sessions.filter((s) => s.mentorship_id === m.id && s.confirmed_at !== null).length,
  };
}

function reportView(d: Db, r: Db['reports'][number]): Report {
  const reported = userById(d, r.reported_user_id);
  return {
    id: r.id,
    reporter: person(d, r.reporter_id),
    reported: { id: reported.id, name: reported.name, role: reported.role, account_status: reported.account_status },
    mentorship_id: r.mentorship_id,
    reason: r.reason,
    status: r.status,
    admin_action: r.admin_action,
    created_at: r.created_at,
    resolved_at: r.resolved_at,
    resolved_by: r.resolved_by ? person(d, r.resolved_by) : null,
  };
}

/** A switch is a boolean in the defaults (D-17); every other setting is a number. */
function isSwitch(key: keyof Settings): boolean {
  return typeof DEFAULT_SETTINGS[key] === 'boolean';
}

function shownSetting(value: Settings[keyof Settings]): string {
  return typeof value === 'boolean' ? (value ? 'on' : 'off') : String(value);
}

function validateSettings(next: Settings): void {
  const entries = Object.entries(next) as [keyof Settings, unknown][];
  for (const [key, value] of entries) {
    if (isSwitch(key)) {
      if (typeof value !== 'boolean') invalid('A switch is either on or off.', { [key]: 'type' });
    } else if (!Number.isInteger(value) || (value as number) < 1 || (value as number) > 1000) {
      invalid('Every setting must be a whole number of at least 1.', { [key]: 'range' });
    }
  }
  if (next.question_min_chars >= next.question_max_chars) {
    invalid('The minimum question length must be below the maximum.', { question_min_chars: 'order' });
  }
  if (next.default_capacity > next.max_capacity) {
    invalid('The default capacity cannot be above the maximum.', { default_capacity: 'order' });
  }
  if (!(next.reminder_first_day < next.reminder_second_day && next.reminder_second_day < next.request_expiry_days)) {
    invalid('Reminders must fall in order, before the request expires.', { reminder_first_day: 'order' });
  }
  if (next.inactivity_nudge_days >= next.stale_flag_days) {
    invalid('The nudge must come before a mentorship is flagged as stale.', { inactivity_nudge_days: 'order' });
  }
}

function adminOnly<T>(d: Db, fn: () => T): T {
  requireRole(d, 'ADMIN');
  return fn();
}

function csvEscape(value: string | number): string {
  // People choose their own names, so text a spreadsheet would run as a formula gets a leading quote.
  const s = String(value).replace(/^[=+\-@\t\r]/, "'$&");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// ---- Insight builders (shared by the endpoints and the CSV export) --------------

function funnel(d: Db, period?: InsightsPeriod) {
  const start = periodStart(period);
  const reqs = d.requests.filter((r) => r.created_at >= start);
  const outcomes = Object.fromEntries(REQUEST_STATUSES.map((s) => [s, 0])) as Record<RequestStatus, number>;
  for (const r of reqs) outcomes[r.status] += 1;
  const ms = d.mentorships.filter((m) => reqs.some((r) => r.id === m.request_id));
  const agreed = (m: MentorshipRow) => d.sessions.filter((s) => s.mentorship_id === m.id && s.confirmed_at).length;
  return {
    requests: reqs.length,
    accepted: outcomes.ACCEPTED,
    first_session: ms.filter((m) => agreed(m) >= 1).length,
    continued: ms.filter((m) => agreed(m) >= 2).length,
    outcomes,
  };
}

// Activity over time (D-16): days and weeks start at midnight India time, which has no daylight saving.
const SIGN_IN_DAYS = 30;
const ACTIVITY_WEEKS = 12;
const RECENT_DAYS = 30;
const INDIA_OFFSET_MS = 5.5 * 3_600_000;

/** The date in India at `iso`, as YYYY-MM-DD. */
const indiaDay = (iso: string) => new Date(new Date(iso).getTime() + INDIA_OFFSET_MS).toISOString().slice(0, 10);
const shiftDay = (day: string, days: number) => addDays(`${day}T00:00:00.000Z`, days).slice(0, 10);
/** The Monday that starts the week `day` is in. */
const mondayOf = (day: string) => shiftDay(day, -((new Date(`${day}T00:00:00.000Z`).getUTCDay() + 6) % 7));

function activity(d: Db): ActivityInsight {
  const today = indiaDay(clock.nowIso());
  const days = Array.from({ length: SIGN_IN_DAYS }, (_, i) => shiftDay(today, i - SIGN_IN_DAYS + 1));
  const students = new Set(d.users.filter((u) => u.role === 'STUDENT').map((u) => u.id));
  const byDay = new Map<string, Set<number>>();
  for (const s of d.sign_ins) {
    const day = indiaDay(s.signed_in_at);
    if (!students.has(s.user_id) || day < days[0]!) continue;
    byDay.set(day, (byDay.get(day) ?? new Set()).add(s.user_id));
  }
  const weeks = Array.from({ length: ACTIVITY_WEEKS }, (_, i) => shiftDay(mondayOf(today), 7 * (i - ACTIVITY_WEEKS + 1)));
  const perWeek = (moments: (string | null)[]) => {
    const counts = new Map<string, number>();
    for (const iso of moments) {
      if (!iso) continue;
      const week = mondayOf(indiaDay(iso));
      counts.set(week, (counts.get(week) ?? 0) + 1);
    }
    return (week: string) => counts.get(week) ?? 0;
  };
  const people = d.users.filter((u) => u.role !== 'ADMIN');
  const signUps = perWeek(people.map((u) => u.created_at));
  const verified = perWeek(people.map((u) => u.verified_at));
  const requests = perWeek(d.requests.map((r) => r.created_at));
  const sessions = perWeek(d.sessions.map((s) => s.confirmed_at));
  return {
    student_sign_ins: days.map((day) => ({ date: day, count: byDay.get(day)?.size ?? 0 })),
    students_signed_in: new Set([...byDay.values()].flatMap((ids) => [...ids])).size,
    students_total: d.users.filter((u) => u.role === 'STUDENT' && u.account_status === 'ACTIVE').length,
    weeks: weeks.map((week) => ({
      week_start: week,
      sign_ups: signUps(week),
      verified: verified(week),
      requests: requests(week),
      sessions: sessions(week),
    })),
  };
}

function mentorLoad(d: Db) {
  const rows = d.users
    .filter(isDiscoverableMentor)
    .map((u) => {
      const p = mentorProfileRow(d, u.id);
      return { mentor: person(d, u.id), places_used: placesUsed(d, u.id), capacity: p.capacity, availability: availability(d, p) };
    })
    .sort((a, b) => b.places_used / b.capacity - a.places_used / a.capacity || a.mentor.name.localeCompare(b.mentor.name));
  return { rows, stale_mentorships: d.mentorships.filter((m) => isStale(d, m)).length };
}

function responseTimes(d: Db, period?: InsightsPeriod) {
  const start = periodStart(period);
  const reqs = d.requests.filter((r) => r.created_at >= start);
  const decided = reqs
    .filter((r) => (r.status === 'ACCEPTED' || r.status === 'DECLINED') && r.decided_at)
    .map((r) => daysBetween(r.created_at, r.decided_at as string))
    .sort((a, b) => a - b);
  const mid = Math.floor(decided.length / 2);
  const median = decided.length
    ? decided.length % 2
      ? (decided[mid] as number)
      : ((decided[mid - 1] as number) + (decided[mid] as number)) / 2
    : null;
  return {
    median_days: median === null ? null : Math.round(median * 10) / 10,
    buckets: [
      { label: 'Under 1 day', count: decided.filter((x) => x < 1).length },
      { label: '1 to 3 days', count: decided.filter((x) => x >= 1 && x < 3).length },
      { label: '3 to 7 days', count: decided.filter((x) => x >= 3).length },
      { label: 'No reply, expired', count: reqs.filter((r) => r.status === 'EXPIRED').length },
    ],
  };
}

function unmetDemand(d: Db) {
  const students = d.users.filter((u) => u.role === 'STUDENT' && u.verification_status === 'VERIFIED' && u.account_status === 'ACTIVE');
  const mentors = d.users.filter(isDiscoverableMentor);
  return d.tags
    .filter((t) => t.active && (t.type === 'PATHWAY' || t.type === 'DOMAIN'))
    .map((tag) => {
      const withTag = mentors.filter((m) => mentorProfileRow(d, m.id).tag_ids.includes(tag.id));
      return {
        tag,
        students: students.filter((s) => d.student_profiles.find((p) => p.user_id === s.id)?.tag_ids.includes(tag.id)).length,
        mentors_total: withTag.length,
        mentors_with_room: withTag.filter((m) => availability(d, mentorProfileRow(d, m.id)) === 'OPEN').length,
      };
    })
    .filter((row) => row.students > 0 && row.mentors_with_room === 0)
    .sort((a, b) => b.students - a.students);
}

function feedbackInsight(d: Db, period?: InsightsPeriod) {
  const start = periodStart(period);
  const rows = d.feedback.filter((f) => f.created_at >= start);
  const count = rows.length;
  return {
    count,
    average: count ? Math.round((rows.reduce((a, f) => a + f.rating, 0) / count) * 10) / 10 : null,
    distribution: [5, 4, 3, 2, 1].map((rating) => ({ rating, count: rows.filter((f) => f.rating === rating).length })),
  };
}

// ---- Performance bands (admin insights) ------------------------------------------
// Thresholds come from src/utils/health.ts, which the insights page also uses for its
// colours and legend. Only counts and ratings are read, never message or note content (D-12).

const round1 = (n: number) => Math.round(n * 10) / 10;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function ratingOf(ratings: number[], min: number): RatingSummary {
  const average = ratings.length >= min ? round1(ratings.reduce((a, b) => a + b, 0) / ratings.length) : null;
  return { count: ratings.length, average, min_count: min };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return round1(sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2);
}

function ratingFact(rating: RatingSummary): string {
  if (rating.average !== null) return `Average rating ${rating.average.toFixed(1)} from ${count(rating.count, 'rating')}`;
  if (rating.count) return `${count(rating.count, 'rating')} so far, too few for an average`;
  return 'No ratings yet';
}

function mentorBand(rating: RatingSummary, answered: number, resolved: number): { band: PerformanceBand; reasons: string[] } {
  const hasRating = rating.average !== null;
  const hasReplies = resolved >= HEALTH.minEvidence;
  const lowRating = hasRating && (rating.average as number) < HEALTH.rating.low;
  const lowReplies = hasReplies && answered / resolved < HEALTH.replyRate.low;
  const rated = ratingFact(rating);
  const replied = resolved ? `Answered ${answered} of ${count(resolved, 'request')} before expiry` : 'No requests answered or expired yet';
  // The fact that decided the band comes first.
  const reasons = lowReplies && !lowRating ? [replied, rated] : [rated, replied];
  if (!hasRating && !hasReplies) return { band: 'NEW', reasons };
  if (lowRating || lowReplies) return { band: 'LOW', reasons };
  const high =
    hasRating && (rating.average as number) >= HEALTH.rating.good && (!hasReplies || answered / resolved >= HEALTH.replyRate.good);
  return { band: high ? 'HIGH' : 'STEADY', reasons };
}

const BAND_ORDER: Record<PerformanceBand, number> = { HIGH: 0, LOW: 1, STEADY: 2, NEW: 3 };

const threePlaces = (part: number | null) => (part === null ? null : Math.round(part * 1000) / 1000);

/** Each student's Progress Index from all their history up to now, and what they did on each recent day (backend insights/service.py `_progress`). */
function studentProgress(d: Db, studentIds: number[]): Map<number, Progress & { recent: DayCount[] }> {
  const now = clock.nowIso();
  const thisWeek = mondayOf(indiaDay(now));
  const weekOf = (iso: string) => mondayOf(indiaDay(iso));
  const mentorshipById = new Map(d.mentorships.map((m) => [m.id, m]));
  const sessionById = new Map(d.sessions.map((s) => [s.id, s]));
  const mentorRatings = d.feedback.filter((f) => {
    const session = sessionById.get(f.session_id);
    return session !== undefined && mentorshipById.get(session.mentorship_id)?.mentor_id === f.given_by;
  });

  const recentDays = Array.from({ length: RECENT_DAYS }, (_, i) => shiftDay(indiaDay(now), i - RECENT_DAYS + 1));
  const recent = new Map<number, DayCount[]>();
  const evidence = new Map<number, Evidence>();
  for (const studentId of studentIds) {
    const mentorships = d.mentorships.filter((m) => m.student_id === studentId);
    const ids = new Set(mentorships.map((m) => m.id));
    const sessions = d.sessions.filter((s) => ids.has(s.mentorship_id));
    const sessionIds = new Set(sessions.map((s) => s.id));
    const completed = sessions.filter((s) => s.status === 'COMPLETED');
    const agreed = sessions.filter((s) => s.confirmed_at !== null);
    const feedbackGiven = d.feedback.filter((f) => sessionIds.has(f.session_id) && f.given_by === studentId);
    const messageTimes = d.messages.filter((m) => m.sender_id === studentId).map((m) => m.created_at);

    const perDay = new Map<string, number>();
    for (const iso of [...completed.map((s) => s.scheduled_at), ...messageTimes, ...feedbackGiven.map((f) => f.created_at)]) {
      perDay.set(indiaDay(iso), (perDay.get(indiaDay(iso)) ?? 0) + 1);
    }
    recent.set(studentId, recentDays.map((date) => ({ date, count: perDay.get(date) ?? 0 })));

    // Complete India-time weeks from the one their first mentorship began in. With no open mentorship left, they
    // stop at the week the last ended in.
    const weeks: number[] = [];
    if (mentorships.length) {
      const open = mentorships.some((m) => m.status === 'ACTIVE' || m.status === 'PAUSED');
      const lastEnd = mentorships.map((m) => m.ended_at ?? now).sort().at(-1)!;
      const end = open ? thisWeek : [thisWeek, shiftDay(weekOf(lastEnd), 7)].sort()[0]!;
      const tally = (moments: string[]) => {
        const counts = new Map<string, number>();
        for (const iso of moments) counts.set(weekOf(iso), (counts.get(weekOf(iso)) ?? 0) + 1);
        return (week: string) => counts.get(week) ?? 0;
      };
      const held = tally(completed.map((s) => s.scheduled_at));
      const sent = tally(messageTimes);
      const rated = tally(feedbackGiven.map((f) => f.created_at));
      for (let week = weekOf(mentorships.map((m) => m.started_at).sort()[0]!); week < end; week = shiftDay(week, 7)) {
        weeks.push(weeklyActivity(held(week), sent(week), rated(week)));
      }
    }

    // The overdue-session flag looks at ACTIVE mentorships only, and not when a session in one is booked.
    const active = mentorships.filter((m) => m.status === 'ACTIVE');
    const activeIds = new Set(active.map((m) => m.id));
    const theirs = sessions.filter((s) => activeIds.has(s.mentorship_id));
    let overdue: Evidence['overdue'] = null;
    if (active.length && !theirs.some((s) => s.status === 'SCHEDULED' && s.scheduled_at > now)) {
      const start = active.map((m) => m.started_at).sort()[0]!;
      const heldAt = theirs.filter((s) => s.status === 'COMPLETED').map((s) => s.scheduled_at);
      overdue = {
        sessions: heldAt.length,
        active_days: daysBetween(start, now),
        days_since: daysBetween(heldAt.length ? heldAt.sort().at(-1)! : start, now),
      };
    }

    evidence.set(studentId, {
      completed: completed.length,
      missed: sessions.filter((s) => s.status === 'MISSED' && s.missed_by !== 'MENTOR').length,
      ratings: d.feedback.filter((f) => sessionIds.has(f.session_id) && f.given_by !== studentId).map((f) => f.rating),
      weeks,
      active: active.length > 0,
      overdue,
      agreed: agreed.length,
      proposed: agreed.filter((s) => s.proposed_by === studentId).length,
    });
  }

  const baselines = [...evidence.values()]
    .filter((found) => found.weeks.length >= ENGAGEMENT_MIN_WEEKS)
    .map((found) => baseline(found.weeks).mean)
    .sort((a, b) => a - b);
  const middle = Math.floor(baselines.length / 2);
  const platform: Platform = {
    rating_mean: mentorRatings.length ? mentorRatings.reduce((sum, f) => sum + f.rating, 0) / mentorRatings.length : RATING_PRIOR_FALLBACK,
    activity_median: !baselines.length
      ? 0
      : baselines.length % 2
        ? baselines[middle]!
        : (baselines[middle - 1]! + baselines[middle]!) / 2,
    rating_min_count: d.settings.rating_min_count,
  };
  return new Map([...evidence].map(([studentId, found]) => [studentId, { ...assess(found, platform), recent: recent.get(studentId)! }]));
}

function performance(d: Db, period?: InsightsPeriod): PerformanceInsight {
  const start = periodStart(period);
  const min = d.settings.rating_min_count;
  const mentorshipById = new Map(d.mentorships.map((m) => [m.id, m]));
  const sessionById = new Map(d.sessions.map((s) => [s.id, s]));
  // Agreed sessions that were due in the period and either happened or were missed.
  const due = d.sessions.filter((s) => s.scheduled_at >= start && (s.status === 'COMPLETED' || s.status === 'MISSED'));
  const feedback = d.feedback.filter((f) => f.created_at >= start);
  const counted = (u: UserRow) => u.verification_status === 'VERIFIED' && u.account_status !== 'DEACTIVATED';

  const sessionsOf = (userId: number, side: 'mentor_id' | 'student_id') =>
    due.filter((s) => mentorshipById.get(s.mentorship_id)?.[side] === userId);
  /** Ratings the other participant gave on this user's sessions. */
  const ratingsOf = (userId: number, side: 'mentor_id' | 'student_id') =>
    feedback
      .filter((f) => {
        const session = sessionById.get(f.session_id);
        return f.given_by !== userId && session !== undefined && mentorshipById.get(session.mentorship_id)?.[side] === userId;
      })
      .map((f) => f.rating);

  const mentors = d.users
    .filter((u) => u.role === 'MENTOR' && counted(u))
    .map((u): MentorPerformanceRow => {
      const received = d.requests.filter((r) => r.mentor_id === u.id && r.created_at >= start);
      const answered = received.filter((r) => (r.status === 'ACCEPTED' || r.status === 'DECLINED') && r.decided_at);
      const expired = received.filter((r) => r.status === 'EXPIRED').length;
      const resolved = answered.length + expired;
      const sessions = sessionsOf(u.id, 'mentor_id');
      const rating = ratingOf(ratingsOf(u.id, 'mentor_id'), min);
      return {
        mentor: person(d, u.id),
        ...mentorBand(rating, answered.length, resolved),
        rating,
        requests_received: received.length,
        requests_answered: answered.length,
        requests_expired: expired,
        reply_rate: resolved ? answered.length / resolved : null,
        median_reply_days: median(answered.map((r) => daysBetween(r.created_at, r.decided_at as string))),
        sessions_completed: sessions.filter((s) => s.status === 'COMPLETED').length,
        sessions_missed: sessions.filter((s) => s.status === 'MISSED').length,
      };
    })
    .sort(
      (a, b) =>
        BAND_ORDER[a.band] - BAND_ORDER[b.band] ||
        (b.rating.average ?? 0) - (a.rating.average ?? 0) ||
        (b.reply_rate ?? 0) - (a.reply_rate ?? 0) ||
        a.mentor.name.localeCompare(b.mentor.name),
    );

  const verifiedStudents = d.users.filter((u) => u.role === 'STUDENT' && counted(u));
  const withMentorship = verifiedStudents.filter((u) => d.mentorships.some((m) => m.student_id === u.id));
  const assessed = studentProgress(d, withMentorship.map((u) => u.id));
  const students = withMentorship
    .map((u): StudentPerformanceRow => {
      // A session only the mentor missed isn't the student's.
      const sessions = sessionsOf(u.id, 'student_id').filter((s) => !(s.status === 'MISSED' && s.missed_by === 'MENTOR'));
      const completed = sessions.filter((s) => s.status === 'COMPLETED');
      const missed = sessions.length - completed.length;
      const found = assessed.get(u.id)!;
      return {
        student: person(d, u.id),
        band: found.band,
        reasons: found.reasons,
        progress: {
          index: found.index,
          trend: found.trend,
          flags: found.flags,
          attendance: threePlaces(found.attendance),
          rating: threePlaces(found.rating),
          engagement: threePlaces(found.engagement),
          initiative: threePlaces(found.initiative),
        },
        sessions_completed: completed.length,
        sessions_missed: missed,
        attendance: sessions.length ? completed.length / sessions.length : null,
        rating: ratingOf(ratingsOf(u.id, 'student_id'), min),
        feedback_given: completed.filter((s) => d.feedback.some((f) => f.session_id === s.id && f.given_by === u.id)).length,
        recent_activity: found.recent,
      };
    })
    .sort(
      (a, b) =>
        BAND_ORDER[a.band] - BAND_ORDER[b.band] ||
        (b.progress.index ?? -1) - (a.progress.index ?? -1) ||
        a.student.name.localeCompare(b.student.name),
    );

  return { mentors, students, students_without_mentorship: verifiedStudents.length - withMentorship.length };
}

// ---- The mock API -----------------------------------------------------------------


// The most possible duplicate tags the admin list shows (backend DUPLICATES_LIMIT).
const DUPLICATES_LIMIT = 50;

/** Two tags of one type, or 400 for one tag twice or different types, and 404 for a missing one. */
function twoTags(d: Db, firstId: number, secondId: number, field: string): [Tag, Tag] {
  if (firstId === secondId) invalid('Choose two different tags.', { [field]: 'invalid' });
  const first = d.tags.find((t) => t.id === firstId);
  const second = d.tags.find((t) => t.id === secondId);
  if (!first || !second) notFound('That tag');
  if (first.type !== second.type) invalid('Tags must be in the same list.', { [field]: 'invalid' });
  return [first, second];
}

export const mockApi: Api = {
  // Accounts and roles ----------------------------------------------------------
  signInWithGoogle: (input) =>
    handle((d): GoogleSignInResult => {
      const identity =
        readMockGoogleCredential(input.credential) ?? fail(401, 'GOOGLE_AUTH_FAILED', 'Google sign-in failed. Please try again.');
      const role = roleForGoogleAccount(identity.email, identity.hosted_domain);
      const user = d.users.find((u) => u.google_sub === identity.sub);
      if (!user) {
        if (d.users.some((u) => u.email.toLowerCase() === identity.email)) {
          conflict('EMAIL_TAKEN', 'This email is linked to a different Google account. Ask an admin for help.');
        }
        // The seed always creates the mock's allowlisted admin, so only students and mentors sign up.
        if (role === 'ADMIN') notAllowed('This admin account is not set up.');
        return {
          status: 'SIGNUP_REQUIRED',
          signup_token: makeMockSignupToken(identity, role),
          role,
          email: identity.email,
          name: identity.name,
          avatar_url: identity.picture,
        };
      }
      if (user.role !== role) notAllowed(`This account can no longer sign in as a ${user.role.toLowerCase()}.`);
      requireActiveAccount(user);
      user.avatar_url = identity.picture; // Refreshed on every sign-in, as the backend does.
      noteSignIn(d, user.id);
      d.current_user_id = user.id;
      return { status: 'LOGGED_IN', user: meView(d, user) };
    }),

  register: (input) =>
    handle((d) => {
      const claims = signupClaims(input.google_signup_token, 'STUDENT');
      const name = input.name === undefined ? claims.name : requireText(input.name, 'name', 'Name', 2, 80);
      if (!STUDENT_LEVELS.includes(input.level)) invalid('Choose your level.', { level: 'required' });
      const graduation = requireText(input.expected_graduation, 'expected_graduation', 'Expected graduation', 4, 7);
      const user = newUser(d, claims, name);
      d.student_profiles.push({ user_id: user.id, level: input.level, expected_graduation: graduation, summary: '', career: [], linkedin_url: null, github_url: null, cv_url: null, tag_ids: [] });
      return meView(d, user);
    }),

  applyAsMentor: (input) =>
    handle((d) => {
      const claims = signupClaims(input.google_signup_token, 'MENTOR');
      const name = input.name === undefined ? claims.name : requireText(input.name, 'name', 'Name', 2, 80);
      if (!input.confirms_graduate) invalid('Only IITM BS graduates can mentor (D-10).', { confirms_graduate: 'required' });
      const year = requireInt(input.graduation_year, 'graduation_year', 'Graduation year', 2021, clock.now().getFullYear());
      const role = requireText(input.current_role, 'current_role', 'Current role', 2, 80);
      const org = requireText(input.organisation, 'organisation', 'Organisation', 2, 80);
      const experience = requireText(input.experience, 'experience', 'Experience', 20, 1000);
      if (!MODES_OFFERED.includes(input.modes_offered)) invalid('Choose what you can offer.', { modes_offered: 'required' });
      const user = newUser(d, claims, name);
      d.mentor_profiles.push({
        user_id: user.id,
        graduation_year: year,
        current_role: role,
        organisation: org,
        experience,
        career: startingCareer(role, org, year),
        modes_offered: input.modes_offered,
        capacity: d.settings.default_capacity,
        accepting_requests: true,
        linkedin_url: null, github_url: null, cv_url: null, 
        tag_ids: [],
      });
      return meView(d, user);
    }),

  logout: () =>
    handle((d) => {
      d.current_user_id = null;
    }),

  getMe: () => handle((d) => meView(d, currentUser(d))),

  updateMe: (input) =>
    handle((d) => {
      const user = currentUser(d);
      if (input.name !== undefined) {
        user.name = requireText(input.name, 'name', 'Name', 2, 80);
        markProfileEdited(user);
      }
      return meView(d, user);
    }),

  deactivateMe: () =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      if (user.account_status !== 'ACTIVE') conflict('INVALID_TRANSITION', 'Only an active account can be deactivated.');
      user.account_status = 'DEACTIVATED';
      audit(d, user.id, 'USER', user.id, 'DEACTIVATE', 'ACTIVE', 'DEACTIVATED');
      cancelPendingRequestsOf(d, user.id);
      for (const m of d.mentorships) {
        if ((m.student_id === user.id || m.mentor_id === user.id) && (m.status === 'ACTIVE' || m.status === 'PAUSED')) {
          transitionMentorship(d, m, null, ['ACTIVE', 'PAUSED'], 'ENDED', 'END', 'A participant deactivated their account');
          notifyMentorshipChange(d, m, user.id, 'A mentorship ended because the other participant left');
        }
      }
      d.current_user_id = null;
    }),

  resubmitVerification: () =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      if (user.verification_status !== 'REJECTED') {
        conflict('INVALID_TRANSITION', 'Only a rejected account can be resubmitted for verification.');
      }
      if (!(user.profile_edited_at && user.rejected_at && user.profile_edited_at > user.rejected_at)) {
        conflict('NO_EDIT_SINCE_REJECTION', 'Edit and save your profile to fix the reason given, then resubmit.');
      }
      user.verification_status = 'PENDING';
      user.rejection_reason = null;
      user.submitted_at = clock.nowIso();
      user.resubmitted = true;
      audit(d, user.id, 'USER', user.id, 'RESUBMIT', 'REJECTED', 'PENDING');
      return meView(d, user);
    }),

  getVerificationQueue: (params) =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      return d.users
        .filter((u) => u.verification_status === 'PENDING' && u.role !== 'ADMIN' && (!params?.role || u.role === params.role))
        // A new account waits outside the queue until its profile has a pathway and a domain.
        .filter((u) => profileComplete(d, u))
        .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
        .map((u): VerificationQueueItem => {
          let details: string[];
          if (u.role === 'STUDENT') {
            const p = d.student_profiles.find((x) => x.user_id === u.id);
            details = p ? [LEVEL_LABEL[p.level], `Graduating ${p.expected_graduation}`] : [];
          } else {
            const p = mentorProfileRow(d, u.id);
            details = [`Says: BS graduate ${p.graduation_year}`, `${p.current_role}, ${p.organisation}`, `Offers ${MODE_LABEL[p.modes_offered]}`];
          }
          return {
            user: person(d, u.id),
            submitted_at: u.submitted_at,
            resubmitted: u.resubmitted,
            details,
            iitm_email: isIitmDomain(u.email.split('@')[1]),
          };
        });
    }),

  verifyUser: (userId) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const user = userById(d, userId);
      if (user.verification_status !== 'PENDING') conflict('INVALID_TRANSITION', `${user.name} is not waiting for verification.`);
      markVerified(d, user, admin.id);
    }),

  rejectUser: (userId, reason) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const text = requireText(reason, 'reason', 'A reason', 5, 300);
      const user = userById(d, userId);
      if (user.verification_status !== 'PENDING') conflict('INVALID_TRANSITION', `${user.name} is not waiting for verification.`);
      user.verification_status = 'REJECTED';
      user.rejection_reason = text;
      user.rejected_at = clock.nowIso();
      audit(d, admin.id, 'USER', user.id, 'REJECT', 'PENDING', 'REJECTED', text);
      notify(d, user.id, 'ACCOUNT_REJECTED', "Your account wasn't verified", `Reason: ${text}. Edit your profile and resubmit.`, '/pending');
    }),

  // Profiles -------------------------------------------------------------------------
  getStudentProfile: () => handle((d) => studentProfileView(d, requireRole(d, 'STUDENT').id)),

  updateStudentProfile: (input) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT');
      const p = d.student_profiles.find((x) => x.user_id === user.id) ?? notFound('Your profile');
      const wasFilledIn = profileComplete(d, user);
      if (!STUDENT_LEVELS.includes(input.level)) invalid('Choose your level.', { level: 'required' });
      p.level = input.level;
      p.expected_graduation = requireText(input.expected_graduation, 'expected_graduation', 'Expected graduation', 4, 7);
      p.summary = typeof input.summary === 'string' ? input.summary.trim().slice(0, 600) : '';
      if (input.career !== undefined) p.career = validateCareer(input.career);
      saveLinks(p, input as unknown as Record<string, unknown>);
      p.tag_ids = validateTagIds(d, input.tag_ids);
      markProfileEdited(user);
      if (!wasFilledIn && profileComplete(d, user)) verifyNewStudent(d, user);
      return studentProfileView(d, user.id);
    }),

  getMentorProfile: () => handle((d) => mentorProfileView(d, requireRole(d, 'MENTOR').id)),

  updateMentorProfile: (input) =>
    handle((d) => {
      const user = requireRole(d, 'MENTOR');
      const p = mentorProfileRow(d, user.id);
      p.graduation_year = requireInt(input.graduation_year, 'graduation_year', 'Graduation year', 2021, clock.now().getFullYear());
      p.current_role = requireText(input.current_role, 'current_role', 'Current role', 2, 80);
      p.organisation = requireText(input.organisation, 'organisation', 'Organisation', 2, 80);
      p.experience = requireText(input.experience, 'experience', 'Experience', 20, 1000);
      if (input.career !== undefined) p.career = validateCareer(input.career);
      saveLinks(p, input as unknown as Record<string, unknown>);
      if (!MODES_OFFERED.includes(input.modes_offered)) invalid('Choose what you can offer.', { modes_offered: 'required' });
      p.modes_offered = input.modes_offered;
      p.tag_ids = validateTagIds(d, input.tag_ids);
      markProfileEdited(user);
      return mentorProfileView(d, user.id);
    }),

  updateAvailability: (input) =>
    handle((d) => {
      const user = requireRole(d, 'MENTOR');
      const p = mentorProfileRow(d, user.id);
      if (input.capacity !== undefined) {
        p.capacity = requireInt(input.capacity, 'capacity', 'Capacity', 1, d.settings.max_capacity);
      }
      if (input.accepting_requests !== undefined) p.accepting_requests = Boolean(input.accepting_requests);
      return mentorProfileView(d, user.id);
    }),

  getStudent: (studentId) =>
    handle((d) => {
      const viewer = requireRole(d, 'MENTOR', 'ADMIN');
      const student = userById(d, studentId);
      if (student.role !== 'STUDENT') notFound('That student');
      if (viewer.role === 'MENTOR') {
        const linked =
          d.requests.some((r) => r.student_id === studentId && r.mentor_id === viewer.id) ||
          d.mentorships.some((m) => m.student_id === studentId && m.mentor_id === viewer.id);
        if (!linked) forbidden('You can only see students who requested you.');
      }
      const p = studentProfileView(d, studentId);
      return {
        id: student.id,
        name: student.name,
        level: p.level,
        expected_graduation: p.expected_graduation,
        summary: p.summary,
        career: p.career,
        linkedin_url: p.linkedin_url,
        github_url: p.github_url,
        cv_url: p.cv_url,
        pathways: p.pathways,
        domains: p.domains,
        skills: p.skills,
      };
    }),

  addStudentTerm: (input) =>
    handle((d) => {
      const student = requireRole(d, 'STUDENT');
      if (!['DOMAIN', 'SKILL'].includes(input.type)) invalid('Choose an interest or skill.', { type: 'invalid' });
      const raw = requireText(input.name, 'name', 'Term', 1, 160);
      const name = termName(raw);
      if (!validTerm(name)) {
        invalid('Enter a term with a letter or number and 2 to 40 characters after normalization.', { name: 'invalid' });
      }
      const { tag: known, retired } = knownTerm(d, input.type, name);
      if (known) return known;
      if (retired) conflict('TAG_INACTIVE', 'This term has been retired.');
      const tag = { id: nextId(d, 'tags'), type: input.type, name, active: true };
      d.tags.push(tag);
      audit(d, student.id, 'TAG', tag.id, 'CREATE', null, 'ACTIVE');
      return tag;
    }),

  matchStudentTerm: (params) =>
    handle((d) => {
      requireRole(d, 'STUDENT');
      if (!['DOMAIN', 'SKILL'].includes(params.type)) invalid('Choose an interest or skill.', { type: 'invalid' });
      if (params.q.length > 160) invalid('Type at most 160 characters.', { q: 'invalid' });
      return termMatches(d, params.type, params.q);
    }),

  listTags: (params) =>
    handle((d) => {
      currentUser(d);
      return d.tags
        .filter((t) => t.active && (!params?.type || t.type === params.type))
        .sort((a, b) => a.name.localeCompare(b.name));
    }),

  // Discovery and matching ---------------------------------------------------------
  listMentors: (params = {}) =>
    handle((d) => {
      // Verified mentors may list too, to pick someone to refer a student to (US-05, D-15).
      const viewer = requireRole(d, 'STUDENT', 'ADMIN', 'MENTOR');
      if (viewer.role === 'MENTOR' && viewer.verification_status !== 'VERIFIED')
        fail(403, 'NOT_VERIFIED', 'Only verified mentors can look up other mentors.');
      const words = (params.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
      let mentors = d.users.filter(isDiscoverableMentor).filter((u) => {
        if (u.id === viewer.id) return false;
        const p = mentorProfileRow(d, u.id);
        if (params.pathway && !p.tag_ids.includes(params.pathway)) return false;
        if (params.domain && !p.tag_ids.includes(params.domain)) return false;
        if (params.skill && !p.tag_ids.includes(params.skill)) return false;
        if (params.mode && p.modes_offered !== 'BOTH' && p.modes_offered !== params.mode) return false;
        if (words.length) {
          const tagNames = p.tag_ids.map((id) => d.tags.find((t) => t.id === id)?.name ?? '');
          const career = p.career.flatMap((c) => [c.title, c.organisation]);
          const haystack = [u.name, p.current_role, p.organisation, p.experience, ...career, ...tagNames].join(' ').toLowerCase();
          if (!words.every((w) => haystack.includes(w))) return false;
        }
        return true;
      });
      const rank = { OPEN: 0, FULL: 1, NOT_ACCEPTING: 2 } as const;
      const free = (u: UserRow) => {
        const p = mentorProfileRow(d, u.id);
        return p.accepting_requests ? p.capacity - placesUsed(d, u.id) : -1;
      };
      if (params.sort === 'free') {
        mentors = mentors.sort((a, b) => free(b) - free(a) || a.name.localeCompare(b.name));
      } else if (params.sort === 'recent') {
        mentors = mentors.sort((a, b) => mentorProfileRow(d, b.id).graduation_year - mentorProfileRow(d, a.id).graduation_year || a.name.localeCompare(b.name));
      } else {
        const score = (u: UserRow) => (viewer.role === 'STUDENT' ? matchScore(d, viewer.id, u.id).score : 0);
        mentors = mentors.sort(
          (a, b) =>
            rank[availability(d, mentorProfileRow(d, a.id))] - rank[availability(d, mentorProfileRow(d, b.id))] ||
            score(b) - score(a) ||
            a.name.localeCompare(b.name),
        );
      }
      return paginate(
        mentors.map((u) => mentorCard(d, u.id, viewer)),
        params.page,
        params.page_size ?? 9,
      );
    }),

  getMentor: (mentorId) =>
    handle((d): MentorDetail => {
      const viewer = requireRole(d, 'STUDENT', 'ADMIN');
      const mentor = d.users.find((u) => u.id === mentorId);
      if (!isDiscoverableMentor(mentor) && viewer.role !== 'ADMIN') notFound('That mentor');
      if (!mentor || mentor.role !== 'MENTOR') notFound('That mentor');
      const p = mentorProfileRow(d, mentorId);
      return {
        ...mentorCard(d, mentorId, viewer),
        experience: p.experience,
        career: sortCareer(p.career),
        linkedin_url: p.linkedin_url,
        github_url: p.github_url,
        cv_url: p.cv_url,
        rating: ratingSummary(d, mentorId),
        median_reply_days: medianReplyDays(d, mentorId),
        request_eligibility:
          viewer.role === 'STUDENT'
            ? eligibility(d, viewer, mentorId)
            : { allowed: false, code: 'FORBIDDEN', message: 'Only students send requests.' },
        ongoing_limit_reached: viewer.role === 'STUDENT' && ongoingCount(d, viewer.id) >= d.settings.ongoing_mentorship_limit,
      };
    }),

  getMentorSuggestions: () =>
    handle((d) => {
      const student = requireRole(d, 'STUDENT');
      const activeTags = (ids: number[] = []) => d.tags.filter((tag) => tag.active && ids.includes(tag.id));
      const mine = activeTags(d.student_profiles.find((profile) => profile.user_id === student.id)?.tag_ids);
      const myGroups = groupTags(d, mine.map((tag) => tag.id));

      const found = d.users
        .filter(isDiscoverableMentor)
        .flatMap((user) => {
          const profile = mentorProfileRow(d, user.id);
          if (availability(d, profile) !== 'OPEN' || relationship(d, student.id, user.id) || isBlockedPair(d, student.id, user.id)) return [];

          const { rank, related } = similarity(mine, activeTags(profile.tag_ids), profile.current_role);
          if (!rank) return [];
          const { score, reasons } = matchTags(myGroups, new Set(profile.tag_ids));
          const sharesPathway = myGroups.pathways.some((tag) => profile.tag_ids.includes(tag.id));
          const tier: SuggestionTier = sharesPathway && Math.sqrt(rank) >= STRONG_MATCH_MIN_COSINE ? 'STRONG' : 'RELATED';
          return [{ user, name: user.name.toLowerCase(), rank, score, tier, reasons: [...reasons, ...related.map(relatedReason)] }];
        })
        .sort((a, b) => {
          const byScore = b.rank - a.rank || b.score - a.score;
          if (byScore) return byScore;
          return a.name === b.name ? a.user.id - b.user.id : a.name < b.name ? -1 : 1;
        });
      // Strong matches first, then related fields, up to SUGGESTION_LIMIT. Strong matches keep at least
      // STRONG_MATCH_LIMIT places and take any that related fields can't fill.
      const allRelated = found.filter((m) => m.tier === 'RELATED');
      const strong = found.filter((m) => m.tier === 'STRONG').slice(0, Math.max(STRONG_MATCH_LIMIT, SUGGESTION_LIMIT - allRelated.length));
      const related = allRelated.slice(0, SUGGESTION_LIMIT - strong.length);
      return [...strong, ...related].map(
        ({ user, score, reasons, tier }): MentorSuggestion => ({ ...mentorCard(d, user.id, student), score, reasons: reasons.slice(0, 4), tier }),
      );
    }),

  // Mentoring requests -------------------------------------------------------------
  coachRequest: (input) =>
    handle((d) => {
      requireRole(d, 'STUDENT');
      const mentor = d.users.find((u) => u.id === input.mentor_id);
      if (!isDiscoverableMentor(mentor)) notFound('That mentor');
      return coach(d, input, mentor, d.users.filter((u) => isDiscoverableMentor(u) && u.id !== mentor.id));
    }),

  createRequest: (input) =>
    handle((d) => {
      const student = requireRole(d, 'STUDENT');
      requireActiveAccount(student);
      requireVerified(student);
      const s = d.settings;
      const decision = d.tags.find((t) => t.id === input.decision_tag_id);
      if (!decision || decision.type !== 'PATHWAY' || !decision.active) {
        invalid('Choose the decision you are facing.', { decision_tag_id: 'required' });
      }
      const alreadyTried = requireText(input.already_tried, 'already_tried', 'What you have already tried', 10, 1000);
      const question = requireText(input.question, 'question', 'Your question', s.question_min_chars, s.question_max_chars);
      if (!MODES.includes(input.mode)) invalid('Choose the kind of help.', { mode: 'required' });
      const mentor = d.users.find((u) => u.id === input.mentor_id);
      if (!isDiscoverableMentor(mentor)) notFound('That mentor');
      const p = mentorProfileRow(d, mentor.id);
      if (p.modes_offered !== 'BOTH' && p.modes_offered !== input.mode) {
        invalid(`${firstName(d, mentor.id)} only offers ${MODE_LABEL[p.modes_offered]}.`, { mode: 'not_offered' });
      }
      const check = eligibility(d, student, mentor.id);
      if (!check.allowed) conflict((check.code ?? 'INVALID_TRANSITION') as ErrorCode, check.message ?? 'You cannot send this request.');
      if (input.mode === 'ONGOING' && ongoingCount(d, student.id) >= s.ongoing_mentorship_limit) {
        conflict('ONGOING_LIMIT', `You already have ${s.ongoing_mentorship_limit} ongoing mentorships, the most allowed. Ask for a one-off call instead.`);
      }
      const now = clock.nowIso();
      const row: RequestRow = {
        id: nextId(d, 'requests'),
        student_id: student.id,
        mentor_id: mentor.id,
        decision_tag_id: input.decision_tag_id,
        already_tried: alreadyTried,
        question,
        mode: input.mode,
        status: 'PENDING',
        decline_reason: null,
        decline_note: null,
        referred_mentor_id: null,
        created_at: now,
        expires_at: addDays(now, s.request_expiry_days),
        decided_at: null,
        reminders_sent: 0,
      };
      d.requests.push(row);
      audit(d, student.id, 'MENTORING_REQUEST', row.id, 'CREATE', null, 'PENDING');
      notify(d, mentor.id, 'REQUEST_RECEIVED', `New request from ${student.name}`, `${decision.name} · ${input.mode === 'ONE_OFF' ? 'One-off call' : 'Ongoing mentorship'}`, '/mentor/requests');
      return requestView(d, row);
    }),

  listRequests: (params) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      return d.requests
        .filter((r) => (user.role === 'STUDENT' ? r.student_id === user.id : r.mentor_id === user.id))
        .filter((r) => !params?.status || r.status === params.status)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((r) => requestView(d, r));
    }),

  getRequest: (requestId) =>
    handle((d) => {
      const user = currentUser(d);
      const r = d.requests.find((x) => x.id === requestId) ?? notFound('That request');
      if (user.role !== 'ADMIN' && r.student_id !== user.id && r.mentor_id !== user.id) notFound('That request');
      return requestView(d, r);
    }),

  acceptRequest: (requestId) =>
    handle((d) => {
      const mentor = requireRole(d, 'MENTOR');
      const r = d.requests.find((x) => x.id === requestId) ?? notFound('That request');
      if (r.mentor_id !== mentor.id) forbidden('This request was sent to another mentor.');
      if (r.status !== 'PENDING') conflict('INVALID_TRANSITION', `This request is already ${r.status.toLowerCase()}.`);
      requireActiveAccount(mentor);
      requireVerified(mentor);
      const p = mentorProfileRow(d, mentor.id);
      if (placesUsed(d, mentor.id) >= p.capacity) {
        conflict('MENTOR_FULL', `You're at capacity (${p.capacity} of ${p.capacity}). Raise your capacity or finish a mentorship first.`);
      }
      if (r.mode === 'ONGOING' && ongoingCount(d, r.student_id) >= d.settings.ongoing_mentorship_limit) {
        conflict('ONGOING_LIMIT', `${firstName(d, r.student_id)} already has the most ongoing mentorships allowed.`);
      }
      const now = clock.nowIso();
      r.status = 'ACCEPTED';
      r.decided_at = now;
      audit(d, mentor.id, 'MENTORING_REQUEST', r.id, 'ACCEPT', 'PENDING', 'ACCEPTED');
      const m: MentorshipRow = {
        id: nextId(d, 'mentorships'),
        request_id: r.id,
        student_id: r.student_id,
        mentor_id: mentor.id,
        mode: r.mode,
        status: 'ACTIVE',
        started_at: now,
        ended_at: null,
        end_reason: null,
        last_activity_at: now,
        nudged_at: null,
      };
      d.mentorships.push(m);
      audit(d, mentor.id, 'MENTORSHIP', m.id, 'CREATE', null, 'ACTIVE');
      notify(d, r.student_id, 'REQUEST_ACCEPTED', `${mentor.name} accepted your request`, 'Your mentorship has started. Say hello in the thread.', `/mentorships/${m.id}`);
      return requestView(d, r);
    }),

  getReferralSuggestions: (requestId) =>
    handle((d) => {
      const mentor = requireRole(d, 'MENTOR');
      const r = d.requests.find((x) => x.id === requestId) ?? notFound('That request');
      if (r.mentor_id !== mentor.id) forbidden('This request was sent to another mentor.');
      if (r.status !== 'PENDING') conflict('INVALID_TRANSITION', `This request is already ${r.status.toLowerCase()}.`);
      return suggestReferrals(d, r);
    }),

  declineRequest: (requestId, input) =>
    handle((d) => {
      const mentor = requireRole(d, 'MENTOR');
      const r = d.requests.find((x) => x.id === requestId) ?? notFound('That request');
      if (r.mentor_id !== mentor.id) forbidden('This request was sent to another mentor.');
      if (!DECLINE_REASONS.includes(input.reason)) invalid('Choose a reason.', { reason: 'required' });
      let referred: number | null = null;
      if (input.referred_mentor_id) {
        const target = d.users.find((u) => u.id === input.referred_mentor_id);
        if (!isDiscoverableMentor(target) || target.id === mentor.id) invalid('Pick another verified mentor to suggest.', { referred_mentor_id: 'invalid' });
        referred = target.id;
      }
      if (r.status !== 'PENDING') conflict('INVALID_TRANSITION', `This request is already ${r.status.toLowerCase()}.`);
      r.status = 'DECLINED';
      r.decided_at = clock.nowIso();
      r.decline_reason = input.reason;
      r.decline_note = input.note?.trim() ? input.note.trim().slice(0, 300) : null;
      r.referred_mentor_id = referred;
      audit(d, mentor.id, 'MENTORING_REQUEST', r.id, 'DECLINE', 'PENDING', 'DECLINED', input.reason);
      const suggestion = referred ? ` ${firstName(d, mentor.id)} suggested ${userById(d, referred).name}.` : '';
      notify(d, r.student_id, 'REQUEST_DECLINED', `${mentor.name} declined your request`, `See the reason in My requests.${suggestion}`, '/student/requests');
      return requestView(d, r);
    }),

  withdrawRequest: (requestId) =>
    handle((d) => {
      const student = requireRole(d, 'STUDENT');
      const r = d.requests.find((x) => x.id === requestId) ?? notFound('That request');
      if (r.student_id !== student.id) forbidden();
      if (r.status !== 'PENDING') conflict('INVALID_TRANSITION', `This request is already ${r.status.toLowerCase()}.`);
      r.status = 'WITHDRAWN';
      r.decided_at = clock.nowIso();
      audit(d, student.id, 'MENTORING_REQUEST', r.id, 'WITHDRAW', 'PENDING', 'WITHDRAWN');
      return requestView(d, r);
    }),

  // Mentorships ----------------------------------------------------------------------
  listMentorships: (params) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const order = { ACTIVE: 0, PAUSED: 1, SUSPENDED: 2, COMPLETED: 3, ENDED: 4 } as const;
      return d.mentorships
        .filter((m) => m.student_id === user.id || m.mentor_id === user.id)
        .filter((m) => !params?.status || m.status === params.status)
        .sort((a, b) => order[a.status] - order[b.status] || b.last_activity_at.localeCompare(a.last_activity_at))
        .map((m) => mentorshipView(d, m, user.id));
    }),

  getMentorship: (mentorshipId) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      return mentorshipView(d, ownMentorship(d, user, mentorshipId), user.id);
    }),

  getMentorshipAsAdmin: (mentorshipId) =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      const m = d.mentorships.find((x) => x.id === mentorshipId) ?? notFound('That mentorship');
      return adminMentorshipView(d, m);
    }),

  pauseMentorship: (id) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      transitionMentorship(d, m, user.id, ['ACTIVE'], 'PAUSED', 'PAUSE');
      notifyMentorshipChange(d, m, user.id, `${user.name} paused your mentorship`);
      return mentorshipView(d, m, user.id);
    }),

  resumeMentorship: (id) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      transitionMentorship(d, m, user.id, ['PAUSED'], 'ACTIVE', 'RESUME');
      touch(m);
      notifyMentorshipChange(d, m, user.id, `${user.name} resumed your mentorship`);
      return mentorshipView(d, m, user.id);
    }),

  completeMentorship: (id) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      transitionMentorship(d, m, user.id, ['ACTIVE', 'PAUSED'], 'COMPLETED', 'COMPLETE');
      notifyMentorshipChange(d, m, user.id, `${user.name} marked your mentorship complete`);
      return mentorshipView(d, m, user.id);
    }),

  endMentorship: (id, reason) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      const text = requireText(reason, 'reason', 'A reason', 5, 300);
      transitionMentorship(d, m, user.id, ['ACTIVE', 'PAUSED'], 'ENDED', 'END', text);
      notifyMentorshipChange(d, m, user.id, `${user.name} ended your mentorship`);
      return mentorshipView(d, m, user.id);
    }),

  listMessages: (id) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      return d.messages
        .filter((x) => x.mentorship_id === m.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((x) => ({ id: x.id, mentorship_id: x.mentorship_id, sender: person(d, x.sender_id), body: x.body, created_at: x.created_at }));
    }),

  postMessage: (id, body) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      const text = requireText(body, 'body', 'Message', 1, 2000);
      if (m.status !== 'ACTIVE' && m.status !== 'PAUSED') {
        conflict('THREAD_CLOSED', m.status === 'SUSPENDED' ? 'This mentorship is suspended while an admin reviews it.' : 'This mentorship is closed. The thread is read-only.');
      }
      const other = otherParticipant(m, user.id);
      if (isBlockedPair(d, user.id, other)) conflict('BLOCKED', "You can't message this person.");
      const row = { id: nextId(d, 'messages'), mentorship_id: m.id, sender_id: user.id, body: text, created_at: clock.nowIso() };
      d.messages.push(row);
      touch(m);
      notify(d, other, 'NEW_MESSAGE', `New message from ${user.name}`, text.length > 80 ? `${text.slice(0, 77)}…` : text, `/mentorships/${m.id}`);
      return { id: row.id, mentorship_id: m.id, sender: person(d, user.id), body: row.body, created_at: row.created_at };
    }),

  // Sessions (D-13) ----------------------------------------------------------------------
  listSessions: (id) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      return d.sessions
        .filter((s) => s.mentorship_id === m.id)
        .sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at))
        .map((s) => sessionView(d, s, user.id));
    }),

  proposeSession: (id, input) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const m = ownMentorship(d, user, id);
      const when = new Date(input.scheduled_at);
      if (Number.isNaN(when.getTime())) invalid('Choose a date and time.', { scheduled_at: 'required' });
      if (when.getTime() <= clock.now().getTime()) invalid('Pick a time in the future.', { scheduled_at: 'past' });
      const duration = requireInt(input.duration_min, 'duration_min', 'Duration', 15, 180);
      const agenda = requireText(input.agenda, 'agenda', 'Agenda', 3, 500);
      const link = input.meet_link?.trim() || null;
      if (link && !/^https:\/\/\S+$/.test(link)) invalid('The meeting link must start with https://', { meet_link: 'format' });
      requireSessionsOpen(d, m);
      const other = otherParticipant(m, user.id);
      if (isBlockedPair(d, user.id, other)) conflict('BLOCKED', "You can't book sessions with this person.");
      const rows = d.sessions.filter((s) => s.mentorship_id === m.id);
      if (m.mode === 'ONE_OFF') {
        if (rows.some((s) => s.confirmed_at !== null)) {
          conflict('ONE_OFF_USED', 'This one-off mentorship already has its agreed session.');
        }
        if (rows.some((s) => s.status === 'PROPOSED')) {
          conflict('PROPOSAL_PENDING', 'A proposal is already waiting for a reply.');
        }
      }
      const row: SessionRow = {
        id: nextId(d, 'sessions'),
        mentorship_id: m.id,
        scheduled_at: when.toISOString(),
        duration_min: duration,
        meet_link: link,
        agenda,
        shared_notes: '',
        status: 'PROPOSED',
        proposed_by: user.id,
        confirmed_at: null,
        created_at: clock.nowIso(),
        completed_at: null,
        missed_by: null,
      };
      d.sessions.push(row);
      touch(m);
      audit(d, user.id, 'SESSION', row.id, 'PROPOSE', null, 'PROPOSED');
      notify(d, other, 'SESSION_PROPOSED', `${user.name} proposed a session`, 'Confirm it so it counts as booked.', `/mentorships/${m.id}`);
      return sessionView(d, row, user.id);
    }),

  confirmSession: (sessionId) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const { s, m } = ownSession(d, user, sessionId);
      if (s.proposed_by === user.id) forbidden(`Only ${firstName(d, otherParticipant(m, user.id))} can confirm a session you proposed.`);
      if (s.status !== 'PROPOSED') conflict('INVALID_TRANSITION', `This session is already ${s.status.toLowerCase()}.`);
      requireSessionsOpen(d, m);
      if (isBlockedPair(d, m.student_id, m.mentor_id)) conflict('BLOCKED', "You can't book sessions with this person.");
      if (m.mode === 'ONE_OFF' && d.sessions.some((x) => x.mentorship_id === m.id && x.id !== s.id && x.confirmed_at !== null)) {
        conflict('ONE_OFF_USED', 'This one-off mentorship already has its agreed session.');
      }
      if (s.scheduled_at <= clock.nowIso()) conflict('TOO_LATE', 'This proposed time has passed. Decline it and propose a new time.');
      s.status = 'SCHEDULED';
      s.confirmed_at = clock.nowIso();
      touch(m);
      audit(d, user.id, 'SESSION', s.id, 'CONFIRM', 'PROPOSED', 'SCHEDULED');
      for (const uid of [m.student_id, m.mentor_id]) {
        notify(d, uid, 'SESSION_CONFIRMED', 'Session booked', 'Both of you agreed a time. The meeting link is on the mentorship page.', `/mentorships/${m.id}`);
      }
      return sessionView(d, s, user.id);
    }),

  declineSession: (sessionId) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const { s, m } = ownSession(d, user, sessionId);
      if (s.proposed_by === user.id) forbidden('You proposed this session. Withdraw it instead.');
      if (s.status !== 'PROPOSED') conflict('INVALID_TRANSITION', `This session is already ${s.status.toLowerCase()}.`);
      s.status = 'DECLINED';
      touch(m);
      audit(d, user.id, 'SESSION', s.id, 'DECLINE', 'PROPOSED', 'DECLINED');
      notify(d, s.proposed_by, 'SESSION_DECLINED', `${user.name} declined your proposed session`, 'Propose a different time.', `/mentorships/${m.id}`);
      return sessionView(d, s, user.id);
    }),

  cancelSession: (sessionId) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const { s, m } = ownSession(d, user, sessionId);
      if (s.status === 'PROPOSED') {
        if (s.proposed_by !== user.id) forbidden('Only the person who proposed this session can withdraw it. Decline it instead.');
      } else if (s.status === 'SCHEDULED') {
        if (s.scheduled_at <= clock.nowIso()) conflict('TOO_LATE', 'This session has started. Mark it completed or missed instead.');
      } else {
        conflict('INVALID_TRANSITION', `This session is already ${s.status.toLowerCase()}.`);
      }
      const from = s.status;
      s.status = 'CANCELLED';
      touch(m);
      audit(d, user.id, 'SESSION', s.id, 'CANCEL', from, 'CANCELLED');
      notify(d, otherParticipant(m, user.id), 'SESSION_CANCELLED', `${user.name} cancelled a session`, from === 'SCHEDULED' ? 'The booked session is off.' : 'The proposal was withdrawn.', `/mentorships/${m.id}`);
      return sessionView(d, s, user.id);
    }),

  completeSession: (sessionId) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const { s, m } = ownSession(d, user, sessionId);
      requireMentorOf(user, m);
      if (s.status !== 'SCHEDULED') conflict('INVALID_TRANSITION', `This session is ${s.status.toLowerCase()}.`);
      if (s.scheduled_at > clock.nowIso()) conflict('TOO_EARLY', 'You can mark a session complete once its time has passed.');
      s.status = 'COMPLETED';
      s.completed_at = clock.nowIso();
      touch(m);
      audit(d, user.id, 'SESSION', s.id, 'COMPLETE', 'SCHEDULED', 'COMPLETED');
      for (const uid of [m.student_id, m.mentor_id]) {
        notify(d, uid, 'FEEDBACK_OPEN', 'How useful was the session?', `Feedback is open for ${d.settings.feedback_window_days} days.`, `/mentorships/${m.id}`);
      }
      if (m.mode === 'ONE_OFF' && (m.status === 'ACTIVE' || m.status === 'PAUSED')) {
        transitionMentorship(d, m, null, ['ACTIVE', 'PAUSED'], 'COMPLETED', 'COMPLETE', 'One-off call completed');
      }
      return sessionView(d, s, user.id);
    }),

  markSessionMissed: (sessionId, missedBy) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      if (!MISSED_BY.includes(missedBy)) invalid('Say who missed the session.', { missed_by: 'required' });
      const { s, m } = ownSession(d, user, sessionId);
      requireMentorOf(user, m);
      if (s.status !== 'SCHEDULED') conflict('INVALID_TRANSITION', `This session is ${s.status.toLowerCase()}.`);
      if (s.scheduled_at > clock.nowIso()) conflict('TOO_EARLY', 'You can mark a session missed once its time has passed.');
      s.status = 'MISSED';
      s.missed_by = missedBy;
      touch(m);
      audit(d, user.id, 'SESSION', s.id, 'MISSED', 'SCHEDULED', 'MISSED');
      return sessionView(d, s, user.id);
    }),

  updateSession: (sessionId, input) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const { s, m } = ownSession(d, user, sessionId);
      if (m.status !== 'ACTIVE' && m.status !== 'PAUSED') conflict('THREAD_CLOSED', 'This mentorship is closed, so sessions are read-only.');
      if (input.agenda !== undefined) s.agenda = requireText(input.agenda, 'agenda', 'Agenda', 3, 500);
      if (input.meet_link !== undefined) {
        const link = input.meet_link.trim();
        if (link && !/^https:\/\/\S+$/.test(link)) invalid('The meeting link must start with https://', { meet_link: 'format' });
        s.meet_link = link || null;
      }
      if (input.shared_notes !== undefined) s.shared_notes = input.shared_notes.slice(0, 4000);
      touch(m);
      return sessionView(d, s, user.id);
    }),

  giveFeedback: (sessionId, input) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const { s } = ownSession(d, user, sessionId);
      const rating = requireInt(input.rating, 'rating', 'Rating', 1, 5);
      const comment = typeof input.comment === 'string' ? input.comment.trim().slice(0, 500) : '';
      if (s.status !== 'COMPLETED' || !s.completed_at) conflict('INVALID_TRANSITION', 'Feedback opens once the session is completed.');
      if (d.feedback.some((f) => f.session_id === s.id && f.given_by === user.id)) {
        conflict('FEEDBACK_EXISTS', "You've already given feedback for this session. It can't be edited.");
      }
      if (addDays(s.completed_at, d.settings.feedback_window_days) <= clock.nowIso()) {
        conflict('FEEDBACK_CLOSED', `Feedback closes ${d.settings.feedback_window_days} days after a session.`);
      }
      d.feedback.push({ id: nextId(d, 'feedback'), session_id: s.id, given_by: user.id, rating, comment, created_at: clock.nowIso() });
      return sessionView(d, s, user.id);
    }),

  getFeedbackSummary: () => handle((d) => ratingSummary(d, requireRole(d, 'MENTOR').id)),

  // Safety -------------------------------------------------------------------------------
  createReport: (input) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const reported = userById(d, input.reported_user_id);
      if (reported.id === user.id || reported.role === 'ADMIN') invalid('Choose the person you want to report.', { reported_user_id: 'invalid' });
      const reason = requireText(input.reason, 'reason', 'The description', 20, 1000);
      let mentorshipId: number | null = null;
      if (input.mentorship_id) {
        const m = ownMentorship(d, user, input.mentorship_id);
        if (otherParticipant(m, user.id) !== reported.id) invalid('That mentorship is with someone else.', { mentorship_id: 'invalid' });
        mentorshipId = m.id;
      }
      const row = {
        id: nextId(d, 'reports'),
        reporter_id: user.id,
        reported_user_id: reported.id,
        mentorship_id: mentorshipId,
        reason,
        status: 'OPEN' as const,
        admin_action: null,
        created_at: clock.nowIso(),
        resolved_at: null,
        resolved_by: null,
      };
      d.reports.push(row);
      audit(d, user.id, 'REPORT', row.id, 'CREATE', null, 'OPEN');
      return reportView(d, row);
    }),

  blockUser: (userId) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      const target = userById(d, userId);
      if (target.id === user.id || target.role === 'ADMIN') invalid("You can't block this account.");
      if (!d.blocks.some((b) => b.blocker_id === user.id && b.blocked_id === target.id)) {
        d.blocks.push({ blocker_id: user.id, blocked_id: target.id, created_at: clock.nowIso() });
      }
    }),

  unblockUser: (userId) =>
    handle((d) => {
      const user = requireRole(d, 'STUDENT', 'MENTOR');
      d.blocks = d.blocks.filter((b) => !(b.blocker_id === user.id && b.blocked_id === userId));
    }),

  // Admin ------------------------------------------------------------------------------------
  listReports: (params) =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      return d.reports
        .filter((r) => !params?.status || r.status === params.status)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((r) => reportView(d, r));
    }),

  resolveReport: (reportId, input) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const r = d.reports.find((x) => x.id === reportId) ?? notFound('That report');
      if (!['NONE', 'WARNING', 'SUSPENSION'].includes(input.action)) invalid('Choose the action taken.', { action: 'required' });
      if (r.status !== 'OPEN') conflict('INVALID_TRANSITION', 'This report is already resolved.');
      r.status = 'RESOLVED';
      r.admin_action = input.action;
      r.resolved_at = clock.nowIso();
      r.resolved_by = admin.id;
      audit(d, admin.id, 'REPORT', r.id, 'RESOLVE', 'OPEN', 'RESOLVED', input.action);
      const reported = userById(d, r.reported_user_id);
      if (input.action === 'SUSPENSION' && reported.account_status === 'ACTIVE') suspend(d, admin, reported);
      return reportView(d, r);
    }),

  listUsers: (params = {}) =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      const q = (params.q ?? '').trim().toLowerCase();
      const rows = d.users
        .filter((u) => (!params.role || u.role === params.role) && (!params.account_status || u.account_status === params.account_status))
        .filter((u) => !q || u.name.toLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(
          (u): AdminUserRow => ({
            id: u.id,
            name: u.name,
            role: u.role,
            account_status: u.account_status,
            verification_status: u.verification_status,
            hidden: u.hidden,
            created_at: u.created_at,
            open_reports: d.reports.filter((r) => r.reported_user_id === u.id && r.status === 'OPEN').length,
          }),
        );
      return paginate(rows, params.page, params.page_size ?? 20);
    }),

  suspendUser: (userId) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const user = userById(d, userId);
      if (user.role === 'ADMIN') forbidden("Admins can't be suspended here.");
      if (user.account_status !== 'ACTIVE') conflict('INVALID_TRANSITION', `${user.name} is ${user.account_status.toLowerCase()}.`);
      suspend(d, admin, user);
    }),

  reinstateUser: (userId) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const user = userById(d, userId);
      if (user.account_status !== 'SUSPENDED') conflict('INVALID_TRANSITION', `${user.name} isn't suspended.`);
      user.account_status = 'ACTIVE';
      audit(d, admin.id, 'USER', user.id, 'REINSTATE', 'SUSPENDED', 'ACTIVE');
    }),

  hideProfile: (userId) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const user = userById(d, userId);
      if (user.role !== 'MENTOR') invalid('Only mentor profiles appear in search.');
      user.hidden = true;
      audit(d, admin.id, 'USER', user.id, 'HIDE', null, null);
    }),

  unhideProfile: (userId) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const user = userById(d, userId);
      user.hidden = false;
      audit(d, admin.id, 'USER', user.id, 'UNHIDE', null, null);
    }),

  suspendMentorshipAsAdmin: (id) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const m = d.mentorships.find((x) => x.id === id) ?? notFound('That mentorship');
      const participants = [m.student_id, m.mentor_id];
      const hasOpenReport = d.reports.some(
        (r) => r.status === 'OPEN' && (r.mentorship_id === m.id || (participants.includes(r.reporter_id) && participants.includes(r.reported_user_id))),
      );
      const participantSuspended = participants.some((uid) => userById(d, uid).account_status === 'SUSPENDED');
      if (!hasOpenReport && !participantSuspended) {
        conflict('INVALID_TRANSITION', 'A mentorship can only be suspended for an open report or a suspended participant.');
      }
      transitionMentorship(d, m, admin.id, ['ACTIVE', 'PAUSED'], 'SUSPENDED', 'SUSPEND', 'Open safety report');
      notifyMentorshipChange(d, m, null, 'Your mentorship is suspended while an admin reviews a report');
      return adminMentorshipView(d, m);
    }),

  reinstateMentorshipAsAdmin: (id) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const m = d.mentorships.find((x) => x.id === id) ?? notFound('That mentorship');
      transitionMentorship(d, m, admin.id, ['SUSPENDED'], 'ACTIVE', 'REINSTATE');
      touch(m);
      notifyMentorshipChange(d, m, null, 'Your mentorship is active again');
      return adminMentorshipView(d, m);
    }),

  endMentorshipAsAdmin: (id, reason) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const m = d.mentorships.find((x) => x.id === id) ?? notFound('That mentorship');
      const text = requireText(reason, 'reason', 'A reason', 5, 300);
      transitionMentorship(d, m, admin.id, ['SUSPENDED'], 'ENDED', 'END', text);
      notifyMentorshipChange(d, m, null, 'An admin ended your mentorship');
      return adminMentorshipView(d, m);
    }),

  listAdminTags: () =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      return [...d.tags].sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    }),

  createTag: (input) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      if (!TAG_TYPES.includes(input.type)) invalid('Choose a tag type.', { type: 'required' });
      const name = requireText(input.name, 'name', 'Tag name', 2, 40);
      if (d.tags.some((t) => t.type === input.type && t.name.toLowerCase() === name.toLowerCase())) {
        conflict('TAG_EXISTS', `“${name}” already exists in this list.`);
      }
      const tag = { id: nextId(d, 'tags'), type: input.type, name, active: true };
      d.tags.push(tag);
      audit(d, admin.id, 'TAG', tag.id, 'CREATE', null, 'ACTIVE');
      return tag;
    }),

  updateTag: (tagId, input) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const tag = tagById(d, tagId);
      if (input.name !== undefined) {
        const name = requireText(input.name, 'name', 'Tag name', 2, 40);
        if (d.tags.some((t) => t.id !== tag.id && t.type === tag.type && t.name.toLowerCase() === name.toLowerCase())) {
          conflict('TAG_EXISTS', `“${name}” already exists in this list.`);
        }
        audit(d, admin.id, 'TAG', tag.id, 'RENAME', tag.name, name);
        tag.name = name;
      }
      if (input.active !== undefined && input.active !== tag.active) {
        audit(d, admin.id, 'TAG', tag.id, input.active ? 'ACTIVATE' : 'DEACTIVATE', tag.active ? 'ACTIVE' : 'INACTIVE', input.active ? 'ACTIVE' : 'INACTIVE');
        tag.active = input.active;
        // Switched back on, a merged tag is its own term again.
        if (input.active) d.tag_merges = d.tag_merges.filter((m) => m.tag_id !== tag.id);
      }
      return tag;
    }),

  listTagDuplicates: () =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      const uses = new Map<number, number>();
      for (const profile of [...d.student_profiles, ...d.mentor_profiles]) {
        for (const id of profile.tag_ids) uses.set(id, (uses.get(id) ?? 0) + 1);
      }
      const usage = (tag: Tag): TagUsage => ({ ...tag, uses: uses.get(tag.id) ?? 0 });
      const dismissed = new Set(d.tag_dismissals.map((x) => `${x.tag_id}:${x.other_tag_id}`));
      const found: PossibleDuplicate[] = [];
      for (const type of TAG_TYPES) {
        const active = d.tags
          .filter((t) => t.active && t.type === type)
          .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id);
        active.forEach((a, i) => {
          for (const b of active.slice(i + 1)) {
            if (dismissed.has(`${Math.min(a.id, b.id)}:${Math.max(a.id, b.id)}`)) continue;
            const pair = likeness(a.name, b.name);
            if (!pair) continue;
            const [first, second] = [a, b].sort((x, y) => (uses.get(y.id) ?? 0) - (uses.get(x.id) ?? 0) || x.id - y.id);
            found.push({ tags: [usage(first!), usage(second!)], signal: pair.signal, score: Math.round(pair.score * 100) / 100 });
          }
        });
      }
      const byName = (x: PossibleDuplicate, i: 0 | 1) => x.tags[i].name.toLowerCase();
      found.sort((x, y) => y.score - x.score || byName(x, 0).localeCompare(byName(y, 0)) || byName(x, 1).localeCompare(byName(y, 1)));
      return found.slice(0, DUPLICATES_LIMIT);
    }),

  dismissTagDuplicate: (tagIds) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const [low, high] = twoTags(d, tagIds[0], tagIds[1], 'tag_ids')
        .map((t) => t.id)
        .sort((a, b) => a - b) as [number, number];
      if (!d.tag_dismissals.some((x) => x.tag_id === low && x.other_tag_id === high)) {
        d.tag_dismissals.push({ tag_id: low, other_tag_id: high, dismissed_by: admin.id, dismissed_at: clock.nowIso() });
      }
    }),

  mergeTag: (tagId, intoId) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const [merged, kept] = twoTags(d, tagId, intoId, 'into_id');
      if (!kept.active) conflict('TAG_INACTIVE', `Switch on “${kept.name}” before merging into it.`);
      let moved = 0;
      for (const profile of [...d.student_profiles, ...d.mentor_profiles]) {
        if (!profile.tag_ids.includes(merged.id)) continue;
        if (!profile.tag_ids.includes(kept.id)) moved += 1;
        profile.tag_ids = [...new Set(profile.tag_ids.map((id) => (id === merged.id ? kept.id : id)))];
      }
      for (const r of d.requests) if (r.decision_tag_id === merged.id) r.decision_tag_id = kept.id;
      // Tags merged into this one now lead to the kept tag, so a merge is always one step.
      for (const m of d.tag_merges) if (m.into_tag_id === merged.id) m.into_tag_id = kept.id;
      d.tag_merges = d.tag_merges.filter((m) => m.tag_id !== merged.id);
      d.tag_merges.push({ tag_id: merged.id, into_tag_id: kept.id, merged_by: admin.id, merged_at: clock.nowIso() });
      audit(d, admin.id, 'TAG', merged.id, 'MERGE', merged.name, kept.name, `Merged into tag ${kept.id}; ${moved} profiles moved.`);
      merged.active = false;
      return { kept, merged, profiles_moved: moved };
    }),

  getSettings: () =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      return d.settings;
    }),

  updateSettings: (input) =>
    handle((d) => {
      const admin = requireRole(d, 'ADMIN');
      const next = { ...d.settings, ...input };
      validateSettings(next);
      for (const key of Object.keys(input) as (keyof Settings)[]) {
        if (d.settings[key] !== next[key]) audit(d, admin.id, 'SETTING', 0, `SET ${key}`, shownSetting(d.settings[key]), shownSetting(next[key]));
      }
      d.settings = next;
      return d.settings;
    }),

  getFunnel: (params) => handle((d) => adminOnly(d, () => funnel(d, params?.period))),
  getMentorLoad: () => handle((d) => adminOnly(d, () => mentorLoad(d))),
  getResponseTimes: (params) => handle((d) => adminOnly(d, () => responseTimes(d, params?.period))),
  getUnmetDemand: () => handle((d) => adminOnly(d, () => unmetDemand(d))),
  getFeedbackInsights: (params) => handle((d) => adminOnly(d, () => feedbackInsight(d, params?.period))),
  getPerformance: (params) => handle((d) => adminOnly(d, () => performance(d, params?.period))),

  getActivity: () => handle((d) => adminOnly(d, () => activity(d))),

  exportInsightsCsv: (params) =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      const f = funnel(d, params?.period);
      const load = mentorLoad(d);
      const times = responseTimes(d, params?.period);
      const fb = feedbackInsight(d, params?.period);
      const perf = performance(d, params?.period);
      const recent = activity(d);
      const weekly = { 'sign-ups': 'sign_ups', verified: 'verified', requests: 'requests', 'agreed sessions': 'sessions' } as const;
      const lines: (string | number)[][] = [
        ['section', 'metric', 'value'],
        ['funnel', 'requests sent', f.requests],
        ['funnel', 'accepted', f.accepted],
        ['funnel', 'first agreed session', f.first_session],
        ['funnel', 'continued after first session', f.continued],
        ...Object.entries(f.outcomes).map(([status, n]) => ['request outcome', status, n]),
        ['response time', 'median days', times.median_days ?? ''],
        ...times.buckets.map((b) => ['response time', b.label, b.count]),
        ['feedback', 'average rating', fb.average ?? ''],
        ['feedback', 'ratings', fb.count],
        ['activity', 'stale mentorships', load.stale_mentorships],
        // Activity over time has fixed windows, whatever the period.
        ['activity', 'students signed in, last 30 days', recent.students_signed_in],
        ['activity', 'student accounts', recent.students_total],
        ...recent.student_sign_ins.map((day) => ['students signing in', day.date, day.count]),
        ...recent.weeks.flatMap((week) =>
          Object.entries(weekly).map(([label, key]) => ['weekly activity', `week of ${week.week_start}: ${label}`, week[key]]),
        ),
        // "1 of 2", because a spreadsheet would read 1/2 as a date.
        ...load.rows.map((r) => ['mentor load', r.mentor.name, `${r.places_used} of ${r.capacity}`]),
        ...unmetDemand(d).map((u) => ['unmet demand', u.tag.name, u.students]),
        ...perf.mentors.map((r) => ['mentor performance', r.mentor.name, r.band]),
        ...perf.students.map((r) => ['student performance', r.student.name, r.band]),
        // As of now, whatever the period. Blank with no data yet.
        ...perf.students.map((r) => ['student progress index', r.student.name, r.progress.index ?? '']),
        ...perf.students.flatMap((r) => r.progress.flags.map((flag) => ['student progress flag', r.student.name, flag])),
      ];
      return lines.map((row) => row.map(csvEscape).join(',')).join('\n');
    }),

  getAuditLog: (params = {}) =>
    handle((d) => {
      requireRole(d, 'ADMIN');
      const rows = d.audit
        .filter((a) => (!params.entity_type || a.entity_type === params.entity_type) && (!params.entity_id || a.entity_id === params.entity_id))
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .map(
          (a): AuditEntry => ({
            id: a.id,
            actor: a.actor_id ? person(d, a.actor_id) : null,
            entity_type: a.entity_type,
            entity_id: a.entity_id,
            action: a.action,
            from_status: a.from_status,
            to_status: a.to_status,
            reason: a.reason,
            created_at: a.created_at,
          }),
        );
      return paginate(rows, params.page, params.page_size ?? 25);
    }),

  // Notifications ------------------------------------------------------------------------
  listNotifications: () =>
    handle((d) => {
      const user = currentUser(d);
      return d.notifications
        .filter((n) => n.user_id === user.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
        .map(({ user_id: _owner, ...n }) => n);
    }),

  markNotificationRead: (notificationId) =>
    handle((d) => {
      const user = currentUser(d);
      const n = d.notifications.find((x) => x.id === notificationId && x.user_id === user.id) ?? notFound('That notification');
      n.read_at ??= clock.nowIso();
    }),

  markAllNotificationsRead: () =>
    handle((d) => {
      const user = currentUser(d);
      const now = clock.nowIso();
      for (const n of d.notifications) if (n.user_id === user.id && !n.read_at) n.read_at = now;
    }),
};

/** R10: suspension cancels pending requests and suspends open mentorships. */
function suspend(d: Db, admin: UserRow, user: UserRow): void {
  user.account_status = 'SUSPENDED';
  audit(d, admin.id, 'USER', user.id, 'SUSPEND', 'ACTIVE', 'SUSPENDED');
  cancelPendingRequestsOf(d, user.id);
  for (const m of d.mentorships) {
    if ((m.student_id === user.id || m.mentor_id === user.id) && (m.status === 'ACTIVE' || m.status === 'PAUSED')) {
      transitionMentorship(d, m, admin.id, ['ACTIVE', 'PAUSED'], 'SUSPENDED', 'SUSPEND', 'A participant was suspended');
      notifyMentorshipChange(d, m, user.id, 'Your mentorship is suspended while an admin reviews an account');
    }
  }
}
