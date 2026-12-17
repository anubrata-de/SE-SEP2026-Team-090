/**
 * Demo AI for mock mode: predictable drafts built from the same data the real feature reads, with the same role
 * checks and daily limit as backend/app/modules/ai. Nothing leaves the browser.
 */
import type {
  AiInput,
  AiOutput,
  AiStatus,
  AiTask,
  AiUsage,
  Checklist,
  InboxDigest,
  MentorSearchResult,
  PolishKind,
  RequestCoachResult,
  RuleAdvice,
  TagCleanup,
  TagSuggestion,
  Triage,
} from '@/types/ai';
import type { Role, Tag, TagType } from '@/types';
import { clock } from '@/mocks/clock';
import {
  currentUser,
  fail,
  firstName,
  forbidden,
  isDiscoverableMentor,
  availability,
  mentorProfileRow,
  notFound,
  requireRole,
  tagById,
} from '@/mocks/core';
import { nextId, type Db, type MentorshipRow, type UserRow } from '@/mocks/db';

export const DEMO_DAILY_LIMIT = 30;
const LIMITS: Record<PolishKind, number> = { MESSAGE: 2000, FEEDBACK: 500, NOTES: 4000 };
const STUDENT: Role[] = ['STUDENT'];
const MENTOR: Role[] = ['MENTOR'];
const BOTH: Role[] = ['STUDENT', 'MENTOR'];
const ANY: Role[] = ['STUDENT', 'MENTOR', 'ADMIN'];
const ADMIN: Role[] = ['ADMIN'];

const today = () => clock.nowIso().slice(0, 10);
const usedToday = (d: Db, userId: number) => d.ai_usage.filter((r) => r.user_id === userId && r.created_at.startsWith(today())).length;

/** Trimmed, one space between words, a capital first and a full stop last. */
export function sentence(text: string | undefined): string {
  const s = (text ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  return s[0]!.toUpperCase() + s.slice(1) + (/[.!?]$/.test(s) ? '' : '.');
}

const cut = (text: string, max: number) => text.slice(0, max);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const activeTags = (d: Db, type?: TagType) => d.tags.filter((t) => t.active && (!type || t.type === type));
const tagNames = (d: Db, ids: number[], type: TagType) => ids.map((id) => tagById(d, id)).filter((t) => t.type === type).map((t) => t.name);

export function aiStatus(d: Db): AiStatus {
  return { enabled: true, daily_limit: DEMO_DAILY_LIMIT, used_today: usedToday(d, currentUser(d).id) };
}

function ownMentorship(d: Db, user: UserRow, id: number): MentorshipRow {
  const m = d.mentorships.find((row) => row.id === id && (row.student_id === user.id || row.mentor_id === user.id));
  return m ?? notFound('That mentorship');
}

function ownSession(d: Db, user: UserRow, id: number) {
  const s = d.sessions.find((row) => row.id === id);
  const m = s && d.mentorships.find((row) => row.id === s.mentorship_id && (row.student_id === user.id || row.mentor_id === user.id));
  return s && m ? { s, m } : notFound('That session');
}

function requestOf(d: Db, m: MentorshipRow) {
  return d.requests.find((r) => r.id === m.request_id)!;
}

function received(d: Db, mentor: UserRow, id: number) {
  return d.requests.find((r) => r.id === id && r.mentor_id === mentor.id) ?? notFound('That request');
}

function ownTags(d: Db, user: UserRow): number[] {
  if (user.role === 'STUDENT') return d.student_profiles.find((p) => p.user_id === user.id)!.tag_ids;
  return mentorProfileRow(d, user.id).tag_ids;
}

type Handler<K extends AiTask> = (d: Db, user: UserRow, input: AiInput<K>) => AiOutput<K>;

const HANDLERS: { [K in AiTask]: [Role[], Handler<K>] } = {
  'request-coach': [
    STUDENT,
    (d, _user, input): RequestCoachResult => {
      const mentor = mentorProfileRow(d, input.mentor_id);
      const pathway = activeTags(d, 'PATHWAY').find((t) => mentor.tag_ids.includes(t.id)) ?? activeTags(d, 'PATHWAY')[0];
      let question = sentence(input.question) || `What would you focus on in the first year as a ${mentor.current_role}?`;
      if (question.length < d.settings.question_min_chars) question += ' I need to decide within the next six months.';
      const tips = ['Say when you need to decide by.', 'Name the options you are choosing between.'];
      if (input.previous_request_id) tips.unshift("Say what's changed since your last request.");
      return {
        already_tried: cut(sentence(input.already_tried) || "I've read career guides and spoken to my seniors.", 1000),
        question: cut(question, d.settings.question_max_chars),
        decision_tag_id: input.decision_tag_id ?? pathway?.id ?? null,
        tips,
      };
    },
  ],
  'profile-summary': [
    STUDENT,
    (d, user, input) => {
      const p = d.student_profiles.find((row) => row.user_id === user.id)!;
      const interests = tagNames(d, p.tag_ids, 'DOMAIN').join(', ') || 'a few fields';
      const fallback = `I'm a ${p.level.toLowerCase()} level student graduating in ${p.expected_graduation}, interested in ${interests}. I'd like help choosing my next step.`;
      return { text: cut(sentence(input.text) || fallback, 600) };
    },
  ],
  'profile-tags': [
    BOTH,
    (d, user, input) => {
      const have = new Set(ownTags(d, user));
      const own = user.role === 'STUDENT' ? d.student_profiles.find((p) => p.user_id === user.id)!.summary : mentorProfileRow(d, user.id).experience;
      const text = (input.text || own).toLowerCase();
      const candidates = activeTags(d).filter((t) => !have.has(t.id));
      const mentioned = candidates.filter((t) => text.includes(t.name.toLowerCase()));
      const picked: TagSuggestion[] = (mentioned.length ? mentioned : candidates.slice(0, 2)).slice(0, 6).map((t: Tag) => ({
        tag_id: t.id,
        name: t.name,
        type: t.type,
        why: mentioned.length ? `You mention "${t.name}".` : 'Often chosen alongside your other tags.',
      }));
      return { suggestions: picked };
    },
  ],
  'mentor-search': [
    ANY,
    (d, _user, input): MentorSearchResult => {
      const text = input.query.toLowerCase();
      const find = (type: TagType) => activeTags(d, type).find((t) => text.includes(t.name.toLowerCase())) ?? null;
      const [pathway, domain, skill] = [find('PATHWAY'), find('DOMAIN'), find('SKILL')];
      const named = [pathway, domain, skill].filter((t) => t !== null).map((t) => t.name);
      return {
        q: named.length ? null : input.query,
        pathway: pathway?.id ?? null,
        domain: domain?.id ?? null,
        skill: skill?.id ?? null,
        mode: /ongoing|regular/.test(text) ? 'ONGOING' : /one.?off|once/.test(text) ? 'ONE_OFF' : null,
        sort: /free|available/.test(text) ? 'free' : /recent/.test(text) ? 'recent' : 'best',
        explanation: `Searching for ${named.join(', ') || `"${input.query}"`}.`,
      };
    },
  ],
  'why-mentor': [
    STUDENT,
    (d, user, input) => {
      const mentor = mentorProfileRow(d, input.mentor_id);
      const shared = ownTags(d, user).filter((id) => mentor.tag_ids.includes(id)).map((id) => tagById(d, id).name);
      const who = `${firstName(d, input.mentor_id)}, a ${mentor.current_role} at ${mentor.organisation}`;
      const text = shared.length
        ? `You share ${shared.join(', ')} with ${who}. Ask how they made the same choice.`
        : `${who}, doesn't share your tags yet, so ask how they chose their path.`;
      return { text };
    },
  ],
  'session-prep': [
    BOTH,
    (d, user, input) => {
      const { s } = ownSession(d, user, input.session_id);
      return { questions: [`What should we cover first in "${s.agenda}"?`, 'What would you do in my position?', 'What should I prepare before we next meet?'] };
    },
  ],
  polish: [
    BOTH,
    (_d, _user, input) => {
      const warning = /@|\+91|\d{5}\s?\d{5}/.test(input.text)
        ? 'It shares contact details, which the platform asks people to keep private.'
        : /stupid|idiot|useless/i.test(input.text)
          ? 'It may come across as rude.'
          : null;
      return { text: cut(sentence(input.text), LIMITS[input.kind ?? 'MESSAGE']), warning };
    },
  ],
  assistant: [
    ANY,
    (d, _user, input) => {
      const asked = input.messages.at(-1)!.content.toLowerCase();
      const text = /request/.test(asked)
        ? `Open a mentor's page and choose Request mentoring. You can have up to ${d.settings.pending_request_limit} pending requests at a time.`
        : /session/.test(asked)
          ? 'In a mentorship, propose a time; it counts once the other person confirms.'
          : /verif/.test(asked)
            ? 'An admin checks every new account before it can send or receive requests.'
            : 'I can help with finding mentors, requests, sessions and your profile. What would you like to do?';
      return { text };
    },
  ],
  'decline-note': [
    MENTOR,
    (d, user, input) => {
      const r = received(d, user, input.request_id);
      const reasons = {
        OUTSIDE_EXPERIENCE: "this is outside what I've worked on",
        NO_TIME: "I don't have time to do it justice right now",
        NOT_A_FIT: "I'm not the best fit for this question",
        OTHER: "I can't take this on",
      } as const;
      const referral = input.referred_mentor_id ? ` ${firstName(d, input.referred_mentor_id)} would be a great person to ask instead.` : '';
      return { text: cut(`Hi ${firstName(d, r.student_id)}, thank you for your thoughtful question. Sadly ${reasons[input.reason]}.${referral} Good luck!`, 300) };
    },
  ],
  'inbox-digest': [
    MENTOR,
    (d, user): InboxDigest => {
      const waiting = d.requests.filter((r) => r.mentor_id === user.id && r.status === 'PENDING').sort((a, b) => a.expires_at.localeCompare(b.expires_at));
      if (!waiting.length) return { overview: 'No requests are waiting for you.', items: [] };
      return {
        overview: `${plural(waiting.length, 'request')} waiting; ${firstName(d, waiting[0]!.student_id)}'s expires first.`,
        items: waiting.map((r) => ({ request_id: r.id, summary: `${firstName(d, r.student_id)}: ${cut(r.question, 120)}` })),
      };
    },
  ],
  'welcome-message': [
    MENTOR,
    (d, user, input) => {
      const r = requestOf(d, ownMentorship(d, user, input.mentorship_id));
      return {
        text: `Hi ${firstName(d, r.student_id)}, welcome! I've read your question about ${tagById(d, r.decision_tag_id).name}. What would make our time most useful for you? Propose a time here and we'll take it from there.`,
      };
    },
  ],
  'mentor-profile': [
    MENTOR,
    (d, user, input) => {
      const p = mentorProfileRow(d, user.id);
      const fallback = `I work as a ${p.current_role} at ${p.organisation} and graduated in ${p.graduation_year}. I'm happy to help students weighing up similar choices.`;
      return { text: cut(sentence(input.text) || fallback, 1000) };
    },
  ],
  referral: [
    MENTOR,
    (d, user, input) => {
      const r = received(d, user, input.request_id);
      const open = d.users.filter(
        (u) => isDiscoverableMentor(u) && u.id !== user.id && mentorProfileRow(d, u.id).tag_ids.includes(r.decision_tag_id) && availability(d, mentorProfileRow(d, u.id)) === 'OPEN',
      );
      const reason = `Works on ${tagById(d, r.decision_tag_id).name} and has a free place.`;
      return { suggestions: open.slice(0, 3).map((u) => ({ mentor_id: u.id, name: u.name, reason })) };
    },
  ],
  'session-agenda': [
    BOTH,
    (d, user, input) => {
      const r = requestOf(d, ownMentorship(d, user, input.mentorship_id));
      const length = input.duration_min ? ` (${input.duration_min} min)` : '';
      return { text: cut(`1. Where things stand${length}: ${cut(r.question, 120)}\n2. Options and trade-offs\n3. Next steps before we meet again`, 500) };
    },
  ],
  'session-notes': [
    BOTH,
    (d, user, input) => {
      const { s } = ownSession(d, user, input.session_id);
      const points = s.shared_notes.split(/[.\n]+/).map((line) => line.trim()).filter(Boolean);
      if (!points.length) fail(400, 'VALIDATION', 'Write some shared notes first, then summarise them.');
      return { text: `Key points\n${points.slice(0, 3).map((p) => `- ${p}`).join('\n')}\n\nNext steps\n- Follow up on: ${points.at(-1)}` };
    },
  ],
  'progress-recap': [
    BOTH,
    (d, user, input) => {
      const m = ownMentorship(d, user, input.mentorship_id);
      const sessions = d.sessions.filter((s) => s.mentorship_id === m.id);
      const done = sessions.filter((s) => s.status === 'COMPLETED').length;
      return { text: `${plural(sessions.length, 'session')} so far, ${done} completed. You started with: ${cut(requestOf(d, m).question, 120)}` };
    },
  ],
  translate: [ANY, (_d, _user, input) => ({ text: `[${input.language}] ${input.text}` })],
  'smart-replies': [
    BOTH,
    (d, user, input) => {
      ownMentorship(d, user, input.mentorship_id);
      return { replies: ["Thanks, that's really helpful!", 'Could you say a bit more about that?', 'Shall we pick a time to talk this week?'] };
    },
  ],
  'admin/briefing': [
    ADMIN,
    (d, _user, input) => {
      const accepted = d.requests.filter((r) => d.mentorships.some((m) => m.request_id === r.id)).length;
      const waiting = d.users.filter((u) => u.verification_status === 'PENDING' && u.role !== 'ADMIN').length;
      const reports = d.reports.filter((r) => r.status === 'OPEN').length;
      const numbers = `${plural(d.requests.length, 'request')}, ${accepted} accepted`;
      if (input.question) return { text: `From the numbers (${numbers}): this is a demo answer to "${input.question}".` };
      return {
        text: `What's going well\n- ${numbers}.\n\nNeeds attention\n- ${plural(waiting, 'account')} waiting for verification.\n- ${plural(reports, 'open report')}.\n\nSuggested actions\n- Clear the verification queue.\n- Recruit mentors where students are waiting.`,
      };
    },
  ],
  'admin/recruiting-note': [
    ADMIN,
    (d) => {
      const wanted = activeTags(d, 'DOMAIN').slice(0, 3).map((t) => t.name).join(', ');
      return { text: `IIT Madras BS alumni: students are looking for mentors in ${wanted}. Mentoring takes a few sessions, at your own capacity. Sign up with your IITM alumni Google account.` };
    },
  ],
  'admin/tag-suggestions': [
    ADMIN,
    (d): TagCleanup => {
      const used = new Set([...d.student_profiles, ...d.mentor_profiles].flatMap((p) => p.tag_ids));
      const unused = activeTags(d).filter((t) => !used.has(t.id));
      const [a, b] = activeTags(d, 'DOMAIN');
      return {
        merge: [],
        retire: unused.slice(0, 3).map((t) => ({ tag_id: t.id, name: t.name, reason: 'No profile uses it.' })),
        related: a && b ? [{ a: a.name, b: b.name, reason: 'Close fields; worth a look for the related-fields table.' }] : [],
      };
    },
  ],
  'admin/rules-advice': [
    ADMIN,
    (d) => {
      const expired = d.requests.some((r) => r.status === 'EXPIRED');
      const current = d.settings.request_expiry_days;
      const advice: RuleAdvice[] = expired
        ? [{ key: 'request_expiry_days', current, suggested: current + 3, reason: 'Some requests expire before mentors reply.' }]
        : [];
      return { advice };
    },
  ],
  'admin/verification-check': [
    ADMIN,
    (d, _user, input): Checklist => {
      const u = d.users.find((row) => row.id === input.user_id && row.verification_status === 'PENDING' && row.role !== 'ADMIN') ?? notFound('That application');
      const checks =
        u.role === 'MENTOR'
          ? ['Check the graduation year against their alumni record.', 'Ask what kind of help they can give students.']
          : ['Check the roll number matches their programme.', 'Make sure the summary says what help they want.'];
      return { summary: `A ${u.role.toLowerCase()} waiting since ${u.submitted_at.slice(0, 10)}.`, checks };
    },
  ],
  'admin/report-triage': [
    ADMIN,
    (d, _user, input): Triage => {
      const r = d.reports.find((row) => row.id === input.report_id) ?? notFound('That report');
      const urgency = /threat|harass|unsafe|abuse/i.test(r.reason) ? 'HIGH' : /late|show|slow/i.test(r.reason) ? 'LOW' : 'MEDIUM';
      return {
        summary: `A ${d.users.find((u) => u.id === r.reporter_id)!.role.toLowerCase()} reported a ${d.users.find((u) => u.id === r.reported_user_id)!.role.toLowerCase()}.`,
        urgency,
        reason: urgency === 'HIGH' ? 'It describes a safety risk.' : 'No safety risk is described.',
      };
    },
  ],
  'admin/audit-explain': [
    ADMIN,
    (d, _user, input) => {
      const rows = d.audit.filter((r) => r.entity_type === input.entity_type && r.entity_id === input.entity_id);
      if (!rows.length) return { text: "There's no history for that record yet." };
      return { text: `${plural(rows.length, 'change')}: ${rows.map((r) => `${r.action.toLowerCase()} ${r.from_status ?? ''} → ${r.to_status ?? ''}`).join('; ')}.` };
    },
  ],
  'admin/test': [ADMIN, () => ({ results: [{ name: 'demo.ai', model: 'demo', ok: true, ms: 1, error: null }] })],
};

export function runMockAi<K extends AiTask>(d: Db, task: K, input: AiInput<K>): AiOutput<K> {
  const [roles, handler] = HANDLERS[task] as unknown as [Role[], Handler<K>];
  const user = requireRole(d, ...roles);
  if (usedToday(d, user.id) >= DEMO_DAILY_LIMIT) fail(429, 'AI_LIMIT', `You've used today's ${DEMO_DAILY_LIMIT} AI requests. They start again tomorrow.`);
  const result = handler(d, user, input);
  if (task !== 'admin/test') d.ai_usage.push({ id: nextId(d, 'ai_usage'), user_id: user.id, feature: task.replace('admin/', ''), created_at: clock.nowIso() });
  return result;
}

export function aiUsage(d: Db): AiUsage {
  if (currentUser(d).role !== 'ADMIN') forbidden();
  const days = Array.from({ length: 14 }, (_, i) => new Date(clock.now().getTime() - (13 - i) * 86_400_000).toISOString().slice(0, 10));
  const features = new Map<string, number>();
  for (const row of d.ai_usage) features.set(row.feature, (features.get(row.feature) ?? 0) + 1);
  return {
    enabled: true,
    daily_limit: DEMO_DAILY_LIMIT,
    providers: [{ name: 'demo.ai', model: 'demo' }],
    days: days.map((date) => ({ date, calls: d.ai_usage.filter((r) => r.created_at.startsWith(date)).length })),
    features: [...features].map(([feature, calls]) => ({ feature, calls })).sort((a, b) => b.calls - a.calls || a.feature.localeCompare(b.feature)),
  };
}
