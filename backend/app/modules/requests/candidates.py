"""Every discoverable mentor with the facts needed to compare them with a student's question.

The request coach (coach.py) and referral suggestions (referrals.py) both rank these.
"""

from collections import defaultdict
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.accounts.models import User
from app.modules.discovery import semantics
from app.modules.discovery import service as discovery
from app.modules.discovery.constants import Availability
from app.modules.discovery.texts import mentor_text
from app.modules.profiles import service as profiles
from app.modules.profiles.models import CareerStep, MentorProfile
from app.modules.tags.models import Tag


@dataclass
class Candidate:
    user: User
    profile: MentorProfile
    tags: list[Tag]
    open: bool  # Accepting requests, with a free place.
    text: str  # Their public profile, as the local text model reads it.


def load(db: Session) -> list[Candidate]:
    rows = discovery.discoverable_mentors(db)
    ids = [user.id for user, _ in rows]
    tags = profiles.tags_by_user(db, ids)
    places = profiles.places_used_by(db, ids)
    careers: defaultdict[int, list[CareerStep]] = defaultdict(list)
    for step in db.scalars(select(CareerStep).where(CareerStep.user_id.in_(ids)).order_by(CareerStep.id)):
        careers[step.user_id].append(step)
    return [
        Candidate(
            user=user,
            profile=profile,
            tags=tags.get(user.id, []),
            open=discovery.availability(profile, places.get(user.id, 0)) == Availability.OPEN,
            text=mentor_text(profile.current_role, profile.organisation, profile.experience, careers[user.id], tags.get(user.id, [])),
        )
        for user, profile in rows
    ]


def fields(candidate: Candidate) -> frozenset[str]:
    """The fields their job title, experience and tags mention."""
    names = [candidate.profile.current_role, candidate.profile.experience, *(tag.name for tag in candidate.tags)]
    return frozenset().union(*(semantics.fields_of(name) for name in names))
