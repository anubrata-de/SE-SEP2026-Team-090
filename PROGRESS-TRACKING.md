# Student progress tracking

This explains in detail the Progress Index proposed in Phase I-4 of `IMPROVEMENT-PLAN.md`: what each statistical method does, why it was chosen, and worked examples with real numbers. It is a proposal (D-20). The admin view is built, with some changes: see [What's built so far](#whats-built-so-far), and [docs/PROGRESS-INDEX.md](docs/PROGRESS-INDEX.md) for how it works today.

## Why replace the bands

Today `backend/app/modules/insights/bands.py` gives each student one of four bands, from two numbers:

| Band | Rule today |
|---|---|
| `NEW` | Fewer than 2 due sessions and no rating average |
| `LOW` ("Needs support") | Attendance under 75%, or mentors' average under 3.5 |
| `HIGH` | Attendance 90% or more, and an average of 4.5 or more (or 3+ due sessions with no average) |
| `STEADY` | Everything else |

Problems:

1. **Small numbers are taken at face value.** 2 of 2 sessions is 100% attendance, the same as 20 of 20. Then one missed session drops the student from `HIGH` to `LOW` (2 of 3 is 67%).
2. **Hard cut-offs.** 74% and 76% attendance land in different bands; 76% and 89% land in the same one.
3. **No direction.** A student who was active and has gone quiet for a month looks exactly like one who has been steady all along, until a session is actually marked missed.
4. **Two inputs only.** Taking part in other ways (feedback, messages, keeping sessions going) isn't counted.

The Progress Index keeps the same idea: judge from counts, explain every result. It uses methods built for small samples and for spotting change over time.

## What data it uses

Every input is a **count or a date**, never content. Messages are counted, not read.

| Input | Table | Already stored? |
|---|---|---|
| Sessions agreed, completed, missed, cancelled, with dates | `sessions` | Yes |
| Mentors' ratings of the student, per session | `feedback` | Yes |
| Feedback the student gave | `feedback` | Yes |
| Messages the student sent, per week | `messages` | Yes (count only) |
| Mentorships started, completed | `mentorships` | Yes |
| Sign-ins per week | `sign_ins` | Yes, but see the privacy note |

**Privacy:**

- **D-12** is kept: no message or note text is read or shown.
- **D-16** says admins see sign-ins as daily totals only, never per person. A per-student index built partly from sign-ins would show admins one person's sign-in activity. So **sign-ins are left out** of what admins and mentors see, unless the team agrees otherwise (open question 1).

## The methods

### 1. Wilson lower bound for attendance

**What it answers:** "How sure can we be that this student attends?"

Instead of the raw share completed ÷ due, it takes the lowest attendance rate that is still plausible given how many sessions we have seen (90% one-sided, z = 1.645). With few sessions the bound sits well below the raw share, and it rises towards it as evidence builds.

```
p = k / n          k = completed sessions, n = due sessions (completed + missed)
wilson_lb = (p + z²/2n − z·√(p(1−p)/n + z²/4n²)) / (1 + z²/n)
```

| Attended | Raw share | Wilson lower bound |
|---|---|---|
| 1 of 2 | 50% | 0.12 |
| 2 of 2 | 100% | 0.42 |
| 3 of 4 | 75% | 0.36 |
| 9 of 10 | 90% | 0.65 |
| 15 of 20 | 75% | 0.57 |
| 18 of 20 | 90% | 0.74 |

2 of 2 now ranks below 18 of 20, and one missed session moves the number a little rather than flipping a band. This removes the `MIN_EVIDENCE = 2` cut-off, because small samples are handled by the formula itself.

Used for **follow-through** too: feedback given ÷ completed sessions.

### 2. Bayesian average for ratings

**What it answers:** "What's this student's real rating, allowing for how few ratings we have?"

Each student starts with C imaginary ratings at the platform's mean, m. Their real ratings then pull the average away from m, and the more there are, the less the imaginary ones matter.

```
bayes = (C·m + sum of ratings) / (C + n)        C = 3 (matches D-07's 3-rating threshold), m = platform mean
```

With m = 4.2:

| Ratings | Raw average | Bayesian average |
|---|---|---|
| One 5 | 5.00 | 4.40 |
| Twenty, averaging 4.6 | 4.60 | 4.55 |
| Two 3s | 3.00 | 3.72 |
| Twelve, averaging 3.2 | 3.20 | 3.40 |

A single 5-star doesn't beat a long record of 4.6s. Two poor ratings raise a concern (3.72) without condemning the student, and a consistent run of poor ones (3.40) does fall below the 3.5 line. For the index it's scaled to 0–1 as (bayes − 1) / 4.

**Note:** D-07 hides individual ratings so students rate honestly. The index uses mentors' ratings of students. It never shows one rating, and the Bayesian average is only shown from 3 ratings, as averages are today.

### 3. EWMA of weekly activity

**What it answers:** "Is this student's engagement rising or falling right now?"

Activity is counted per week:

```
activity = 3 × sessions completed + 1 × messages sent (capped at 10) + 2 × feedback given
```

The exponentially weighted moving average weights recent weeks most:

```
ewma_this_week = α · activity_this_week + (1 − α) · ewma_last_week        α = 0.3
```

With α = 0.3, this week counts 30%, last week 21%, the week before 15%, and so on. It reacts within 2 to 3 weeks, but one odd week doesn't swing it.

- **Engagement component:** `min(1, ewma ÷ baseline)`, where the baseline is the larger of the student's own 8-week average and the platform median. A student who has always been light isn't punished for matching their usual level, and nobody scores high just for having a low baseline.
- **Trend arrow:** compares the EWMA now with 4 weeks ago. More than 15% up is ↑, more than 15% down is ↓, anything else is →.

### 4. Overdue session (Poisson)

**What it answers:** "Has this student gone unusually long without a session, for them?"

Sessions are treated as random events at a steady rate λ (a Poisson process). The chance of a gap of at least t days is then `e^(−λt)`. If that chance is under 5%, the gap is unusually long and the student is flagged.

λ is estimated from the student's own sessions, shrunk towards the platform's typical rhythm, so a student with one session isn't judged on that alone:

```
λ = (k + a) / (T + b)        k = sessions completed, T = days in an active mentorship
                             a = 2, b = 28: a prior of "2 sessions every 28 days" (one every 14 days)
flag when e^(−λ·t) < 0.05,   i.e. when t > ln(20) / λ ≈ 3 / λ
```

| Student | λ (per day) | Usual gap | Flagged after |
|---|---|---|---|
| 6 sessions in 84 days | 0.071 | 14 days | 42 days without a session |
| 1 session in 30 days | 0.052 | 19 days | 58 days |

The first student is flagged at day 42. The newer student, with less evidence, gets more room. Only students in an `ACTIVE` mentorship are checked, so a paused or finished mentorship never flags.

The existing D-08 rule (no activity for 30 days: nudge both) stays. This flag adapts to each student's own rhythm and goes to the mentor, not just a fixed timer.

### 5. CUSUM on weekly activity

**What it answers:** "Has activity dropped and *stayed* down?"

A cumulative sum adds up how far each week falls below the student's normal level, minus a little slack (k). Good weeks pay it back. It flags only when the total passes a limit (h), so one bad week isn't enough, but a run of below-normal weeks is.

```
S_this_week = max(0, S_last_week + (μ0 − activity_this_week − k))
μ0, σ = mean and standard deviation of the student's own 8-week baseline
k = 0.5σ, h = 4σ (the usual textbook values)
```

Example: a baseline of 5, 4, 6, 5, 5, 4, 6, 5 gives μ0 = 5.0, σ = 0.76, k = 0.38 and h = 3.02.

| Week | Activity | EWMA | CUSUM S | Flag |
|---|---|---|---|---|
| 8 | 5 | 5.08 | 0.00 | |
| 9 | 2 | 4.15 | 2.62 | One bad week: no flag |
| 10 | 5 | 4.41 | 2.24 | Back to normal pays some back |
| 11 | 3 | 3.99 | 3.87 | **Flag**: second low week in three |
| 12 | 2 | 3.39 | 6.49 | Still flagged |
| 14 | 1 | 2.38 | 12.73 | Still flagged |

A flag clears when S returns to 0. EWMA and CUSUM differ in purpose: EWMA *describes* the level and drives the trend arrow, while CUSUM *decides* when a decline is real.

## Putting it together

### Progress Index (0–100)

```
progress = 100 × (0.35 · attendance + 0.25 · rating + 0.25 · engagement + 0.15 · follow_through)
```

If a component has no data yet, it's left out and the remaining weights are scaled to add up to 1. With no data at all, the student shows as **New** and no number is given.

**Worked example.** A student with:

| Component | Data | Value |
|---|---|---|
| Attendance | 9 of 10 sessions | Wilson 0.65 |
| Rating | 5 ratings, averaging 4.6 | Bayesian 4.45 → 0.86 |
| Engagement | EWMA 2.95 against a baseline of 5 | 0.59 |
| Follow-through | Feedback on 7 of 9 completed sessions | Wilson 0.50 |

Progress = 100 × (0.35 × 0.65 + 0.25 × 0.86 + 0.25 × 0.59 + 0.15 × 0.50) = **67**, trend ↓, shown with reasons:

- "Attended 9 of 10 agreed sessions"
- "Mentors rate them 4.6 on average (5 ratings)"
- "Less active than usual over the last 3 weeks"
- "Gave feedback on 7 of 9 sessions"

**Bands for display.** For filtering and colour, the index maps to labels: 75 and over "Doing well", 50–74 "Steady", under 50 "Needs support". Any needs-help flag also shows "Needs support", whatever the number.

### Needs-help flags

Kept separate from the index, so a good score can't hide a problem. Each comes with its reason:

| Flag | Trigger |
|---|---|
| Overdue session | Poisson gap probability under 5% |
| Activity dropping | CUSUM over h |
| Attendance concern | Wilson lower bound under 0.5 from 4 or more due sessions |
| Rating concern | Bayesian rating under 3.5 |

## Who sees what

| Viewer | Sees |
|---|---|
| The student | Their own index, trend, reasons and flags, worded as things to work on |
| Their mentor | The index and flags for their own mentees only, through the student page they can already open |
| Admins | Every student's index, trend and flags on Insights (replacing the band column), and in the CSV export |

No one sees another person's messages, notes or sign-in times (D-12, D-16).

## How it's built

- **Computation:** `insights/progress.py`, a pure module like `bands.py` that holds every formula. It is easy to test by hand.
- **Weekly history:** the scheduled jobs (every 300 s) store one row per student per week in a new `student_progress` table: week, activity, EWMA, CUSUM S, index, flags. The trend and CUSUM need the history, and keeping it avoids rescanning every session on each page load.
- **API:**
  - The admin performance endpoint returns `progress`, `trend`, `flags` and `reasons` in place of `band`.
  - `GET /me/progress` for students.
  - `GET /students/{id}` adds them for the student's mentor.
- **Settings (D-09):** z, C, α, the activity weights, the baseline length, the Poisson prior and the 5% limit, k, h, the index weights and the display bands all become admin-editable rule settings.
- **Mock mode:** `frontend/src/mocks/` gets the same formulas. A shared test fixture checks that the mock and the backend give the same numbers for the seed data.

### Tests

- Every formula against the hand-computed values in this file.
- 2 of 2 ranks below 18 of 20, and one missed session changes the index by a few points, not a band.
- A single quiet week doesn't trip CUSUM, and a sustained drop does.
- A paused mentorship never raises an overdue flag.
- A student with no data shows "New" with no number.
- A mentor can't read the index of a student who isn't their mentee (404).

## What's built so far

**Built: the admin view.** Admin Insights → Performance → Students shows each student's index out of 100, band, trend and flags, with a short explanation above the table. Selecting a score shows how it was worked out, part by part, and the reasons. The CSV export includes the index and flags.

[docs/PROGRESS-INDEX.md](docs/PROGRESS-INDEX.md) explains the built version in full: every formula and constant, what each event changes, worked examples and known weaknesses. Where it differs from the proposal above, it's the one to go by.

- **Where:**
  - `backend/app/modules/insights/progress.py` holds the formulas.
  - `insights/service.py` gathers each student's counts.
  - `frontend/src/mocks/progress.ts` is the mock's copy.
- **Checks:**
  - The hand-worked numbers in this file are tests, for the methods that were built.
  - `frontend/tests/fixtures/progress-cases.json` holds cases that both the backend and the mock check.
  - 22 demo students each show one edge case, and a test checks them on every day of the week.

**What changed after the first version:**

1. **Only the mentor marks a session as held or missed.** Before, either side could, so a student could mark a session as held when it wasn't and then rate it. Students can give feedback only once the mentor has marked the session as held.
2. **The mentor says who missed it:** the student, the mentor, or both. A session only the mentor missed no longer counts against the student. Sessions marked before this was asked still do.
3. **Feedback follow-through is no longer a part of the index.** A student can only rate a session their mentor marked as held, so it mostly repeated attendance. Giving feedback still adds 2 points to a week's activity.
4. **Initiative is a new part:** the share of agreed sessions the student proposed, as the centre of the Wilson interval.
5. **The weights are now** attendance 36%, mentor rating 27%, engagement 27% and initiative 10%. They were 35, 25, 25 and 15 for follow-through.
6. **A student with no session due yet is "Not enough data".** On the demo data, a student who wrote every week but had never had a session scored 100 and topped the list. They now have no index at all until a session is due.
7. **The attendance flag is looser.** It used the Wilson lower bound under 0.5, which flagged 1 miss in 4, 5 or 6. It's now raised when the attendance part is under 0.60, from 4 due sessions. One miss is never flagged, and missing more than about a third is.
8. **A first session is overdue after 30 days.** The Poisson rate alone could never flag a student with no sessions. An active mentorship with none held and none booked now raises the overdue flag after 30 days.

**Other differences from the plan above:**

1. **The index uses the centre of the Wilson interval, not the lower bound.** With the lower bound, attendance passed 0.75 only after about 8 perfect sessions, so on the demo data nobody reached "High". The centre, `(p + z²/2n) / (1 + z²/n)`, still pulls short records towards a half (2 of 2 is 0.71, 18 of 20 is 0.85), so more sessions still count for more. The lower bound is no longer used.
2. **Too little evidence shows as "Not enough data".** A student gets a band from the index only with 4 or more due sessions, or with at least one and a usable rating or 4 weeks of activity. Before that, the student is "Not enough data", whatever the number. Flags apply at any time.
3. **The activity-drop flag clears once activity is back.** Normal weeks pay the CUSUM sum back only by the slack, so one bad patch kept a student flagged for months. The flag now also needs the latest week to be below their usual.
4. **Low activity is named.** When activity is under half their usual, "Little activity in recent weeks" is given as a reason, even without a flag.
5. **Worked out on every read, with no `student_progress` table.** Weekly history comes from the session, message and feedback timestamps. A finished mentorship's weeks stop when it ended, so a student who completed one doesn't look like they stopped.
6. **The index is as of today.** It uses all of a student's history, whatever period the page is set to.
7. **Too few ratings aren't used.** The rating part counts only once a student has `rating_min_count` ratings (D-07), so one rating can't be worked back out of the index.

**Not built yet:**

- The student's own view (`GET /me/progress`) and the mentor's view on the student page. Both wait for open questions 2 and 3.
- The settings (D-09). The values are constants in `insights/constants.py` for now.

**Seen on the demo data, for the team to decide:**

- **The overdue flag can't fire for a student with exactly 1 session**, however long the gap, because of the prior (2 sessions in 28 days).
- **Other students' activity and ratings move a student's index**, through the platform's median and mean. Adding the edge-case students lowered the index of several students already in the demo.

## Limits

- **It's a signal, not a verdict.** The index points mentors and admins to who might need a check-in. It doesn't grade students, and shouldn't be used for anything outside the platform.
- **The weights are judgement calls** (35/25/25/15 as proposed, 36/27/27/10 as built). The plan is to make them settings so the client can tune them. With a term of real data, they can be checked against outcomes such as completed mentorships.
- **Activity is partly outside our view.** Pairs who talk on WhatsApp or meet in person look quiet here. That's why it's the *student's own* baseline, and why flags go to the mentor, who knows the real situation.
- **Who missed a session is the mentor's word.** Sessions marked before mentors were asked don't say, so they count against the student.

## Open questions

1. Should sign-ins count towards engagement in what admins and mentors see? That needs D-16 changed. Recommended: no.
2. Should mentors see the index, or only the flags?
3. Should students see their own index, or only the reasons and tips? Showing a number can motivate some students and discourage others.
