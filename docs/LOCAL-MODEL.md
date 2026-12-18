# The local text model

The app has a small language model that runs on our own server. It doesn't write text or chat. It does one
thing: it tells us **how close two pieces of text are in meaning**. This page explains what it is, what it's used
for, and what it isn't used for.

## What it is

- **The model:** bge-small-en-v1.5 by BAAI, under the MIT licence, in a compressed (quantized) ONNX version.
- **Size and speed:** about 35 MB. It takes a few milliseconds per text on an ordinary laptop CPU.
- **Where it runs:** on the backend server itself. **No text is ever sent to an outside service.**
- **How it works, simply:** the model turns a text into a list of 384 numbers. Texts about similar things get
  similar lists. Comparing two lists gives a number (a *cosine*) where higher means closer in meaning. That's
  how "University applications" and "College applications" come out close although they share only one word.

## It's optional

The app works without the model. Every feature that uses it has a fallback based on plain rules. It isn't
stored in git; you download it once:

```bash
cd backend
python -m app.modules.discovery.embeddings download   # into models/, each file checked against its SHA-256
```

The download location is `EMBEDDING_MODEL_DIR` (default `models/bge-small-en-v1.5`). If the files are missing,
the app notices and uses the fallbacks. The frontend's demo mode never has the model and always uses the
fallbacks.

## What it's used for

### 1. The request coach

Before a student sends a request, they can press **Check my request**. The coach gives tips, and never stops the
student from sending.

- **Writing tips** use fixed rules, not the model. Is there a clear question? Is it too vague or too many
  questions at once? Does "what I've tried" say enough, or just repeat the question?
- **Fit** uses the model. It compares the student's question with this mentor's public experience (role,
  organisation, experience text, career steps and tags), and also with every other open mentor's:
  - **Good fit:** the question is reasonably close to this mentor, and no other mentor is much closer.
  - **Weak fit:** the question is far from this mentor, or another mentor is much closer. The coach names up to
    two mentors who are closer.
  - **Partly close:** in between. The coach suggests saying why they chose this mentor.
- **Without the model**, fit uses the related-fields list instead. Do the question and the mentor mention a
  field in common?

Nothing the coach reads is saved.

### 2. Finding duplicate tags

Students can add their own interests and skills, so the same thing can end up under two names ("Golang" and
"Go", "University applications" and "College applications"). The admin's tag page lists possible duplicates.
The model is one of the signals behind that list: it adds pairs that are close in meaning. Spelling rules catch
the rest. See [TAGS.md](TAGS.md) for the whole feature.

We measured this before using it (`backend/scripts/calibrate_tag_duplicates.py`). On short names like these,
the model **can't decide alone**. It rates "Python" and "Java" (different things) as closer than "ML" and
"Machine learning" (the same thing). So the model only *suggests* pairs, and an admin decides. With a strict
threshold (0.84) it found most of the real duplicates and raised very few false alarms.

### 3. An experiment: matching mentors by profile text

We also tried ranking mentors by comparing the words in a student's summary with a mentor's experience. The
comparison is in `backend/scripts/compare_matching.py`. On today's short demo profiles it didn't reliably beat
tags plus related fields, and a tag-based reason is easier to show on a card. So **mentor suggestions don't use
the model**. See [SUGGESTIONS.md](SUGGESTIONS.md). The script is there to rerun the test as profiles get richer.

## What it never sees

- Only public profile text: role, organisation, experience, career steps and tag names, plus the draft request
  the student is checking at that moment.
- Never messages, session notes, other people's requests or anything private.
- Nothing it reads is stored, except a short in-memory cache (the last 4,096 texts) so a profile isn't processed
  twice.

## Why a local model and not a hosted AI service

- **Privacy:** student text stays on our server.
- **Cost and reliability:** no API keys, no per-request bills, no outages from a third party.
- **Predictability:** the same text always gives the same numbers, so the behaviour can be tested.
- **The trade-off:** it's a small model that compares meaning. It can't write or reason, so each feature that
  uses it combines it with clear rules and lets a person make the final call.

## Where it lives in the code

- Loading, downloading and running the model:
  [discovery/embeddings.py](../backend/app/modules/discovery/embeddings.py)
- The text read for a mentor or student: [discovery/texts.py](../backend/app/modules/discovery/texts.py)
- Request coach: [requests/coach.py](../backend/app/modules/requests/coach.py), with tips in `coach.json`
- Duplicate tags: [tags/duplicates.py](../backend/app/modules/tags/duplicates.py)
- Measurements: `backend/scripts/compare_matching.py`, `backend/scripts/calibrate_tag_duplicates.py`
- Tests that need the model skip themselves when it isn't downloaded:
  `backend/tests/discovery/test_embeddings.py`
