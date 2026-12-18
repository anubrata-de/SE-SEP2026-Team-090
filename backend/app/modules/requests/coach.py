"""The request coach: tips on a draft request before the student sends it (IMPROVEMENT-PLAN.md, Phase I-3).

Everything runs on this server: fixed checks for how the request is written, and the local text model
(discovery/embeddings.py) for how close the question is to the mentor's experience. Nothing is saved, and the
tips never stop a student from sending. The frontend mock runs the same checks from an identical copy of
coach.json (frontend/src/mocks/coach.json), and judges fit from related fields only, as it has no model.
"""

import json
import pathlib
import re
from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.errors import not_found
from app.modules.accounts.models import User
from app.modules.discovery import embeddings, semantics
from app.modules.discovery import service as discovery
from app.modules.discovery.constants import Availability
from app.modules.discovery.texts import mentor_text
from app.modules.profiles import service as profiles
from app.modules.profiles.models import CareerStep, MentorProfile
from app.modules.requests.constants import CoachTipCode, FitLevel
from app.modules.requests.schemas import CoachFit, CoachIn, CoachMentor, CoachOut, CoachTip
from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag

_WORDS = json.loads((pathlib.Path(__file__).parent / "coach.json").read_text(encoding="utf-8"))
VAGUE_PHRASES: list[str] = _WORDS["vague_phrases"]
EMPTY_TRIED: set[str] = set(_WORDS["empty_tried"])
QUESTION_WORDS: set[str] = set(_WORDS["question_words"])

SHORT_QUESTION_WORDS = 15  # A question this short needs a concrete detail to be specific.
THIN_TRIED_WORDS = 6
MANY_QUESTIONS = 3  # More question marks than this: ask them to pick.
REPEAT_OVERLAP = 0.6  # Share of words the two boxes have in common, above which one repeats the other.
# Fit with the text model, on its 0-1 closeness. Judged against the closest other open mentor, so it works
# with three mentors or three hundred. On scripts/matching_probes.json (30 mentors) a right mentor is called
# weak 11-15% of the time and a wrong one good 2-8%: hence the soft wording.
GOOD_FIT_CLOSENESS = 0.25
GOOD_FIT_GAP = 0.15  # At most this far behind the closest other open mentor.
WEAK_FIT_CLOSENESS = 0.15
WEAK_FIT_GAP = 0.30
BETTER_MENTORS = 2


def _words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", text.lower())


def _first_name(user: User) -> str:
    return user.name.split()[0] if user.name.split() else user.name


# ---- How it's written ----------------------------------------------------------------------


def is_specific(question: str) -> bool:
    """A number or date, a named field, options being weighed, or a name or place mid-sentence."""
    if re.search(r"\d", question) or semantics.fields_of(question):
        return True
    if re.search(r"\b(or|vs|versus)\b", question.lower()):
        return True
    # A capitalised word that doesn't start a sentence: a place, company or course.
    return bool(re.search(r"(?<![.?!]\s)(?<!^)\b[A-Z][a-zA-Z]+", question.strip()))


def writing_tips(question: str, tried: str, mentor_first_name: str) -> list[CoachTip]:
    tips: list[CoachTip] = []
    words = _words(question)
    lower = question.lower()

    if "?" not in question and not QUESTION_WORDS.intersection(words):
        tips.append(CoachTip(code=CoachTipCode.NO_QUESTION, message=f"Ask one clear question, so {mentor_first_name} knows exactly what to answer."))
    if question.count("?") > MANY_QUESTIONS:
        tips.append(
            CoachTip(code=CoachTipCode.TOO_MANY_QUESTIONS, message="Pick the one or two questions that matter most. You can ask the rest once you're talking.")
        )
    vague = any(re.search(rf"\b{re.escape(phrase)}\b", lower) for phrase in VAGUE_PHRASES)
    if (vague or len(words) < SHORT_QUESTION_WORDS) and not is_specific(question):
        tips.append(
            CoachTip(
                code=CoachTipCode.VAGUE,
                message="Add the details that matter: the options you're weighing, a role, country or course, or a deadline.",
            )
        )

    tried_words = _words(tried)
    if len(tried_words) < THIN_TRIED_WORDS or " ".join(tried_words) in EMPTY_TRIED:
        tips.append(
            CoachTip(
                code=CoachTipCode.TRIED_THIN,
                message=f"Say what you've actually done so far: courses, applications, people you've asked. {mentor_first_name} can then skip the basics.",
            )
        )
    elif words and _overlap(set(words), set(tried_words)) >= REPEAT_OVERLAP:
        tips.append(
            CoachTip(
                code=CoachTipCode.REPEATS_TRIED,
                message="Your question repeats what you've tried. Use the first box for what you did and this one for what you want to know.",
            )
        )
    return tips


def _overlap(a: set[str], b: set[str]) -> float:
    return len(a & b) / len(a | b) if a | b else 0.0


# ---- Fit with the mentor -------------------------------------------------------------------


@dataclass
class _Candidate:
    user: User
    profile: MentorProfile
    tags: list[Tag]
    open: bool
    text: str


def _candidates(db: Session) -> list[_Candidate]:
    rows = discovery.discoverable_mentors(db)
    ids = [user.id for user, _ in rows]
    tags = profiles.tags_by_user(db, ids)
    places = profiles.places_used_by(db, ids)
    careers: defaultdict[int, list[CareerStep]] = defaultdict(list)
    for step in db.scalars(select(CareerStep).where(CareerStep.user_id.in_(ids)).order_by(CareerStep.id)):
        careers[step.user_id].append(step)
    return [
        _Candidate(
            user=user,
            profile=profile,
            tags=tags.get(user.id, []),
            open=discovery.availability(profile, places.get(user.id, 0)) == Availability.OPEN,
            text=mentor_text(profile.current_role, profile.organisation, profile.experience, careers[user.id], tags.get(user.id, [])),
        )
        for user, profile in rows
    ]


def _ref(candidate: _Candidate) -> CoachMentor:
    return CoachMentor(id=candidate.user.id, name=candidate.user.name, current_role=candidate.profile.current_role)


def fit_by_meaning(model: embeddings.TextModel, draft: str, mentor: _Candidate, others: list[_Candidate]) -> CoachFit:
    """Compares how close the mentor's experience is to the draft with the closest other open mentor's."""
    open_others = [c for c in others if c.open]
    vectors = model.embed([draft, mentor.text] + [c.text for c in open_others])
    close = embeddings.closeness(vectors[1:] @ vectors[0])
    mine, theirs = float(close[0]), close[1:]
    gap = float(theirs.max()) - mine if len(theirs) else 0.0
    first, role = _first_name(mentor.user), mentor.profile.current_role
    if mine >= GOOD_FIT_CLOSENESS and gap <= GOOD_FIT_GAP:
        return CoachFit(level=FitLevel.GOOD, message=f"Good fit: this is close to {first}'s experience ({role}).", better=[])
    if mine < WEAK_FIT_CLOSENESS or gap >= WEAK_FIT_GAP:
        closer = sorted((i for i in range(len(open_others)) if theirs[i] > mine), key=lambda i: -theirs[i])
        return CoachFit(level=FitLevel.WEAK, message=_weak_message(first, role), better=[_ref(open_others[i]) for i in closer[:BETTER_MENTORS]])
    return CoachFit(level=FitLevel.PARTIAL, message=f"Partly close to {first}'s experience. Say why you chose {first}.", better=[])


def fit_by_fields(draft: str, mentor: _Candidate, others: list[_Candidate]) -> CoachFit | None:
    """Without the model: do the draft and the mentor mention a field in common? None when the draft names none."""
    wanted = semantics.fields_of(draft)
    if not wanted:
        return None
    first, role = _first_name(mentor.user), mentor.profile.current_role
    if wanted & _fields(mentor):
        return CoachFit(level=FitLevel.GOOD, message=f"Good fit: this is close to {first}'s experience ({role}).", better=[])
    better = sorted((c for c in others if c.open and wanted & _fields(c)), key=lambda c: (c.user.name.lower(), c.user.id))
    return CoachFit(level=FitLevel.WEAK, message=_weak_message(first, role), better=[_ref(c) for c in better[:BETTER_MENTORS]])


def _fields(candidate: _Candidate) -> frozenset[str]:
    names = [candidate.profile.current_role, candidate.profile.experience, *(tag.name for tag in candidate.tags)]
    return frozenset().union(*(semantics.fields_of(name) for name in names))


def _weak_message(first: str, role: str) -> str:
    return f"This seems far from {first}'s experience ({role}). Say why you chose {first}, or ask someone closer."


# ---- The coach -----------------------------------------------------------------------------


def coach(db: Session, body: CoachIn, model_dir: str) -> CoachOut:
    candidates = _candidates(db)
    mentor = next((c for c in candidates if c.user.id == body.mentor_id), None)
    if mentor is None:
        raise not_found("That mentor")
    others = [c for c in candidates if c is not mentor]
    first = _first_name(mentor.user)

    tips = writing_tips(body.question, body.already_tried, first)
    pathways = {tag.id: tag for tag in mentor.tags if tag.type == TagType.PATHWAY}
    decision = db.get(Tag, body.decision_tag_id) if body.decision_tag_id is not None else None
    if decision is not None and decision.type == TagType.PATHWAY and pathways and decision.id not in pathways:
        tips.append(
            CoachTip(
                code=CoachTipCode.PATHWAY_NOT_OFFERED,
                message=f"{first} doesn't list {decision.name} among the decisions they help with. Say why you chose {first}.",
            )
        )

    # The question says what they want; what they've tried mostly adds words every mentor shares.
    draft = body.question.strip()
    if len(_words(draft)) < THIN_TRIED_WORDS:
        draft = " ".join(part for part in (draft, body.already_tried.strip()) if part)
    model = embeddings.load(model_dir)
    fit: CoachFit | None = None
    if len(_words(draft)) >= THIN_TRIED_WORDS:
        fit = fit_by_meaning(model, draft, mentor, others) if model else fit_by_fields(draft, mentor, others)
    return CoachOut(tips=tips, fit=fit)
