/**
 * AI writing help (backend/app/modules/ai). Every answer is a draft: the person reads it, edits it and saves it
 * themselves. Field names match backend/app/modules/ai/schemas.py.
 */
import type { AuditEntityType, DeclineReason, InsightsPeriod, Mode, TagType } from '@/types/status';

export interface AiStatus {
  enabled: boolean;
  daily_limit: number;
  used_today: number;
}

export interface AiText {
  text: string;
}

export interface RequestCoachInput {
  mentor_id: number;
  decision_tag_id?: number | null;
  already_tried?: string;
  question?: string;
  /** A declined or expired request of yours to improve on. */
  previous_request_id?: number | null;
}

export interface RequestCoachResult {
  already_tried: string;
  question: string;
  decision_tag_id: number | null;
  tips: string[];
}

export interface TagSuggestion {
  tag_id: number;
  name: string;
  type: TagType;
  why: string;
}

export interface MentorSearchResult {
  q: string | null;
  pathway: number | null;
  domain: number | null;
  skill: number | null;
  mode: Mode | null;
  sort: 'best' | 'free' | 'recent';
  explanation: string;
}

export type PolishKind = 'MESSAGE' | 'FEEDBACK' | 'NOTES';

export interface PolishResult {
  text: string;
  /** How the original might land badly, or that it shares contact details. */
  warning: string | null;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export interface InboxDigest {
  overview: string;
  items: { request_id: number; summary: string }[];
}

export interface Referral {
  mentor_id: number;
  name: string;
  reason: string;
}

export interface TagCleanup {
  merge: { tag_ids: number[]; names: string[]; reason: string }[];
  retire: { tag_id: number; name: string; reason: string }[];
  related: { a: string; b: string; reason: string }[];
}

export interface RuleAdvice {
  key: string;
  current: number;
  suggested: number;
  reason: string;
}

export type Urgency = 'LOW' | 'MEDIUM' | 'HIGH';

export interface Triage {
  summary: string;
  urgency: Urgency;
  reason: string;
}

export interface Checklist {
  summary: string;
  checks: string[];
}

export interface AiUsage {
  enabled: boolean;
  daily_limit: number;
  providers: { name: string; model: string }[];
  days: { date: string; calls: number }[];
  features: { feature: string; calls: number }[];
}

export interface ProviderCheck {
  name: string;
  model: string;
  ok: boolean;
  ms: number;
  error: string | null;
}

type Nothing = Record<string, never>;

/** Every AI feature: its path under /ai (or /admin/ai for "admin/..."), what it takes and what it returns. */
export interface AiTasks {
  'request-coach': { input: RequestCoachInput; output: RequestCoachResult };
  'profile-summary': { input: { text?: string }; output: AiText };
  'profile-tags': { input: { text?: string }; output: { suggestions: TagSuggestion[] } };
  'mentor-search': { input: { query: string }; output: MentorSearchResult };
  'why-mentor': { input: { mentor_id: number }; output: AiText };
  'session-prep': { input: { session_id: number }; output: { questions: string[] } };
  polish: { input: { text: string; kind?: PolishKind }; output: PolishResult };
  assistant: { input: { messages: ChatTurn[] }; output: AiText };
  'decline-note': { input: { request_id: number; reason: DeclineReason; referred_mentor_id?: number | null }; output: AiText };
  'inbox-digest': { input: Nothing; output: InboxDigest };
  'welcome-message': { input: { mentorship_id: number }; output: AiText };
  'mentor-profile': { input: { text?: string }; output: AiText };
  referral: { input: { request_id: number }; output: { suggestions: Referral[] } };
  'session-agenda': { input: { mentorship_id: number; duration_min?: number | null }; output: AiText };
  'session-notes': { input: { session_id: number }; output: AiText };
  'progress-recap': { input: { mentorship_id: number }; output: AiText };
  translate: { input: { text: string; language: string }; output: AiText };
  'smart-replies': { input: { mentorship_id: number }; output: { replies: string[] } };
  'admin/briefing': { input: { period?: InsightsPeriod; question?: string | null }; output: AiText };
  'admin/recruiting-note': { input: Nothing; output: AiText };
  'admin/tag-suggestions': { input: Nothing; output: TagCleanup };
  'admin/rules-advice': { input: Nothing; output: { advice: RuleAdvice[] } };
  'admin/verification-check': { input: { user_id: number }; output: Checklist };
  'admin/report-triage': { input: { report_id: number }; output: Triage };
  'admin/audit-explain': { input: { entity_type: AuditEntityType; entity_id: number }; output: AiText };
  'admin/test': { input: Nothing; output: { results: ProviderCheck[] } };
}

export type AiTask = keyof AiTasks;
export type AiInput<K extends AiTask> = AiTasks[K]['input'];
export type AiOutput<K extends AiTask> = AiTasks[K]['output'];

/** The API path of a task. */
export function aiPath(task: AiTask): string {
  return task.startsWith('admin/') ? `/admin/ai/${task.slice('admin/'.length)}` : `/ai/${task}`;
}
