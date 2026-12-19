// Writes backend/mock_data/<table>.json from the frontend's demo data (src/mocks/seed.ts), so the
// real backend can start with the same people as mock mode. The folder is gitignored.
//
//   npm run export:mock-data          then `python -m app.seed` in backend/ to put it in PostgreSQL,
//                                     or USE_MOCK_DATA=true in backend/.env to run without PostgreSQL
//
// Every table is written except the rule settings, which start at the same defaults on both sides.

import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(frontend, '../backend/mock_data');

// Notification types the backend accepts (backend/app/modules/notifications/constants.py).
const NOTIFICATION_TYPES = new Set([
  'REQUEST_RECEIVED', 'REQUEST_ACCEPTED', 'REQUEST_DECLINED', 'REQUEST_EXPIRED', 'REQUEST_REMINDER',
  'SESSION_PROPOSED', 'SESSION_CONFIRMED', 'SESSION_DECLINED', 'SESSION_CANCELLED', 'FEEDBACK_OPEN',
  'MENTORSHIP_CHANGED', 'NEW_MESSAGE', 'ACCOUNT_VERIFIED', 'ACCOUNT_REJECTED', 'INACTIVITY_NUDGE',
]);

const vite = await createServer({
  root: frontend,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false },
});

try {
  const { createSeed } = await vite.ssrLoadModule('/src/mocks/seed.ts');
  const db = createSeed();
  const byId = new Map(db.users.map((u) => [u.id, u]));
  const adminId = db.users.find((u) => u.role === 'ADMIN')?.id ?? null;

  const tables = {
    users: [...db.users]
      .sort((a, b) => a.id - b.id)
      .map((u) => ({
        id: u.id,
        email: u.email,
        // The backend's dev sign-in (DEV_FAKE_GOOGLE) identifies an account as dev|<email>.
        google_sub: `dev|${u.email.toLowerCase()}`,
        name: u.name,
        avatar_url: u.avatar_url,
        role: u.role,
        account_status: u.account_status,
        verification_status: u.verification_status,
        rejection_reason: u.rejection_reason,
        verified_by_id: u.verified_at && u.role !== 'ADMIN' ? adminId : null,
        verified_at: u.verified_at,
        rejected_at: u.rejected_at,
        profile_edited_at: u.profile_edited_at,
        submitted_at: u.submitted_at,
        resubmitted: u.resubmitted,
        created_at: u.created_at,
      })),
    tags: db.tags.map((t) => ({ id: t.id, type: t.type, name: t.name, active: t.active })),
    student_profiles: db.student_profiles.map((p) => ({
      user_id: p.user_id,
      level: p.level,
      expected_graduation: p.expected_graduation,
      summary: p.summary,
      linkedin_url: p.linkedin_url ?? null,
      github_url: p.github_url ?? null,
      cv_url: p.cv_url ?? null,
      is_hidden: byId.get(p.user_id)?.hidden ?? false,
    })),
    mentor_profiles: db.mentor_profiles.map((p) => ({
      user_id: p.user_id,
      graduation_year: p.graduation_year,
      current_role: p.current_role,
      organisation: p.organisation,
      experience: p.experience,
      modes_offered: p.modes_offered,
      capacity: p.capacity,
      accepting_requests: p.accepting_requests,
      linkedin_url: p.linkedin_url ?? null,
      github_url: p.github_url ?? null,
      cv_url: p.cv_url ?? null,
      is_hidden: byId.get(p.user_id)?.hidden ?? false,
    })),
    career_steps: [...db.mentor_profiles, ...db.student_profiles]
      .flatMap((p) => p.career.map((step) => ({ user_id: p.user_id, ...step })))
      .map((step, i) => ({ id: i + 1, ...step })),
    profile_tags: [...db.student_profiles, ...db.mentor_profiles].flatMap((p) =>
      [...new Set(p.tag_ids)].map((tag_id) => ({ user_id: p.user_id, tag_id })),
    ),
    mentoring_requests: db.requests.map((r) => ({ ...r })),
    mentorships: db.mentorships.map((m) => ({ ...m })),
    messages: db.messages.map((m) => ({ ...m })),
    sessions: db.sessions.map(({ proposed_by, missed_by: _missedBy, ...s }) => ({ ...s, proposed_by_id: proposed_by })),
    // Who missed a MISSED session has its own table, so create_all adds it to an older database.
    session_misses: db.sessions
      .filter((s) => s.status === 'MISSED' && s.missed_by)
      .map((s) => ({ session_id: s.id, missed_by: s.missed_by })),
    feedback: db.feedback.map(({ given_by, ...f }) => ({ ...f, given_by_id: given_by })),
    reports: db.reports.map(({ resolved_by, ...r }) => ({ ...r, resolved_by_id: resolved_by })),
    blocks: db.blocks.map((b) => ({ ...b })),
    audit_log: db.audit.map((a) => ({ ...a })),
    sign_ins: db.sign_ins.map((s) => ({ ...s })),
    notifications: db.notifications
      .filter((n) => NOTIFICATION_TYPES.has(n.type))
      .map((n) => ({ ...n })),
  };

  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const [name, rows] of Object.entries(tables)) {
    writeFileSync(resolve(out, `${name}.json`), `${JSON.stringify(rows, null, 2)}\n`);
  }
  // The backend moves every date on by the days since then.
  writeFileSync(resolve(out, 'exported_at.json'), `${JSON.stringify(new Date().toISOString())}\n`);
  console.log(`Wrote ${out}:`);
  for (const [name, rows] of Object.entries(tables)) console.log(`  ${name}.json  ${rows.length} rows`);
} finally {
  await vite.close();
}
