import type { ReferralSuggestion, Tag } from '@/types';
import { mentorFields } from '@/mocks/coach';
import { availability, isBlockedPair, isDiscoverableMentor, mentorProfileRow, relationship, tagById } from '@/mocks/core';
import type { Db, RequestRow } from '@/mocks/db';
import { fieldsOf, relatedReason, similarity } from '@/mocks/semantics';

// Mirrors the backend's app/modules/requests/referrals.py, where the rules are explained. The backend ranks by
// the question's meaning with a local text model; the mock has no model, so tags and the fields the question
// names decide, as they do in the backend when the model isn't downloaded.

const REFERRAL_LIMIT = 3;
const REFERRAL_REASONS_LIMIT = 3;

function tagReasons(decision: Tag, wanted: Tag[], theirs: Set<number>): string[] {
  const shared = wanted
    .filter((t) => theirs.has(t.id) && t.id !== decision.id)
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  const reasons = theirs.has(decision.id) ? [`Helps with ${decision.name}`] : [];
  for (const [type, label] of [
    ['DOMAIN', 'Shared interest'],
    ['SKILL', 'Shared skill'],
  ] as const) {
    const names = shared.filter((t) => t.type === type).map((t) => t.name);
    if (names.length) reasons.push(`${label}${names.length > 1 ? 's' : ''}: ${names.join(', ')}`);
  }
  return reasons;
}

/** Up to 3 mentors the student could ask now, for the kind of help they asked for, best match first. */
export function suggestReferrals(d: Db, r: RequestRow): ReferralSuggestion[] {
  const decision = tagById(d, r.decision_tag_id);
  const mine = d.student_profiles.find((p) => p.user_id === r.student_id)?.tag_ids ?? [];
  const wanted = [decision, ...d.tags.filter((t) => t.active && t.type !== 'PATHWAY' && mine.includes(t.id))];
  const named = fieldsOf(r.question);

  return d.users
    .filter(isDiscoverableMentor)
    .filter((u) => u.id !== r.mentor_id && !relationship(d, r.student_id, u.id) && !isBlockedPair(d, r.student_id, u.id))
    .flatMap((user) => {
      const p = mentorProfileRow(d, user.id);
      if (availability(d, p) !== 'OPEN' || (p.modes_offered !== 'BOTH' && p.modes_offered !== r.mode)) return [];
      const theirs = d.tags.filter((t) => t.active && p.tag_ids.includes(t.id));
      const { rank, related } = similarity(wanted, theirs, p.current_role);
      const inField = [...mentorFields(d, user.id)].some((field) => named.has(field));
      const reasons = [
        ...(inField ? ['Works in a field the question mentions'] : []),
        ...tagReasons(decision, wanted, new Set(theirs.map((t) => t.id))),
        ...related.map(relatedReason),
      ];
      if (!reasons.length) return [];
      const tags = Math.sqrt(rank);
      return [{ user, p, tags, score: ((inField ? 1 : 0) + tags) / 2, reasons }];
    })
    .sort(
      (a, b) => b.score - a.score || b.tags - a.tags || a.user.name.toLowerCase().localeCompare(b.user.name.toLowerCase()) || a.user.id - b.user.id,
    )
    .slice(0, REFERRAL_LIMIT)
    .map(({ user, p, reasons }) => ({
      id: user.id,
      name: user.name,
      current_role: p.current_role,
      organisation: p.organisation,
      reasons: reasons.slice(0, REFERRAL_REASONS_LIMIT),
    }));
}
