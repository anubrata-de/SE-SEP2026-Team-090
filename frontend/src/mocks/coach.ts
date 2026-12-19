import type { CoachFit, CoachInput, CoachMentor, CoachResult, CoachTip } from '@/types';
import { availability, firstName, mentorProfileRow, tagById } from '@/mocks/core';
import type { Db, UserRow } from '@/mocks/db';
import { fieldsOf } from '@/mocks/semantics';
import words from './coach.json';

// Mirrors the backend's app/modules/requests/coach.py, where the rules are explained. coach.json is an identical
// copy of its word lists. The backend also judges fit by meaning with a local text model; the mock has no model,
// so it judges fit only from fields both sides mention, as the backend does when the model isn't downloaded.

const VAGUE_PHRASES: string[] = words.vague_phrases;
const EMPTY_TRIED = new Set<string>(words.empty_tried);
const QUESTION_WORDS = new Set<string>(words.question_words);

const SHORT_QUESTION_WORDS = 15;
const THIN_TRIED_WORDS = 6;
const MANY_QUESTIONS = 3;
const REPEAT_OVERLAP = 0.6;
const BETTER_MENTORS = 2;

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z0-9']+/g) ?? [];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A number or date, a named field, options being weighed, or a name or place mid-sentence. */
export function isSpecific(question: string): boolean {
  if (/\d/.test(question) || fieldsOf(question).size > 0) return true;
  if (/\b(or|vs|versus)\b/.test(question.toLowerCase())) return true;
  return /(?<![.?!]\s)(?<!^)\b[A-Z][a-zA-Z]+/.test(question.trim());
}

export function writingTips(question: string, tried: string, mentorFirstName: string): CoachTip[] {
  const tips: CoachTip[] = [];
  const qWords = wordsOf(question);
  const lower = question.toLowerCase();

  if (!question.includes('?') && !qWords.some((w) => QUESTION_WORDS.has(w))) {
    tips.push({ code: 'NO_QUESTION', message: `Ask one clear question, so ${mentorFirstName} knows exactly what to answer.` });
  }
  if ((question.match(/\?/g) ?? []).length > MANY_QUESTIONS) {
    tips.push({ code: 'TOO_MANY_QUESTIONS', message: "Pick the one or two questions that matter most. You can ask the rest once you're talking." });
  }
  const vague = VAGUE_PHRASES.some((phrase) => new RegExp(`\\b${escape(phrase)}\\b`).test(lower));
  if ((vague || qWords.length < SHORT_QUESTION_WORDS) && !isSpecific(question)) {
    tips.push({ code: 'VAGUE', message: "Add the details that matter: the options you're weighing, a role, country or course, or a deadline." });
  }

  const triedWords = wordsOf(tried);
  if (triedWords.length < THIN_TRIED_WORDS || EMPTY_TRIED.has(triedWords.join(' '))) {
    tips.push({
      code: 'TRIED_THIN',
      message: `Say what you've actually done so far: courses, applications, people you've asked. ${mentorFirstName} can then skip the basics.`,
    });
  } else if (qWords.length && overlap(new Set(qWords), new Set(triedWords)) >= REPEAT_OVERLAP) {
    tips.push({
      code: 'REPEATS_TRIED',
      message: "Your question repeats what you've tried. Use the first box for what you did and this one for what you want to know.",
    });
  }
  return tips;
}

function overlap(a: Set<string>, b: Set<string>): number {
  const union = new Set([...a, ...b]);
  return union.size ? [...a].filter((w) => b.has(w)).length / union.size : 0;
}

/** The fields their job title, experience and tags mention. Referral suggestions (referrals.ts) use it too. */
export function mentorFields(d: Db, mentorId: number): Set<string> {
  const p = mentorProfileRow(d, mentorId);
  const names = [p.current_role, p.experience, ...p.tag_ids.map((id) => tagById(d, id).name)];
  return new Set(names.flatMap((name) => [...fieldsOf(name)]));
}

const weakMessage = (first: string, role: string) => `This seems far from ${first}'s experience (${role}). Say why you chose ${first}, or ask someone closer.`;

function fitByFields(d: Db, draft: string, mentor: UserRow, others: UserRow[]): CoachFit | null {
  const wanted = fieldsOf(draft);
  if (!wanted.size) return null;
  const first = firstName(d, mentor.id);
  const role = mentorProfileRow(d, mentor.id).current_role;
  const shares = (id: number) => [...mentorFields(d, id)].some((field) => wanted.has(field));
  if (shares(mentor.id)) return { level: 'GOOD', message: `Good fit: this is close to ${first}'s experience (${role}).`, better: [] };
  const better: CoachMentor[] = others
    .filter((u) => availability(d, mentorProfileRow(d, u.id)) === 'OPEN' && shares(u.id))
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id - b.id)
    .slice(0, BETTER_MENTORS)
    .map((u) => ({ id: u.id, name: u.name, current_role: mentorProfileRow(d, u.id).current_role }));
  return { level: 'WEAK', message: weakMessage(first, role), better };
}

export function coach(d: Db, input: CoachInput, mentor: UserRow, others: UserRow[]): CoachResult {
  const first = firstName(d, mentor.id);
  const tips = writingTips(input.question, input.already_tried, first);
  const pathways = mentorProfileRow(d, mentor.id)
    .tag_ids.map((id) => tagById(d, id))
    .filter((t) => t.type === 'PATHWAY');
  const decision = input.decision_tag_id != null ? d.tags.find((t) => t.id === input.decision_tag_id) : undefined;
  if (decision?.type === 'PATHWAY' && pathways.length && !pathways.some((t) => t.id === decision.id)) {
    tips.push({
      code: 'PATHWAY_NOT_OFFERED',
      message: `${first} doesn't list ${decision.name} among the decisions they help with. Say why you chose ${first}.`,
    });
  }
  let draft = input.question.trim();
  if (wordsOf(draft).length < THIN_TRIED_WORDS) draft = [draft, input.already_tried.trim()].filter(Boolean).join(' ');
  const fit = wordsOf(draft).length >= THIN_TRIED_WORDS ? fitByFields(d, draft, mentor, others) : null;
  return { tips, fit };
}
