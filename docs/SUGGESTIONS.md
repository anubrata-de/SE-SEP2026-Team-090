# How mentor suggestions work

When a student opens **Find mentors** or their **dashboard**, the app suggests mentors who could help them. This
page explains, in plain terms, how those mentors are picked, ranked and labelled.

## The short version

1. We look at the student's **tags**: the decision they are facing (their *pathway*, such as Job or Higher
   studies), their *interests* (such as Data science) and their *skills* (such as Python).
2. We compare them with every mentor who can take a request right now.
3. Each mentor gets a **closeness score** from 0 to 1. Shared tags count fully. Tags that are different but in
   related fields (Data science and Machine learning, say) count for part.
4. The best matches become suggestions, in two groups:
   - **Strong match** (green): the mentor shares the student's pathway and the score is at least 0.5.
   - **Related field** (grey): everyone else with something in common.
5. Each card says *why* it was suggested, such as "Same pathway: Job" or "Related: Data science and Machine
   learning".

## Step 1: who can be suggested

A mentor is only suggested if the student could actually send them a request today. So we leave out mentors who:

- are full, or have switched off new requests;
- already have a pending request from this student, or a mentorship with them;
- are in a cooldown with this student after a declined or expired request;
- have blocked the student, or been blocked by them.

A student with no tags gets no suggestions. They are asked to add the decisions they're facing and their interests
first.

## Step 2: the closeness score

Tags don't all matter equally. The decision a student is facing matters most:

| Tag type | Weight | Example |
|---|---|---|
| Pathway (the decision) | 3 | Job, Higher studies, Startup, Research |
| Interest (domain) | 2 | Data science, Finance |
| Skill | 1 | Python, SQL |

The score works like this:

- **Shared tags** add their full weight.
- **Related tags** add part of their weight. The app keeps a hand-written list of fields
  ([related_fields.json](../backend/app/modules/discovery/related_fields.json)) that says, for example, that
  "Machine learning" and "Deep learning" are both in the *AI* field, and that *data science* and *AI* are close
  (0.8). Two tags in the same field count for 0.8 of a shared tag. Two tags in related fields count for the value
  in the list. Pathways only count when they are exactly the same.
- **The mentor's job title** counts as one more interest, but only if it helps. "ML engineer" can make a mentor
  closer to a student interested in AI. An unrelated title never lowers a score.
- The total is divided by the size of both tag lists, so having lots of tags doesn't win by itself. (In maths
  terms it is a weighted cosine similarity: 1 means the same tags, 0 means nothing in common.)

Each tag is paired with at most one tag on the other side, so one interest can't be counted twice.

### A worked example

A student has: pathway **Job**, interest **Data science**, skill **Python**.

| Mentor | Their tags | Score | Group |
|---|---|---|---|
| Meera | Job, Machine learning | 0.84 | Strong match: same pathway, and Machine learning is close to Data science |
| Ananya | Job, Data science, SQL | 0.83 | Strong match: same pathway and interest |
| Kabir | Job, Finance | 0.55 | Strong match: the same pathway alone is enough to pass 0.5 |
| Rohan | Research, Machine learning, Python | 0.43 | Related field: a shared skill and a related interest, but a different pathway |

## Step 3: two groups, up to ten mentors

- Up to **10** suggestions are shown.
- **Strong matches come first**, best score first. Ties go to the mentor with more shared tags, then by name.
- Strong matches stop at **6** when there are related-field mentors to show. That way the list always shows some
  other fields too. If there aren't enough related-field mentors, strong matches fill the empty places.

## Where students see them

- **Find mentors**: a "Suggested for you" carousel at the top. Arrows scroll through the cards. A small key beside
  the title says how many of each group there are, such as "Strong match · 6, Related field · 4". Cards are
  coloured by group.
- **Dashboard**: a short "Suggested mentors" list. It only shows as many mentors as the student can still ask: a
  student may have at most **3 pending requests** at once. With 3 already pending, the list is replaced by a note
  saying so.

## When a mentor declines: who to refer the student to

A mentor who declines a request, or refers it, sees up to **3 smart suggestions** in the dialog, above the full
list of mentors. Each says why, and one click picks them. The list below holds everyone else on the same pathway
whom the student could ask, without repeating the suggestions. The mentor has to pick someone, from either, before they can
decline. Only when there's no one to suggest can they decline without.

These are ranked differently from a student's own suggestions, because here there is a question to go on:

1. **Who can be suggested:** open mentors the student could ask today, who offer the kind of help they asked for
   (a one-off call or ongoing). The list never says who was left out or why.
2. **Order:** the closest to the student's **question** first. The local text model compares the question with each
   mentor's public profile. Mentors it isn't close to are ordered by tags: the decision on the request, with the
   student's interests and skills. So a vague question falls back to tags.
3. **Without the text model:** tags, and whether the question names a field the mentor works in, count for half
   each.
4. **Reasons:** such as "Experience close to the question", "Helps with Job" or "Shared interest: Finance". A
   mentor with no reason to show isn't suggested.

Why the question comes first: on our 16 test questions and 35 demo mentors, the question put a right mentor in the
top 3 for 16 (15 when reworded), and tags alone for 7. We wrote those questions ourselves with the mentor list in
view, so take it as a sanity check, not a benchmark.

The question stays on our server, nothing is saved, and the mentor can already read it.

## What a student's suggestions do *not* use

- **Nothing private.** Only tags and the mentor's job title. Never requests, messages or session notes.
- **Not the local text model.** We tested matching on the words in profiles too (see
  [LOCAL-MODEL.md](LOCAL-MODEL.md)). With today's short demo profiles it didn't reliably beat tags plus related
  fields, and tags are easier to explain on a card. So suggestions stay rule-based. The script
  `backend/scripts/compare_matching.py` can repeat that comparison when profiles get richer.

## Changing how it behaves

| What | Where | Now |
|---|---|---|
| Tag weights | `MATCH_WEIGHTS` in [discovery/constants.py](../backend/app/modules/discovery/constants.py) | 3 / 2 / 1 |
| How many suggestions | `SUGGESTION_LIMIT` | 10 |
| Strong matches while related fields wait | `STRONG_MATCH_LIMIT` | 6 |
| Score a strong match needs | `STRONG_MATCH_MIN_COSINE` | 0.5 |
| Which fields are related | [related_fields.json](../backend/app/modules/discovery/related_fields.json) | 14 fields, 16 related pairs |
| Reasons shown on a card | `SUGGESTION_REASONS_LIMIT` | 4 |

The frontend's demo mode (`frontend/src/mocks/api.ts`) follows the same rules with an identical copy of the
fields list, so the demo behaves like the real server.

## Where it lives in the code

- Ranking and groups: `suggestions()` in [discovery/service.py](../backend/app/modules/discovery/service.py)
- Closeness and related fields: [discovery/semantics.py](../backend/app/modules/discovery/semantics.py)
- Referrals when declining: `suggest()` in [requests/referrals.py](../backend/app/modules/requests/referrals.py)
  and `frontend/src/pages/mentor/Inbox/components/ReferralSuggestions.tsx`
- Carousel and key: `frontend/src/pages/student/components/SuggestionCarousel.tsx`
- Dashboard list: `frontend/src/pages/student/Dashboard/index.tsx` and `frontend/src/components/Dashboard/Lists.tsx`
- Tests: `backend/tests/discovery/test_discovery.py`, `frontend/tests/pages/FindMentors.test.tsx`
