"""Who to refer a student to, for the mentor declining a pending request (US-05): up to 3 suggestions, and the others.

The order comes from the student's question, compared with each mentor's public profile by the local text model
(discovery/embeddings.py). Tags order everyone it isn't close to: the decision on the request, with the student's
interests and skills.
On scripts/matching_probes.json (16 questions, 35 mentors) the question alone put a right mentor in the top 3 for
15 or 16 of them, and tags alone for 7, so tags don't get a share of the score. Without the model, tags and the
fields the question names decide, as they do in the frontend mock (frontend/src/mocks/referrals.ts).

Nothing is saved, and nothing leaves this server.
"""

from dataclasses import dataclass
from math import sqrt

from sqlalchemy.orm import Session

from app.modules.accounts.models import User
from app.modules.discovery import embeddings, links, semantics
from app.modules.profiles import service as profiles
from app.modules.profiles.constants import ModesOffered
from app.modules.requests import candidates
from app.modules.requests import service as requests
from app.modules.requests.candidates import Candidate
from app.modules.requests.models import MentoringRequest
from app.modules.requests.schemas import ReferralOption, ReferralsOut, ReferralSuggestion
from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag

REFERRAL_LIMIT = 3
REFERRAL_REASONS_LIMIT = 3
# The text model's 0-1 closeness from which we say the mentor's experience is close to the question. It's the
# coach's bar for a good fit (GOOD_FIT_CLOSENESS).
CLOSE_TO_QUESTION = 0.25


@dataclass(frozen=True)
class _Match:
    mentor: Candidate
    question: float  # How close the question is to their experience, 0 to 1.
    tags: float  # The weighted cosine of the student's tags and theirs, 0 to 1.
    reasons: list[str]


def suggest(db: Session, mentor: User, request_id: int, model_dir: str) -> ReferralsOut:
    request = requests.pending_for(db, mentor, request_id)
    student_links = links.student_links(db, request.student_id)
    modes = {ModesOffered.BOTH, ModesOffered(request.mode.value)}
    able = [
        c
        for c in candidates.load(db)
        if c.open
        and c.user.id != mentor.id
        and c.profile.modes_offered in modes
        # Only someone the student could ask. Who was left out, and why, is the student's business.
        and student_links.relationship(c.user.id) is None
        and c.user.id not in student_links.blocked
    ]
    suggestions = _best(db, request, able, model_dir) if able else []
    listed = {suggestion.id for suggestion in suggestions}
    others = [c for c in able if c.user.id not in listed and any(tag.id == request.decision_tag_id for tag in c.tags)]
    return ReferralsOut(
        suggestions=suggestions,
        others=[
            ReferralOption(id=c.user.id, name=c.user.name, pathways=[tag.name for tag in c.tags if tag.type == TagType.PATHWAY])
            for c in sorted(others, key=lambda c: (c.user.name.lower(), c.user.id))
        ],
    )


def _best(db: Session, request: MentoringRequest, able: list[Candidate], model_dir: str) -> list[ReferralSuggestion]:
    model = embeddings.load(model_dir)
    close = _closeness(model, request.question, able) if model else None
    wanted = _wanted_tags(db, request)
    named = semantics.fields_of(request.question)

    found: list[_Match] = []
    for i, candidate in enumerate(able):
        theirs = [tag for tag in candidate.tags if tag.active]
        similar = semantics.similarity(wanted, theirs, candidate.profile.current_role)
        reasons: list[str] = []
        if close is not None:
            # Lower scores are noise: a vague or meaningless question is a little close to everyone. Tags decide then.
            question = close[i] if close[i] >= CLOSE_TO_QUESTION else 0.0
            if question:
                reasons.append("Experience close to the question")
        else:
            question = 1.0 if named & candidates.fields(candidate) else 0.0
            if question:
                reasons.append("Works in a field the question mentions")
        reasons += _tag_reasons(request.decision, wanted, theirs) + [semantics.reason(pair) for pair in similar.related]
        if reasons:
            found.append(_Match(candidate, question, sqrt(similar.rank), reasons))

    def order(match: _Match) -> tuple[float, float, str, int]:
        user = match.mentor.user
        if close is None:  # A field in common is a weaker sign than the model's, so it only counts for half.
            return -(match.question + match.tags) / 2, -match.tags, user.name.lower(), user.id
        return -match.question, -match.tags, user.name.lower(), user.id

    return [
        ReferralSuggestion(
            id=match.mentor.user.id,
            name=match.mentor.user.name,
            current_role=match.mentor.profile.current_role,
            organisation=match.mentor.profile.organisation,
            reasons=match.reasons[:REFERRAL_REASONS_LIMIT],
        )
        for match in sorted(found, key=order)[:REFERRAL_LIMIT]
    ]


def _closeness(model: embeddings.TextModel, question: str, mentors: list[Candidate]) -> list[float]:
    vectors = model.embed([question.strip()] + [c.text for c in mentors])
    return [float(value) for value in embeddings.closeness(vectors[1:] @ vectors[0])]


def _wanted_tags(db: Session, request: MentoringRequest) -> list[Tag]:
    """The decision on this request, with the interests and skills on the student's profile."""
    mine = profiles.tags_by_user(db, [request.student_id])[request.student_id]
    return [request.decision, *(tag for tag in mine if tag.active and tag.type != TagType.PATHWAY)]


def _tag_reasons(decision: Tag, wanted: list[Tag], theirs: list[Tag]) -> list[str]:
    """What they share, said to the declining mentor, who already sees the student's interests and skills."""
    ids = {tag.id for tag in theirs}
    shared = sorted((tag for tag in wanted if tag.id in ids and tag.id != decision.id), key=lambda tag: tag.name.lower())
    reasons = [f"Helps with {decision.name}"] if decision.id in ids else []
    for kind, label in ((TagType.DOMAIN, "Shared interest"), (TagType.SKILL, "Shared skill")):
        names = [tag.name for tag in shared if tag.type == kind]
        if names:
            reasons.append(f"{label}{'s' if len(names) > 1 else ''}: {', '.join(names)}")
    return reasons
