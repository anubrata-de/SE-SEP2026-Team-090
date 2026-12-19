# The Progress Index

The Progress Index is a number from 0 to 100 that tells admins how a student's mentoring is going, with a band, a
trend and flags for students who may need help. This page explains what goes into it, every formula with worked
numbers, and how each thing a student or mentor does changes the result.

It describes what the code does today. [PROGRESS-TRACKING.md](../PROGRESS-TRACKING.md) has the original proposal
and the reasons each method was chosen.

**Contents:** [In short](#in-short) · [What goes in](#what-goes-in) · [What each event changes](#what-each-event-changes) ·
[The four parts](#the-four-parts) · [The index](#the-index) · [Trend](#the-trend) · [Flags](#the-flags) ·
[Bands](#the-band) · [Worked examples](#worked-examples) · [What moves the index](#what-moves-the-index) ·
[Edge cases in the demo](#edge-cases-you-can-see-in-the-demo) · [Known weaknesses](#known-weaknesses) ·
[All the constants](#all-the-constants) · [Where the code is](#where-the-code-is)

## In short

```mermaid
flowchart LR
  S[Agreed sessions] --> A[Attendance 36%]
  S --> I[Initiative 10%]
  R[Mentors' ratings] --> B[Mentor rating 27%]
  S --> W[Weekly activity]
  M[Messages sent, counted] --> W
  F[Feedback given] --> W
  W --> E[Engagement 27%]
  A --> X[Index 0 to 100]
  B --> X
  E --> X
  I --> X
  W --> T[Trend]
  S --> G[Flags]
  W --> G
  R --> G
  X --> Band
  G --> Band
```

1. **Count.** For each student, count sessions, ratings, messages and feedback. Nothing anyone wrote is read.
2. **Score four parts**, each from 0 to 1: attendance, mentor rating, engagement and initiative.
3. **Combine** them by weight into the index. A part with no data is left out.
4. **Check four flags** separately: overdue session, activity dropping, low attendance, low mentor rating.
5. **Pick a band.** Any flag means "Needs support". Otherwise the index decides, once there's enough to go on.

Only admins see it, on **Insights → Who's doing well, and who needs support → Students**, and in the CSV export.
It's worked out each time the page is opened, from all of the student's history. The period chosen at the top of the
page doesn't change the index, though it does change some columns next to it (see
[the columns](#the-columns-next-to-it)).

## What goes in

| Data | Counted as | Used for |
|---|---|---|
| Session the mentor marked as **held** | Completed, due, agreed | Attendance, initiative, activity, overdue flag |
| Session marked **missed by the student**, or **by both** | Missed, due, agreed | Attendance, initiative |
| Session marked **missed by the mentor** | Agreed only | Initiative |
| Session marked missed before we asked who missed it | The same as missed by the student | Attendance, initiative |
| Session agreed, then **cancelled** | Agreed only | Initiative |
| Session agreed, its time passed, **not marked yet** | Agreed only | Initiative |
| Session agreed and **still to come** | Agreed only | Initiative; also clears the overdue flag |
| Session proposed but never agreed, or declined | Nothing | |
| Mentor's rating of the student, 1 to 5 | A rating | Mentor rating |
| Student's feedback on a session | One piece of feedback | Activity |
| Message the student sent | One message, never read | Activity |
| Mentorship start and end dates, and status | Which weeks count | Activity, overdue flag |

**Not used:**

- **What anyone wrote:** messages, notes, agendas and feedback comments (D-12).
- **Sign-ins.** Admins only see those as daily totals (D-16).
- **The rating a student gives.** That they gave feedback counts; whether they gave 1 or 5 doesn't.

**Who decides whether a session happened?** Only the mentor can mark a session as held or missed, and when it was
missed they say who missed it. Students can give feedback only on a session marked as held, so nobody can skip a
session and still rate it. That's also why feedback isn't a part of its own: it would mostly repeat attendance.

## What each event changes

| What happens | Attendance | Mentor rating | Engagement and trend | Initiative | Flags |
|---|---|---|---|---|---|
| A session is agreed | – | – | – | ↑ if the student proposed it, ↓ if the mentor did | Clears *overdue* until it's due |
| Mentor marks it held | ↑ | – | +3 that week | – | Restarts the *overdue* clock |
| Marked missed by the student or both | ↓ | – | – | – | Can raise *low attendance* |
| Marked missed by the mentor | – | – | – | – | – |
| Mentor rates the student | – | ↑ or ↓, from the 3rd rating | – | – | Can raise *low mentor rating* |
| Student gives feedback | – | – | +2 that week | – | – |
| Student sends a message | – | – | +1 that week, up to 10 | – | – |
| A quiet week goes by | – | – | ↓ | – | Several in a row can raise *activity dropping* |
| Mentorship paused | – | – | Weeks still count | – | *Overdue* and *activity dropping* are off |
| Mentorship finished | – | – | Weeks stop counting | – | *Overdue* and *activity dropping* are off |

The last two rows assume it was the student's only active mentorship.

## The four parts

### Attendance (36%)

**Question:** how reliably does this student turn up?

A plain percentage treats 1 of 1 the same as 20 of 20. So we use the **centre of the Wilson interval**, which pulls
short records towards a half:

```
k = sessions held      n = sessions due = held + missed by the student or both      z = 1.645
p = k / n

attendance = (p + z²/2n) / (1 + z²/n)
```

It's the same as adding about 2.7 imaginary sessions (z² = 2.706), half of them attended. With many real sessions
those hardly matter.

| Held | Plain share | Attendance part |
|---|---|---|
| 1 of 1 | 100% | 0.64 |
| 2 of 2 | 100% | 0.71 |
| 4 of 4 | 100% | 0.80 |
| 10 of 10 | 100% | 0.89 |
| 18 of 20 | 90% | 0.85 |
| 8 of 10 | 80% | 0.74 |
| 1 of 2 | 50% | 0.50 |

**By hand, 4 of 4:** (1 + 2.706/8) / (1 + 2.706/4) = 1.338 / 1.677 = **0.80**.

With no due sessions there's no attendance part.

### Mentor rating (27%)

**Question:** how do mentors rate this student, allowing for how few ratings there are?

We use a **Bayesian average**. Every student starts with 3 imaginary ratings at the platform's average, and real
ratings then pull the result away from it.

```
m = the average of every rating mentors have given any student (4.0 before there are any)
n = this student's number of ratings

bayes  = (3 × m + sum of their ratings) / (3 + n)
rating = (bayes − 1) / 4                              turns 1–5 into 0–1
```

With a platform average of 4.2:

| Ratings | Plain average | Bayesian average | Rating part |
|---|---|---|---|
| 5, 5, 5 | 5.0 | 4.60 | 0.90 |
| 4, 4, 5 | 4.3 | 4.27 | 0.82 |
| 3, 3, 3 | 3.0 | 3.60 | 0.65 |
| 2, 3, 2, 3 | 2.5 | 3.23 | 0.56 |

**By hand, 5, 5, 5:** (3 × 4.2 + 15) / 6 = 27.6 / 6 = 4.60, and (4.60 − 1) / 4 = **0.90**.

**It needs 3 ratings** (the `rating_min_count` setting, D-07). With fewer, the part is left out and the reason reads
"2 mentor ratings so far, too few to count". Otherwise an admin could work a single private rating back out of the
index.

### Engagement (27%)

**Question:** is the student as active lately as they usually are?

**Step 1: score each week.**

```
activity = 3 × sessions held + 1 × messages sent (10 at most) + 2 × feedback given
```

| A week with | Activity |
|---|---|
| 1 session and 2 messages | 3 + 2 = 5 |
| 2 sessions, 14 messages, 1 feedback | 6 + 10 + 2 = 18 |
| Nothing | 0 |

- Weeks run Monday to Sunday in India time. This week isn't counted until it's over.
- Counting starts in the week their first mentorship began.
- It stops in the week their last mentorship ended, so a student who finished doesn't look like they went quiet.
- A session counts in the week it was scheduled for.

**Step 2: smooth the weeks.** An exponentially weighted moving average (EWMA) gives recent weeks the most say:

```
smoothed this week = 0.3 × activity this week + 0.7 × smoothed last week
```

This week counts for 30%, last week 21%, the one before 15%. The first week starts the average at its own value.

**Step 3: compare with their usual.**

```
usual      = the average of their first 8 weeks (all of them, if there are fewer)
expected   = the larger of: usual, and the platform's median "usual"
engagement = smoothed latest week / expected, and never more than 1
```

The platform's median is there so that a student who was never active doesn't score full marks for staying that way.

**By hand:** weeks of 5, 4, 6, 5, 5, 4, 6, 5 give a usual of 5.0. Then come weeks of 2, 5, 3, 2, and the smoothed
value ends at 3.39. If the platform's median is below 5, engagement is 3.39 / 5.0 = **0.68**.

It's judged from **4 complete weeks**. Before that the part is left out. Under 0.5, "Little activity in recent
weeks" appears among the reasons.

### Initiative (10%)

**Question:** does the student propose sessions, or wait to be asked?

It's the same Wilson centre, over every session both sides agreed to:

```
initiative = Wilson centre of (agreed sessions the student proposed, all agreed sessions)
```

| Student proposed | Initiative part |
|---|---|
| 4 of 4 | 0.80 |
| 2 of 4 | 0.50 |
| 0 of 4 | 0.20 |

The weight is small on purpose. Letting a mentor do the scheduling isn't a problem in itself. With the rest of the
record the same, proposing all of 4 sessions rather than none is worth 6 points, or 8 with no rating part.

## The index

```
index = 100 × (0.36 × attendance + 0.27 × rating + 0.27 × engagement + 0.10 × initiative)
```

It's rounded to a whole number, with halves going up.

**When a part is missing**, it's left out and the rest are scaled up to make 100% again, so no data isn't treated
as a zero:

```
index = 100 × (sum of weight × part, over the parts there are) / (sum of those weights)
```

For a student with no usable rating, the weights become 0.36, 0.27 and 0.10 out of 0.73: 49% attendance, 37%
engagement and 14% initiative.

**With no session due yet, there's no index**, and the page says "No score yet". The only thing to go on would be
activity, and a student who wrote every week without ever meeting their mentor would score 100.

## The trend

The trend compares the smoothed activity now with the smoothed activity 4 weeks ago:

| Change | Shown as |
|---|---|
| More than 15% up | More active than a month ago |
| Within 15% | About as active as a month ago |
| More than 15% down | Less active than a month ago |

It needs 5 complete weeks. If activity was 0 four weeks ago, any activity now is "up". The trend is information
only: it doesn't change the index or the band. It's among the facts when you select a score, and in a column that starts
hidden.

## The flags

Flags are checked separately from the index, so a good score can't hide a problem. **Any one flag puts the student
in "Needs support"**, whatever the number. Select their score on the page to read the reason behind each flag.

### Overdue session

**Question:** has it been unusually long since the last session, *for this student*?

Sessions are treated as arriving at random at a steady rate (a Poisson process). We estimate that rate and ask how
likely a gap this long would be.

```
k = sessions held in their ACTIVE mentorships      T = days since the earliest of those began
t = days since the last of those sessions, or since that start if there are none

rate   λ = (k + 2) / (T + 28)       starts from a typical 2 sessions in 28 days
chance   = e^(−λ × t)
flag when the chance is under 5%, which is when t is more than about 3 / λ
```

T includes the gap itself, so the rate falls as the silence goes on:

| Sessions held | Last one on day | Flagged after a gap of |
|---|---|---|
| 6 | 35 | 38 days |
| 6 | 70 | 59 days |
| 4 | 28 | 56 days |
| 2 | 14 | 126 days |

**By hand, 6 sessions in 91 days, the last 56 days ago:** λ = 8 / 119 = 0.0672. The chance is e^(−0.0672 × 56) =
0.023, so it's flagged.

**With 0 or 1 sessions held** there's no rhythm to go by, and the assumed 2 sessions in 28 days would never flag anyone,
however long the wait. So the flag is raised after **30 days** instead:

| Sessions held | Counted from | Reason shown |
|---|---|---|
| 0 | The start of the mentorship | "No session held yet, 35 days after their mentorship began" |
| 1 | That session | "No second session held yet, 35 days after the first" |

A session the mentor missed, or hasn't marked yet, wasn't held, so the wait goes on.

The flag is never raised when the student has no active mentorship, or already has a session booked.

### Activity dropping

**Question:** has activity fallen *and stayed down*?

We use a **CUSUM**, a running total of how far each week falls short of their usual:

```
μ, σ  = average and standard deviation of their first 8 weeks (σ is at least 0.5)

total this week = total last week + (μ − activity this week) − 0.5σ       never below 0
limit           = 4σ

flag when the total is over the limit, and the latest week was below their usual
```

The 0.5σ means slightly quiet weeks don't add up. The last condition clears the flag as soon as they're back to
normal.

**By hand:** weeks of 5, 4, 6, 5, 5, 4, 6, 5 give μ = 5.0 and σ = 0.76, so the limit is 3.02.

| Week | Activity | Total | |
|---|---|---|---|
| 9 | 2 | 2.62 | One bad week: no flag |
| 10 | 5 | 2.24 | Back to normal |
| 11 | 3 | 3.87 | **Flag** |
| 12 | 2 | 6.49 | Still flagged |

It needs at least 9 complete weeks, and an active mentorship.

### Low attendance

**Question:** are they missing too many of their agreed sessions?

```
flag when there are 4 or more due sessions and the attendance part is under 0.60
```

This is the same attendance part as in the index, so short records get the benefit of the doubt. **One missed session
is never flagged.** It takes missing more than about a third:

| Missed by the student | Flagged with | Not flagged from |
|---|---|---|
| 1 | Never | – |
| 2 | 2 of 4, 3 of 5 held | 4 of 6 held |
| 3 | 1 of 4 up to 5 of 8 held | 6 of 9 held |
| 4 | 0 of 4 up to 6 of 10 held | 7 of 11 held |

**By hand, 3 of 5:** (0.6 + 2.706/10) / (1 + 2.706/5) = 0.871 / 1.541 = 0.565, so it's flagged. 4 of 6 gives 0.615,
so it isn't.

### Low mentor rating

Raised when the Bayesian average is **under 3.5**, from 3 ratings. With a platform average of about 4.1, three 3s
give 3.54 and aren't flagged, and four 3s give 3.46 and are.

## The band

Checked in this order:

| Check | Band on the page | In the API |
|---|---|---|
| Any flag | Needs support | `LOW` |
| No index, or not enough to judge | Not enough data | `NEW` |
| 75 or more | High | `HIGH` |
| 50 to 74 | Steady | `STEADY` |
| Under 50 | Needs support | `LOW` |

**Enough to judge** means either of these:

- 4 or more due sessions.
- 1 to 3 due sessions, and a usable rating (3 or more) or 4 complete weeks of activity.

**With no session due yet, a student has no index and is never judged**, however much they write: messages alone don't
show that the mentoring is going well or badly. A flag still applies, for example when the first session is overdue, or
someone who wrote every week goes silent.

Students with 1 to 3 due sessions can be "Not enough data" and still show a number. Treat it as a first impression.

The page lists High first, then Needs support, Steady and Not enough data, each from the highest index down.

### The columns next to it

The index and the columns beside it answer slightly different questions, so they won't always match:

| Column | Covers | Shows |
|---|---|---|
| Progress | All history | The index out of 100, and the band as an icon with its name on hover. A flagged student has a warning icon instead, since a high index doesn't clear a flag. Select the index to see how it was worked out: each part's result, weight and points, the reason behind each flag, and the facts |
| Needs help with | All history | The flags |
| Activity, last 30 days | The last 30 days | A line with a point a day, and the total. Each day counts sessions held, messages sent and feedback given, one each. It isn't weighted like the engagement part, and each line has its own scale |
| Attendance | The chosen period | The plain share, such as 80% · 4 of 5 |
| Mentor rating | The chosen period | The plain average, from 3 ratings |
| Feedback given | The chosen period | Held sessions the student gave feedback on. Not a part of the index |
| Trend (hidden at first) | All history | More, about as, or less active than a month ago |
| Engagement, Initiative (hidden at first) | All history | The parts above, as percentages |

The Columns button on the table shows the hidden ones.

## Worked examples

Both are students in the demo data, where the platform's average mentor rating is 4.07 and its median usual activity
is 3.1.

### Devansh Rawat: 87, High

Twelve weeks in: 6 of 6 sessions held, 3 of them proposed by Devansh. Ratings of 5, 5, 4, 5, 5, 5. Two messages a week,
and feedback after every session. The weeks go 2, 7, 2, 7…

| Part | Working | Value | × weight |
|---|---|---|---|
| Attendance | Wilson centre of 6 of 6 | 0.845 | 30.4 |
| Mentor rating | (3 × 4.07 + 29) / 9 = 4.58, then (4.58 − 1) / 4 | 0.895 | 24.2 |
| Engagement | Smoothed 4.90 against a usual of 4.5, capped at 1 | 1.000 | 27.0 |
| Initiative | Wilson centre of 3 of 6 | 0.500 | 5.0 |
| **Index** | | | **86.6 → 87** |

The trend is 4.90 against 4.77 four weeks ago, up 3%, so Devansh is about as active. No flags, and 87 is High.

### Advait Deshmukh: 53, Needs support

4 of 4 sessions held, 2 of them proposed by Advait, and no ratings. The weeks went 5, 2, 5, 2, 5, 2, 5, 2, then
1, 0, 0, 0, 0.

| Part | Working | Value | × weight |
|---|---|---|---|
| Attendance | Wilson centre of 4 of 4 | 0.798 | 28.7 |
| Mentor rating | None | – | – |
| Engagement | Smoothed 0.63 against a usual of 3.5 | 0.181 | 4.9 |
| Initiative | Wilson centre of 2 of 4 | 0.500 | 5.0 |
| **Index** | 38.6 / 0.73 | | **52.9 → 53** |

On the number alone that's Steady. But the CUSUM total reached 12.5 against a limit of 6.4, so *Activity dropping*
is raised and the band is Needs support.

## What moves the index

Starting from Devansh's 87, changing one thing at a time:

| Change | Index | Band |
|---|---|---|
| One more session held | 87 | High |
| One session the student missed | 83 | High |
| Two sessions the student missed | 80 | High |
| Four sessions the student missed | 75 | Needs support (*low attendance*) |
| One session the **mentor** missed | 86 | High |
| One 1-star rating | 84 | High |
| The student proposes every session, or none | 90, or 83 | High |
| 1 silent week | 80 | High |
| 2 silent weeks | 74 | Steady |
| 3 silent weeks | 70 | Steady |
| 4 silent weeks | 67 | Needs support (*activity dropping*) |

The sessions added in the first five rows are proposed by the mentor, so initiative dips a little too. **Going quiet costs the
most, and the soonest:** each silent week cuts engagement by 30% of what's left.

## Edge cases you can see in the demo

The demo has a student for each rule. Search for the name on the admin Insights page.

| Student | What they show | Index | Band and flags |
|---|---|---|---|
| Devansh Rawat | A long, steady record | 87 | High |
| Ira Menon | The **mentor** missed 3 sessions. Attendance is still 4 of 4 | 84 | High |
| Zubin Irani | A session **both** missed counts as missed: 3 of 4 | 72 | Steady |
| Charu Bisht | Missed 3 of 4, and the one held was over 30 days ago | 49 | Needs support: overdue session, low attendance |
| Ojas Kulkarni | 4 of 5: one miss lowers the index, but isn't flagged | 77 | High |
| Mira Joseph | 6 of 7. The miss is from before we asked who missed it, so it counts | 80 | High |
| Hriday Kohli | Cancelled and unmarked sessions count for initiative, not attendance. Only one was held, over 30 days ago | 66 | Needs support: overdue session |
| Parth Solanki | Attends everything, but is rated 2, 3, 2, 3 | 75 | Needs support: low mentor rating |
| Tara Wadhwa | Rated 1 and 2: too few ratings to count | 82 | High |
| Advait Deshmukh | Went quiet and stayed quiet | 53 | Needs support: activity dropping |
| Nitya Bhandari | Went quiet for 5 weeks, then came back, so the flag cleared | 81 | High |
| Jatin Anand | One quiet week: the trend is down, but no flag | 73 | Steady |
| Omkar Jadhav | Writes every week (capped at 10 messages), but no session held in 35 days | None | Needs support: overdue session |
| Reyansh Tandon | 56 days since the last session | 85 | Needs support: overdue session |
| Sahana Gowda | The same gap, but the next session is booked | 86 | High |
| Ved Thakur | The same gap, but the mentorship is paused | 85 | High |
| Keya Mathur | 4 of 4 sessions, all proposed by the student | 86 | High |
| Laksh Dhillon | The same record, all proposed by the mentor | 78 | High |
| Anvi Chopra | Finished 14 weeks ago, so the silence since doesn't count | 80 | High |
| Rudra Saini | One finished mentorship and one new one, counted together | 80 | High |
| Siya Luthra | Started this week, with no session due yet | None | Not enough data |
| Prisha Oberoi | Every flag at once | 36 | Needs support: all four |

To add these students to a local database that already has the demo, run `npm run export:mock-data` in `frontend/`,
then `python -m app.seed --new-people` in `backend/`. It changes nothing that's already there.

In a database with other data, a student whose engagement is under 1 can be a few points away from this table,
because the platform's averages differ.

## Known weaknesses

These come from how the formulas work, and are worth knowing before anyone relies on the numbers.

1. **Other people can move a student's index.** The platform's average rating and median activity are part of the
   formula. A finished student's index can change by a few points as others get busier or go quiet. For the same
   reason, adding the demo students above lowered the index of several students who were already there.
2. **A student's first 8 weeks set their usual for good.** Someone who started very busy is compared with that
   for as long as they're mentored.
3. **We only see what happens on the platform.** Pairs who talk elsewhere look quiet.
4. **The weights are judgement calls.** They haven't been checked against real outcomes.
5. **Two sessions are flagged much later than one.** The silent days count towards the student's rhythm, so after only a
   few sessions a long gap makes them look slow rather than overdue. With 2 sessions in the first 14 days it takes 126
   days to flag, against 30 with 1 session. With 6 in the first 35 days it takes 38.

The index is a reason to check in with someone. It isn't a grade.

## All the constants

They're in `backend/app/modules/insights/constants.py`, with the same values in `frontend/src/mocks/progress.ts`.
Only the minimum number of ratings is a setting admins can change.

| Constant | Value | What it does |
|---|---|---|
| `PROGRESS_WEIGHTS` | 0.36, 0.27, 0.27, 0.10 | Attendance, rating, engagement, initiative |
| `WILSON_Z` | 1.645 | How strongly short records are pulled to a half |
| `RATING_PRIOR_WEIGHT` | 3 | Imaginary ratings at the platform's average |
| `RATING_PRIOR_FALLBACK` | 4.0 | The platform's average before there are any ratings |
| `rating_min_count` (setting) | 3 | Ratings needed before they count |
| `ACTIVITY_SESSION`, `_MESSAGE`, `_FEEDBACK` | 3, 1, 2 | Points in a week's activity |
| `ACTIVITY_MESSAGE_CAP` | 10 | Most messages counted in a week |
| `EWMA_ALPHA` | 0.3 | How much the latest week counts |
| `BASELINE_WEEKS` | 8 | Weeks that set a student's usual |
| `ENGAGEMENT_MIN_WEEKS` | 4 | Weeks needed to judge engagement |
| `ENGAGEMENT_LOW` | 0.5 | Below this, low activity is given as a reason |
| `TREND_WEEKS`, `TREND_CHANGE` | 4, 15% | What the trend compares, and how big a change counts |
| `CUSUM_SLACK`, `CUSUM_LIMIT`, `CUSUM_MIN_SD` | 0.5, 4, 0.5 | When a drop is flagged |
| `OVERDUE_PRIOR_SESSIONS`, `_DAYS` | 2, 28 | The typical rhythm assumed at the start |
| `OVERDUE_CHANCE` | 5% | How unlikely a gap must be to flag |
| `RHYTHM_MIN_SESSIONS` | 2 | Held sessions needed before the overdue flag goes by the student's own rhythm |
| `EARLY_SESSION_DAYS` | 30 | Days an active mentorship can wait for its first or second session |
| `MIN_DUE_SESSIONS` | 4 | Due sessions that are enough to judge on their own, and that the attendance flag needs |
| `ATTENDANCE_CONCERN_BELOW` | 0.60 | Limit for the attendance part |
| `RATING_CONCERN_BELOW` | 3.5 | Limit for the Bayesian average |
| `PROGRESS_HIGH`, `PROGRESS_STEADY` | 75, 50 | Where the bands start |

## Where the code is

| What | Where |
|---|---|
| The formulas | `backend/app/modules/insights/progress.py` |
| Counting each student's sessions, ratings and weeks | `_progress`, `_weekly_activity` and `_overdue` in `backend/app/modules/insights/service.py` |
| Who can mark a session, and who missed it | `backend/app/modules/sessions/service.py` |
| The mock's copy of the formulas | `frontend/src/mocks/progress.ts` |
| The table admins see | `frontend/src/pages/admin/Insights/components/PerformancePanel.tsx` |
| The explanation above it, and how a score was worked out | `frontend/src/pages/admin/Insights/components/ProgressScore.tsx` |
| The demo's edge cases | `frontend/src/mocks/progressCases.ts` |

**API:** `GET /api/v1/admin/insights/performance` returns each student's `band`, `reasons` and `progress` (the
index, trend, flags and four parts). `GET /api/v1/admin/insights/export` has the index and flags as CSV rows.

**Changing a formula or a constant:**

1. Change the backend and the mock together.
2. Update `frontend/tests/fixtures/progress-cases.json`. Both `backend/tests/insights/test_progress.py` and
   `frontend/tests/mocks/progress.test.ts` check those cases, so they fail if the two sides differ.
3. Update the results in `frontend/tests/mocks/progressCases.test.ts`, which checks the demo students on every day
   of the week, and the tables on this page.
4. If a weight or a band changed, update `HEALTH` in `frontend/src/utils/health.ts`. The page's explanation and the
   breakdown use it, and a backend test checks it matches.
