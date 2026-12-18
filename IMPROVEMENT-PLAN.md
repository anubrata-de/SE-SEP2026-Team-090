# Improvement plan: smarter matching, progress tracking and karma

This plan covers three improvements to Mentor Connect:

1. Mentor suggestions in tiers, using more of what we know about each mentor.
2. Embedding-based matching and a few LLM features.
3. A statistical Progress Index for students, plus karma points and levels.

It is a proposal. Nothing here is built yet, and the decisions in [Decisions to confirm](#decisions-to-confirm) need the team's agreement first. The current build is described in `backend/plan.md` and `PRODUCT.md`. This file leaves both unchanged, and agreed decisions get copied into `PRODUCT.md` when they're built.

## Where we are

### Mentor suggestions

`GET /mentors/suggestions` returns up to 3 open mentors, ranked by weighted cosine similarity (`backend/app/modules/discovery/semantics.py`).

| Signal | Used today? |
|---|---|
| Student's tags: pathway (weight 3), domains (2), skills (1) | Yes |
| Mentor's tags | Yes |
| Mentor's current job title | Yes, as one extra domain, and only when it raises the score |
| Related terms ("Data science" and "AI engineer") | Yes, from the hand-written `related_fields.json` (about 12 fields, 0.8 within a field) |
| Mentor's past roles and studies (`career_steps`) | No |
| Mentor's `experience` text, student's `summary` | No |
| The request's question and "what I've already tried" | No |
| Outcomes: ratings, acceptance, mentorships completed | No |

Gaps:

- **Keywords only.** A term that isn't in `related_fields.json` scores 0, even when the meaning is close.
- **Only the current role counts.** A mentor who was a data analyst for four years and is now a product manager isn't matched with a student interested in analytics.
- **One flat list.** There are no tiers, and nothing explains why a suggestion is weaker than another.
- **Search ranks differently.** "Best match" on Find a mentor sorts by the plain shared-tag count (`discovery/service.py`, `match()`), not by the similarity the suggestions use.

### Judging students

`insights/bands.py` gives each student one band: `HIGH`, `STEADY`, `LOW` ("Needs support") or `NEW`. It uses only two facts:

- **Attendance:** completed ÷ (completed + missed), judged only from 2 due sessions (`MIN_EVIDENCE`). Good is 90% or more, low is under 75%.
- **Mentors' average rating:** good is 4.5 or more, low is under 3.5.

Gaps:

- **Small numbers swing the band.** 2 of 2 sessions counts as 100% attendance, the same as 20 of 20.
- **No trend.** A student whose activity is falling looks the same as one whose activity is steady.
- **Only admins see it**, and the student gets nothing back for taking part.

### Data available

The demo data has 60 students, 30 mentors, 39 requests, 19 mentorships, 29 sessions, 33 ratings and 39 career steps. That is too little to **train** a model: it would learn the demo data, not how students choose mentors. The plan therefore uses:

- fixed formulas and classical statistics, which work from the first session;
- pre-trained text embeddings, which need no training;
- collaborative filtering only behind a minimum-data switch.

### Constraints

- **D-12:** admins see counts and statuses, never message or note content. No feature may show content to admins, directly or through a summary.
- **D-09:** every number is an admin-editable setting (`rule_settings`), not a constant.
- **Explainable:** every score shown comes with plain-language reasons, as suggestions and bands do today.
- **Mock mode:** the frontend's in-browser mock (`frontend/src/mocks/`) must keep working. Where it can't copy a feature, such as a text-embedding model, it falls back and the difference is documented in `frontend/src/mocks/README.md`.
- **Localhost only** for now, with about 1 GB of free disk on the main development machine.

## Phase I-1: Tiered suggestions

No new dependencies. Pure Python and SQL.

### Career history counts

Every `career_steps` row of kind `WORK` adds its title as a term, weighted by how recent it is:

```
recency(step) = 1                                  while end_year is null (current)
              = 0.5 ^ ((this_year - end_year) / 4) otherwise   (half the weight every 4 years)
```

`STUDY` steps add their title too (for example "MS Data Science"), at half that weight. A term counts only when it raises the score, as the current role already does, so a long unrelated career never lowers a mentor's match.

### Outcome term

Ratings are shrunk towards the platform mean so that one 5-star review doesn't outrank twenty 4.6s:

```
bayes_rating = (C * m + sum_of_ratings) / (C + n)
    m = platform mean rating, n = this mentor's ratings, C = 3 (matches D-07's 3-rating threshold)
outcome = 0.7 * (bayes_rating - 1) / 4  +  0.3 * reply_rate      (reply_rate = 0.5 when unknown)
```

### Combined score and tiers

```
match = 0.75 * tag_similarity  +  0.25 * outcome        (both between 0 and 1)
```

`tag_similarity` is the current weighted cosine, now with career history. Phase I-2 adds text similarity.

| Tier | Shown as | Rule |
|---|---|---|
| 1 | "Strong match" | Shares the student's pathway, and `match` ≥ 0.55 |
| 2 | "Related field" | `match` ≥ 0.30 and at least one related pair or career term, without qualifying for tier 1 |
| 3 | "Students like you chose" | Phase I-2b. Hidden until there is enough data |

- **Response:** `GET /mentors/suggestions` returns up to 3 mentors per tier, each with `tier`, `score` and `reasons`. Reasons add lines such as "Was a data analyst (2019 to 2023)".
- **Search:** Find a mentor's "Best match" sort uses the same `match` score, so the two pages agree.
- **Settings (D-09):** tier thresholds, the 0.75/0.25 split, C and the career half-life become rule settings.
- **Tests:**
  - A mentor whose only link is a past role lands in tier 2, with that reason.
  - A mentor with one 5-star rating doesn't outrank one with many 4.6s.
  - A long unrelated career never lowers a score.
  - The mock gives the same tiers as the backend for the seed data. This is a shared-fixture test, as `related_fields.json` already has.

## Phase I-2: Embedding-based matching

### Text similarity (tier 2)

Each mentor's `current_role`, `experience` and career-step titles and summaries become one text. Each student's `summary`, tag names and, while they write a request, their question become another. A pre-trained sentence-embedding model turns each text into a vector, and the cosine of two vectors measures how close the texts are in meaning.

```
match = 0.55 * tag_similarity  +  0.25 * text_similarity  +  0.20 * outcome
```

- **Model:**
  - **Preferred:** a small model run locally through ONNX Runtime, for example a MiniLM-sized model with 384 dimensions (about 100 MB in total). Text never leaves the server.
  - **Alternative:** an embeddings API. That avoids the download but sends profile text to an outside provider (see D-21).
- **Storage:** a `profile_embeddings` table with `user_id`, `source` (`MENTOR_PROFILE` or `STUDENT_PROFILE`), `text_hash` and `vector` (`float8[]`). A row is recomputed only when its text changes, detected through the hash. At this size the cosine is computed in Python, so pgvector isn't needed.
- **Reasons:** an embedding can't explain itself. The reason shown names the closest phrase pair, for example "Your interest in recommendation systems and their work on personalisation".
- **Mock mode:** no model in the browser. Text similarity counts as 0, so the mock uses the I-1 formula.
- **Switch:** the `EMBEDDINGS_ENABLED` setting. Off means the I-1 formula, so the feature can be turned off without a deploy.

### I-2b: Collaborative filtering (tier 3)

"Students with profiles like yours requested and rated these mentors highly." This uses item-to-item cosine over a student × mentor matrix: 1 for requested, 2 for accepted, 3 for a mentorship rated 4 or more.

The tier stays hidden until there are at least 200 accepted requests and 30 students with a rated mentorship (both are settings). Below that it would only repeat a few popular mentors.

## Phase I-3: LLM features

These are server-side only, off by default (`AI_FEATURES_ENABLED=false`), and need a provider and API key in `backend/.env`. Each call is made when the user asks for it, and prompts and replies aren't stored. Tests use a fake provider.

| Feature | Who sees it | Input | Fits D-12? | Order |
|---|---|---|---|---|
| **Request coach.** Before sending, the student gets up to 3 suggestions: is the question specific, does it say what was tried, does it fit this mentor? It never blocks sending | The student | Their own draft and the mentor's public card | Yes | First |
| **Admin insights summary.** A short weekly paragraph, such as "Requests are up 20%; Data science demand is unmet for 3 weeks" | Admins | Counts and rates already on the Insights page, never content | Yes | Second |
| **Session recap.** A summary of the session's shared notes, with action items | The two participants only | The session's shared notes | Only if admins can never see it | Last, or skip |

- **Endpoints:**
  - `POST /requests/coach` with `{mentor_id, question, already_tried}` returns `{suggestions: [...]}` and saves nothing.
  - `GET /admin/insights/summary?period=`.
- **Limits:** 10 coach calls per student per day, and the summary is cached per period for a day.
- **Mock mode:** the coach uses fixed rules (length, whether "what I've tried" is filled in, a tag mentioned in the question). The summary is built from a template.

## Phase I-4: Progress Index

**Status:** the admin view is built. See "What's built so far" in `PROGRESS-TRACKING.md`.

This replaces `bands.py`'s fixed thresholds with classical statistics that handle small numbers and show trends. It's for mentors (their own mentees) and admins.

### Components

| Component | Method | Why |
|---|---|---|
| **Attendance** | Wilson score lower bound of completed ÷ due sessions, z = 1.645 | 2 of 2 gives about 0.42, 18 of 20 gives about 0.74: more evidence, more trust |
| **Mentors' rating** | Bayesian average as in I-1, scaled to 0–1 | No hard "at least 2" cut-off |
| **Engagement** | EWMA (α = 0.3) of weekly activity: sessions, messages sent, feedback given, sign-ins (counts only), compared with the student's own 8-week baseline | Rising or falling, not only a level |
| **Follow-through** | Share of completed sessions the student gave feedback on, Wilson lower bound | Rewards closing the loop |

Formulas:

```
wilson_lb(k, n) = (p + z²/2n - z * sqrt(p(1-p)/n + z²/4n²)) / (1 + z²/n),   p = k/n
ewma_t          = α * x_t + (1 - α) * ewma_(t-1)
progress        = 100 * (0.35 * attendance + 0.25 * rating + 0.25 * engagement + 0.15 * follow_through)
```

A component without data is left out and the other weights are scaled up. With no data at all the student is shown as "New" and gets no number.

### Needs-help signals

These are separate from the index. Any one of them flags the student, with its reason:

- **Overdue session.** A student's sessions are treated as a Poisson process with rate λ (sessions per active day, shrunk towards the platform rate). The student is flagged when the time since their last session, t, is long enough that `exp(-λ * t) < 0.05`, so the gap is unusually long *for them*.
- **Sustained drop (CUSUM).** On weekly engagement: `S_t = max(0, S_(t-1) + (μ0 - x_t - k))`, flagged when `S_t > h`, with k = 0.5σ and h = 4σ of their own baseline. It catches a steady decline rather than one quiet week.
- **Low attendance or rating:** Wilson lower bound below 0.5, or Bayesian rating below 3.5.

### Where it shows

- **Admin Insights:** the index, a trend arrow and the reasons replace the band column. CSV export adds the components.
- **Mentors:** the student page shows the index and flags for their own mentees only.
- **Students:** see their own index and its reasons, as something to work on.
- **Storage:** computed by the scheduled jobs every 300 s into a `student_progress` table (one row per student per week) to keep the trend history. No content is stored, only counts and scores.
- **Settings (D-09):** every weight, z, α, k, h and the 0.05 limit.
- **Tests:** check each formula on hand-computed values; that a single quiet week doesn't trip CUSUM but four do; and that a student with no data shows "New".

## Phase I-5: Karma points and levels

Karma rewards taking part, for the student's own motivation, in the style of reviewer levels on food apps. It is kept apart from the Progress Index, so points can't hide a student who needs help.

### Points

| Event | Points | Counted when |
|---|---|---|
| Profile complete (pathway, domain, summary) | +20 | Once |
| Request sent with a question that passes the D-06 checks | +5 | Up to 3 a week |
| Session attended | +15 | The session is marked completed (both sides agreed it, D-13) |
| Feedback given after a session | +5 | Within the D-07 window |
| Rated 4 or more by the mentor | +10 | Per session |
| Mentorship completed | +40 | Once per mentorship |
| Streak: 3 agreed sessions in a row with no miss | +20 | Each time |
| Session missed | −15 | Marked missed |
| Session cancelled less than 24 h before | −5 | Per session |

- **Anti-gaming:** points come only from events the other person confirmed or from system events. There's a daily cap of 50 points, and nothing is earned for logging in or messaging.
- **Levels:** from points earned in the last 180 days, so a term's work counts most. Bronze is 0, Silver 100, Gold 250, Platinum 500. Badges such as "First session", "Feedback hero" and "Finisher" are kept for good.
- **Storage:** an append-only `karma_events` table (`user_id`, `event`, `points`, `source_type`, `source_id`, `created_at`), with a unique `(event, source_type, source_id)` so an event is never counted twice. Like the audit log, a trigger refuses UPDATE and DELETE. The total is a sum, so every point can be explained.
- **UI:** a level badge and progress bar on the student dashboard, and a "How you earned it" list.
- **Visibility:** see D-23. No public leaderboard.
- **Settings (D-09):** every point value, the cap, the window and the level limits.
- **Tests:** an event counted twice gives points once; the cap holds; the 180-day window drops old points; only the student (and admins, as counts) can read them.

## Order and size

| Phase | Depends on | New dependencies | Rough size |
|---|---|---|---|
| I-1 Tiered suggestions | None | None | Small |
| I-4 Progress Index | None | None | Medium |
| I-5 Karma | None. Shares events with I-4 | None | Medium |
| I-2 Embeddings | I-1 | ONNX Runtime and a model, or an API | Medium |
| I-2b Collaborative tier | I-1, enough data | None | Small, switched off at first |
| I-3 LLM features | D-21, D-22 | Provider SDK | Medium |

Each phase is its own branch and PR, with backend tests, the mock updated to match, regenerated `openapi.yaml`, and `backend/README.md` and both `ARCHITECTURE.md` files updated.

## Decisions to confirm

These are proposed and not yet agreed. Once agreed, each is copied into `PRODUCT.md`'s decision log.

| ID | Decision | Why | Rejected | Status |
|---|---|---|---|---|
| D-19 | Suggestions come in tiers ("Strong match", "Related field", later "Students like you chose") and count mentors' past roles, weighted by how recent they are, plus a Bayesian-averaged rating | Past roles say a lot about who can help; tiers explain why a match is weaker | One flat list; current role only | Proposed |
| D-20 | Students get a Progress Index (Wilson bounds, Bayesian ratings, EWMA trend) and needs-help flags (overdue session, CUSUM drop), replacing the four bands | Fair with few sessions and shows trends. Every input is a count, never content (D-12) | Keeping fixed thresholds; a trained model (too little data) | Proposed |
| D-21 | Profile and request text is turned into embeddings **locally** only, unless the team agrees an outside provider may receive it | Students' text stays on our server | Any provider by default | Proposed. **Open:** local only, or an outside provider allowed? |
| D-22 | LLM features are off by default, per-use and never stored. Admins only ever get summaries of counts (D-12). The session recap waits for its own decision | Useful help without weakening D-12 | Summaries of messages for admins | Proposed. **Open:** which provider, and is the session recap wanted? |
| D-23 | Karma is shown to the student and, as counts, to admins. Mentors don't see it and there's no public leaderboard | If mentors see karma it could decide whose requests they accept, and leaderboards pressure students | Shown to mentors; public leaderboard | Proposed. **Open:** may mentors see a student's level? |
