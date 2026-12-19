import type {
  AdminAction,
  AdminMentorshipView,
  AdminUserRow,
  AdminUserSearchParams,
  AuditEntry,
  AuditSearchParams,
  AvailabilityInput,
  CreateReportInput,
  CoachInput,
  CoachResult,
  CreateRequestInput,
  DeclineRequestInput,
  FeedbackInsight,
  FunnelInsight,
  InsightsPeriod,
  Me,
  MentorCard,
  MentorDetail,
  MentorLoadInsight,
  MentorProfile,
  MentorProfileInput,
  MentorSearchParams,
  MentorSuggestion,
  ReferralSuggestion,
  MentoringRequest,
  Mentorship,
  MentorshipStatus,
  Message,
  MissedBy,
  ModesOffered,
  Notification,
  Paginated,
  PerformanceInsight,
  PossibleDuplicate,
  ActivityInsight,
  ProposeSessionInput,
  RatingSummary,
  Report,
  ReportStatus,
  RequestStatus,
  ResponseTimeInsight,
  Role,
  Session,
  Settings,
  StudentLevel,
  StudentProfile,
  StudentProfileInput,
  StudentView,
  Tag,
  TagMergeResult,
  TagType,
  TermMatches,
  UnmetDemandRow,
  UpdateSessionInput,
  VerificationQueueItem,
} from '@/types';

/** Everyone signs in with an IITM Google account; there are no passwords. */
export interface GoogleSignInInput {
  /** The ID token from Google's "Sign in with Google" button (a mock one in mock mode). */
  credential: string;
}

/** The account exists, so this is now a session. */
export interface LoggedIn {
  status: 'LOGGED_IN';
  user: Me;
}

/** No account yet. Send `signup_token` with the sign-up form for `role` within 10 minutes. */
export interface SignupRequired {
  status: 'SIGNUP_REQUIRED';
  signup_token: string;
  /** Decided by the email's structure: roll number at xx.study.iitm.ac.in = student, @alumni.iitm.ac.in = mentor. */
  role: 'STUDENT' | 'MENTOR';
  email: string;
  name: string;
  avatar_url: string | null;
}

export type GoogleSignInResult = LoggedIn | SignupRequired;

export interface RegisterInput {
  google_signup_token: string;
  /** Defaults to the name on the Google account. */
  name?: string;
  level: StudentLevel;
  expected_graduation: string;
}

export interface MentorApplicationInput {
  google_signup_token: string;
  /** Defaults to the name on the Google account. */
  name?: string;
  graduation_year: number;
  current_role: string;
  organisation: string;
  experience: string;
  modes_offered: ModesOffered;
  /** D-10: only graduates can mentor. */
  confirms_graduate: boolean;
}

/**
 * One typed function per capability in REQUIREMENTS-ANALYSIS.md §3.
 * Both the mock layer and the HTTP client implement this exact shape.
 */
export interface Api {
  // Accounts and roles (E1)
  signInWithGoogle(input: GoogleSignInInput): Promise<GoogleSignInResult>;
  register(input: RegisterInput): Promise<Me>;
  applyAsMentor(input: MentorApplicationInput): Promise<Me>;
  logout(): Promise<void>;
  getMe(): Promise<Me>;
  updateMe(input: { name?: string }): Promise<Me>;
  deactivateMe(): Promise<void>;
  resubmitVerification(): Promise<Me>;
  getVerificationQueue(params?: { role?: Exclude<Role, 'ADMIN'> }): Promise<VerificationQueueItem[]>;
  verifyUser(userId: number): Promise<void>;
  rejectUser(userId: number, reason: string): Promise<void>;

  // Profiles (E2)
  getStudentProfile(): Promise<StudentProfile>;
  updateStudentProfile(input: StudentProfileInput): Promise<StudentProfile>;
  getMentorProfile(): Promise<MentorProfile>;
  updateMentorProfile(input: MentorProfileInput): Promise<MentorProfile>;
  updateAvailability(input: AvailabilityInput): Promise<MentorProfile>;
  getStudent(studentId: number): Promise<StudentView>;
  listTags(params?: { type?: TagType }): Promise<Tag[]>;

  // Discovery and matching (E3)
  listMentors(params?: MentorSearchParams): Promise<Paginated<MentorCard>>;
  getMentor(mentorId: number): Promise<MentorDetail>;
  getMentorSuggestions(): Promise<MentorSuggestion[]>;

  // Mentoring requests (E4)
  createRequest(input: CreateRequestInput): Promise<MentoringRequest>;
  /** Tips on a draft request before it's sent. Saves nothing (POST /requests/coach). */
  coachRequest(input: CoachInput): Promise<CoachResult>;
  listRequests(params?: { status?: RequestStatus }): Promise<MentoringRequest[]>;
  getRequest(requestId: number): Promise<MentoringRequest>;
  acceptRequest(requestId: number): Promise<MentoringRequest>;
  /** Up to 3 mentors to refer the student to, while the request is pending (GET /requests/{id}/referrals). */
  getReferralSuggestions(requestId: number): Promise<ReferralSuggestion[]>;
  declineRequest(requestId: number, input: DeclineRequestInput): Promise<MentoringRequest>;
  withdrawRequest(requestId: number): Promise<MentoringRequest>;

  // Mentorships, sessions and feedback (E5)
  listMentorships(params?: { status?: MentorshipStatus }): Promise<Mentorship[]>;
  getMentorship(mentorshipId: number): Promise<Mentorship>;
  getMentorshipAsAdmin(mentorshipId: number): Promise<AdminMentorshipView>;
  pauseMentorship(mentorshipId: number): Promise<Mentorship>;
  resumeMentorship(mentorshipId: number): Promise<Mentorship>;
  completeMentorship(mentorshipId: number): Promise<Mentorship>;
  endMentorship(mentorshipId: number, reason: string): Promise<Mentorship>;
  listMessages(mentorshipId: number): Promise<Message[]>;
  postMessage(mentorshipId: number, body: string): Promise<Message>;
  listSessions(mentorshipId: number): Promise<Session[]>;
  proposeSession(mentorshipId: number, input: ProposeSessionInput): Promise<Session>;
  confirmSession(sessionId: number): Promise<Session>;
  declineSession(sessionId: number): Promise<Session>;
  cancelSession(sessionId: number): Promise<Session>;
  completeSession(sessionId: number): Promise<Session>;
  markSessionMissed(sessionId: number, missedBy: MissedBy): Promise<Session>;
  updateSession(sessionId: number, input: UpdateSessionInput): Promise<Session>;
  giveFeedback(sessionId: number, input: { rating: number; comment: string }): Promise<Session>;
  getFeedbackSummary(): Promise<RatingSummary>;

  // Safety (E6)
  createReport(input: CreateReportInput): Promise<Report>;
  blockUser(userId: number): Promise<void>;
  unblockUser(userId: number): Promise<void>;

  // Admin (E6)
  listReports(params?: { status?: ReportStatus }): Promise<Report[]>;
  resolveReport(reportId: number, input: { action: AdminAction }): Promise<Report>;
  listUsers(params?: AdminUserSearchParams): Promise<Paginated<AdminUserRow>>;
  suspendUser(userId: number): Promise<void>;
  reinstateUser(userId: number): Promise<void>;
  hideProfile(userId: number): Promise<void>;
  unhideProfile(userId: number): Promise<void>;
  suspendMentorshipAsAdmin(mentorshipId: number): Promise<AdminMentorshipView>;
  reinstateMentorshipAsAdmin(mentorshipId: number): Promise<AdminMentorshipView>;
  endMentorshipAsAdmin(mentorshipId: number, reason: string): Promise<AdminMentorshipView>;
  listAdminTags(): Promise<Tag[]>;
  addStudentTerm(input: { type: 'DOMAIN' | 'SKILL'; name: string }): Promise<Tag>;
  matchStudentTerm(params: { type: 'DOMAIN' | 'SKILL'; q: string }): Promise<TermMatches>;
  createTag(input: { type: TagType; name: string }): Promise<Tag>;
  updateTag(tagId: number, input: { name?: string; active?: boolean }): Promise<Tag>;
  listTagDuplicates(): Promise<PossibleDuplicate[]>;
  dismissTagDuplicate(tagIds: [number, number]): Promise<void>;
  mergeTag(tagId: number, intoId: number): Promise<TagMergeResult>;
  getSettings(): Promise<Settings>;
  updateSettings(input: Partial<Settings>): Promise<Settings>;
  getFunnel(params?: { period?: InsightsPeriod }): Promise<FunnelInsight>;
  getMentorLoad(): Promise<MentorLoadInsight>;
  getResponseTimes(params?: { period?: InsightsPeriod }): Promise<ResponseTimeInsight>;
  getUnmetDemand(params?: { period?: InsightsPeriod }): Promise<UnmetDemandRow[]>;
  getFeedbackInsights(params?: { period?: InsightsPeriod }): Promise<FeedbackInsight>;
  getPerformance(params?: { period?: InsightsPeriod }): Promise<PerformanceInsight>;
  /** Fixed windows, whatever the period: the last 30 days and the last 12 weeks (D-16). */
  getActivity(): Promise<ActivityInsight>;
  exportInsightsCsv(params?: { period?: InsightsPeriod }): Promise<string>;
  getAuditLog(params?: AuditSearchParams): Promise<Paginated<AuditEntry>>;

  // Notifications
  listNotifications(): Promise<Notification[]>;
  markNotificationRead(notificationId: number): Promise<void>;
  markAllNotificationsRead(): Promise<void>;
}
