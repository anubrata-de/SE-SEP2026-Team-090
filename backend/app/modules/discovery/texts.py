"""The text the local model reads for a mentor or a student (embeddings.py).

Only what the person wrote for their public profile: never requests, messages or session notes (D-12).
"""

from collections.abc import Iterable, Sequence
from typing import Protocol

from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag

TEXT_SHARE_MAX = 0.8  # The text's share of a match once the summary is long enough to say what they want.
FULL_SUMMARY_WORDS = 10


class Step(Protocol):
    title: str
    organisation: str
    summary: str | None


def _tag_lines(tags: Iterable[Tag]) -> list[str]:
    by_type: dict[TagType, list[str]] = {}
    for tag in sorted(tags, key=lambda tag: tag.name.lower()):
        by_type.setdefault(tag.type, []).append(tag.name)
    labels = {TagType.PATHWAY: "Pathway", TagType.DOMAIN: "Interests", TagType.SKILL: "Skills"}
    return [f"{labels[kind]}: {', '.join(names)}." for kind, names in by_type.items()]


def mentor_text(role: str, organisation: str, experience: str, career: Sequence[Step], tags: Iterable[Tag]) -> str:
    lines = [f"{role} at {organisation}.", experience.strip()]
    lines += [f"{step.title}, {step.organisation}. {step.summary or ''}".strip() for step in career]
    return " ".join(line for line in lines + _tag_lines(tags) if line)


def student_text(summary: str, tags: Iterable[Tag]) -> str:
    return " ".join(line for line in [summary.strip(), *_tag_lines(tags)] if line)


def text_share(summary: str) -> float:
    """How much of a match the text similarity decides: none without a summary, most with a few sentences.

    Without a summary the student's text is only their tag names, which the tag similarity already compares.
    """
    return TEXT_SHARE_MAX * min(1.0, len(summary.split()) / FULL_SUMMARY_WORDS)
