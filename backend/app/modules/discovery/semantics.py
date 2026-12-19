"""Matching by meaning (US-10, D-18): how close two terms are, and how similar two profiles are.

A student interested in Data science should find an AI engineer even when they share no tag.
related_fields.json groups terms and job titles into fields and says which fields are close, so every
match can be explained and changed in review. The frontend mock uses an identical copy
(frontend/src/mocks/relatedFields.json, checked by tests/discovery/test_semantics.py).
"""

import json
import pathlib
import re
import unicodedata
from collections.abc import Iterable
from dataclasses import dataclass
from functools import lru_cache
from math import sqrt

from app.modules.discovery.constants import MATCH_WEIGHTS
from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag

_DATA = json.loads((pathlib.Path(__file__).parent / "related_fields.json").read_text(encoding="utf-8"))
_SAME_FIELD: float = _DATA["same_field"]
_RELATED: dict[frozenset[str], float] = {frozenset((a, b)): value for a, b, value in _DATA["related"]}
# Longest first, so "quantitative finance" is read as that and not as "finance".
_PHRASES: list[tuple[str, str]] = sorted(
    ((phrase, field) for field, phrases in _DATA["fields"].items() for phrase in phrases),
    key=lambda row: (-len(row[0]), row[0]),
)


@lru_cache(maxsize=4096)
def fields_of(term: str) -> frozenset[str]:
    """The fields a tag name or job title mentions, as whole words. Empty when it's none we know."""
    text = f" {re.sub(r'[^a-z0-9]+', ' ', unicodedata.normalize('NFKC', term).lower()).strip()} "
    found = set()
    for phrase, field in _PHRASES:
        if f" {phrase} " in text:
            found.add(field)
            text = text.replace(f" {phrase} ", " | ")
    return frozenset(found)


def closeness(a: str, b: str) -> float:
    """From 0 (nothing we know connects them) to 1 (the same term)."""
    if a.lower() == b.lower():
        return 1.0
    return max(
        (_SAME_FIELD if x == y else _RELATED.get(frozenset((x, y)), 0.0) for x in fields_of(a) for y in fields_of(b)),
        default=0.0,
    )


@dataclass(frozen=True)
class Similarity:
    # The cosine squared: it ranks the same, and equal scores stay exactly equal.
    rank: float
    # (student's tag, mentor's tag or job title) for each pair that's close but isn't a shared tag.
    related: list[tuple[str, str]]


_Term = tuple[str, int]  # A name and its weight.


def _pair_up(mine: list[_Term], theirs: list[_Term]) -> tuple[float, list[tuple[str, str]]]:
    """Pairs each term with at most one on the other side, closest first. The total, and the pairs."""
    options = sorted(
        (-sqrt(my_weight * their_weight) * close, i, j)
        for i, (my_name, my_weight) in enumerate(mine)
        for j, (their_name, their_weight) in enumerate(theirs)
        if (close := closeness(my_name, their_name))
    )
    total, pairs = 0.0, []
    used_mine, used_theirs = set(), set()
    for value, i, j in options:
        if i not in used_mine and j not in used_theirs:
            used_mine.add(i)
            used_theirs.add(j)
            total -= value
            pairs.append((mine[i][0], theirs[j][0]))
    return total, pairs


def _weight(tags: Iterable[Tag]) -> int:
    return sum(MATCH_WEIGHTS[tag.type] for tag in tags)


def _unshared(tags: Iterable[Tag], shared: set[int]) -> list[_Term]:
    """Interests and skills still to pair up, by name. Pathways match only when they're the same."""
    left = [tag for tag in tags if tag.id not in shared and tag.type != TagType.PATHWAY]
    return [(tag.name, MATCH_WEIGHTS[tag.type]) for tag in sorted(left, key=lambda tag: (tag.name.lower(), tag.id))]


def similarity(student_tags: list[Tag], mentor_tags: list[Tag], mentor_role: str) -> Similarity:
    """Weighted cosine similarity in which a related pair counts for part of a shared tag.

    The mentor's job title counts as one more interest, but only when that helps: most titles say nothing
    about a student's interests, and that shouldn't lower a mentor's score.
    """
    shared = {tag.id for tag in student_tags} & {tag.id for tag in mentor_tags}
    shared_weight = _weight(tag for tag in student_tags if tag.id in shared)
    mine, theirs = _unshared(student_tags, shared), _unshared(mentor_tags, shared)
    student_weight, mentor_weight = _weight(student_tags), _weight(mentor_tags)

    def score(extra: list[_Term]) -> Similarity:
        total = student_weight * (mentor_weight + sum(weight for _, weight in extra))
        if not total:
            return Similarity(0.0, [])
        related_weight, pairs = _pair_up(mine, theirs + extra)
        return Similarity(round((shared_weight + related_weight) ** 2 / total, 9), pairs)

    without_role, with_role = score([]), score([(mentor_role, MATCH_WEIGHTS[TagType.DOMAIN])])
    return with_role if with_role.rank > without_role.rank else without_role


def reason(pair: tuple[str, str]) -> str:
    mine, theirs = pair
    return f"Related: {mine}" if mine.lower() == theirs.lower() else f"Related: {mine} and {theirs}"
