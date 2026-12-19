# Tags

Tags describe what students want help with and what mentors know. Matching, suggestions, search filters and
requests all rest on them. This page covers what tags are, who creates them, how we keep the list tidy, and
how duplicates get merged.

## The three kinds of tag

| Kind | What it means | Examples | Who adds them |
|---|---|---|---|
| **Pathway** | The decision a student is facing | Job, Higher studies, Startup, Research | Admins only |
| **Domain** (interest) | A field someone cares about | Data science, Finance, Public policy | Admins, and students for themselves |
| **Skill** | Something someone can do | Python, SQL, System design | Admins, and students for themselves |

- Pathways are a short, fixed list because each request is about one of them. A student picks "the decision
  I'm facing" from the pathways when sending a request.
- Mentors pick their tags from the existing list. They can't invent new ones.
- The same name can exist in two kinds ("Machine learning" as a domain and as a skill). These are separate tags.
- Names are unique within a kind, ignoring capitals: there can't be both "Python" and "python" as skills.
- Names are 2 to 40 characters long.

## How tags are used

- **Suggestions and matching:** shared tags bring a student and a mentor closer. Pathways count most (3), then
  domains (2), then skills (1). See [SUGGESTIONS.md](SUGGESTIONS.md).
- **Search filters** on Find mentors.
- **Reasons on cards**, such as "Same pathway: Job" or "2 of your skills match".
- **Requests:** each request names the pathway it's about.

## Students adding their own terms

On their profile, a student can type an interest or skill into the "New interest" or "New skill" box.

### Suggestions while typing

As the student types, a list opens under the box, like the skill box on LinkedIn. It shows up to 6 existing tags
of that kind, best first:

1. The tag with the same term: typing "ml" offers *Machine learning*.
2. Tags whose name starts with the text: "stat" offers *Statistics*.
3. Tags with a word that starts with it: "des" offers *System design*.
4. Tags that may be the same thing, using the duplicate signals below: "Interview preparation" offers *Interview
   prep*, and with the local model "neural networks" can offer *Deep learning*. This list is looser than the
   admin's duplicates list, because the student chooses.

If no tag has that term, the last option is **Add "…"**, showing the tidied name that would be saved. The arrow
keys move through the list, Enter picks the highlighted option (or adds the text when none is highlighted), and
Escape closes it. Tags already on the profile show as *Selected*. Picking a suggestion only selects it on the
form; nothing is saved until the profile is saved.

This stops most duplicates before they exist: a student who types "Sys design" sees *System design* first.

### Tidying a new term

Before saving a new term, the app tidies it so that different spellings of one thing become one tag:

- **Spacing and capitals:** " neural  networks " becomes "Neural network".
- **Plurals:** the last word is made singular, so "APIs" becomes "API" and "Databases" becomes "Database". Words
  that only look plural, such as "Analytics", "DevOps" and "Node.js", are left alone.
- **Known abbreviations:** "ML" becomes "Machine learning", "k8s" becomes "Kubernetes", "data visualisation" becomes
  "Data visualization". There are 15 such aliases.
- **Usual capitals:** "sql" becomes "SQL", "javascript" becomes "JavaScript".

If the tidied term matches an existing tag, even one an admin wrote differently (such as "Databases"), the
student gets that tag. Otherwise a new tag is created, and the audit log records who added it. The word lists
are in [terms.json](../backend/app/modules/tags/terms.json).

## What admins do

On **Admin → Tags**, an admin can:

- **Add** a tag of any kind.
- **Rename** a tag. Everyone who has it sees the new name.
- **Switch a tag off** (and back on). Tags are never deleted. A switched-off tag stays on the profiles that have
  it, but nobody can pick it any more, and a student who types it is told the term has been retired.
- **Review possible duplicates and merge them.** See below.

Every change is written to the audit log: who did it, when, and the before and after.

## Possible duplicates and merging

Tidying catches spellings we already know about, but students will keep finding new ways to say the same thing:
"Golang" and "Go", "Sys design" and "System design", "University applications" and "College applications". So
the admin's tag page has a **Possible duplicates** panel above the three lists.

### How pairs are found

For each kind of tag, every pair of active tags is checked against five signals:

| Signal | Catches | Example |
|---|---|---|
| Same term | Two names that tidy to the same term | "APIs" and "API" |
| Initials | One name is the other's initials | "DSA" and "Data structures and algorithms" |
| Shortened form | Each word of one starts the same word of the other | "Sys design" and "System design" |
| Similar spelling | Almost the same letters | "Optimisation" and "Optimization" |
| Similar meaning | Close in meaning, from the [local model](LOCAL-MODEL.md) when it's installed | "University applications" and "College applications" |

A pair is listed if any signal fires. The list shows the strongest first, at most 50 at a time. Each pair shows
the reason, and how many profiles use each tag. The more-used tag comes first, since it's usually the one to
keep.

### Why a person decides

Nothing is merged automatically. Short names are hard, even for the model. "Java" and "JavaScript" look like a
shortened form but are different languages. "Product management" and "Project management" are spelled almost
the same. So the list only suggests, and for each pair the admin chooses:

- **Keep X** (merge the other into X). A dialog says what will happen and asks to confirm.
- **Not the same**, which removes the pair from the list for good.

### What a merge does

Merging *Golang* into *Go*:

1. Every profile with *Golang* gets *Go* instead. Someone who already had both just keeps *Go*.
2. Requests about *Golang* now say *Go* (this applies to pathways).
3. *Golang* is switched off, and the audit log records the merge and how many profiles moved.
4. If a student types "golang" later, they get *Go*. They don't see a "retired" message.
5. If *Go* is later merged into another tag, *Golang* follows it there.
6. Switching *Golang* back on undoes the redirect, so it becomes its own tag again (its profiles stay on *Go*).

Only tags of the same kind can be merged, and the tag being kept must be switched on.

### How good is it?

We checked the signals against known answers with `backend/scripts/calibrate_tag_duplicates.py`. That's 58 pairs
that are the same thing (including our 15 aliases) and 370 that aren't. The 370 include every pair of demo tags
and some tricky cases written on purpose.

| Setup | Duplicates found | False alarms |
|---|---|---|
| With the local model | 55 of 58 | 5 of 370 (none among the demo tags) |
| Without the model (also the demo mode) | 45 of 58 | 3 of 370 |

A false alarm costs one click on "Not the same". The pairs it still misses, such as "UX" and "User experience"
or "C#" and "C sharp", are best added to the aliases list.

## Where it lives in the code

- Tags, tidying and merging: [backend/app/modules/tags/](../backend/app/modules/tags/). See `service.py`,
  `terms.py` and `duplicates.py`.
- Admin endpoints: `GET/POST /admin/tags`, `PATCH /admin/tags/{id}`, `GET /admin/tags/duplicates`,
  `POST /admin/tags/duplicates/dismissals` and `POST /admin/tags/{id}/merge`.
- Students' own terms: `GET /tags/matches` (suggestions while typing) and `POST /tags`.
- Admin page: `frontend/src/pages/admin/Tags/index.tsx` and `PossibleDuplicates.tsx`. Demo-mode copy of the
  signals and suggestions: `frontend/src/mocks/tagDuplicates.ts` and `tagMatches.ts`. Student term box:
  `frontend/src/pages/student/Profile/AddTerm.tsx`.
- Tests: `backend/tests/tags/`, `frontend/tests/pages/admin/Tags.test.tsx` and
  `frontend/tests/pages/student/Profile.test.tsx`.
