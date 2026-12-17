"""Bodies for the AI routes. Field names match frontend/src/types/ai.ts."""

from datetime import date
from typing import Literal

from pydantic import Field, field_validator

from app.common.schemas import Model
from app.modules.ai.constants import (
    CHAT_TURN_MAX,
    CHAT_TURNS_MAX,
    LANGUAGE_MAX,
    POLISH_TEXT_MAX,
    QUESTION_MAX,
    SEARCH_QUERY_MAX,
    TRANSLATE_TEXT_MAX,
    PolishKind,
    Urgency,
)
from app.modules.audit.constants import AuditEntity
from app.modules.discovery.constants import MentorSort
from app.modules.insights.constants import InsightsPeriod
from app.modules.profiles.constants import Mode
from app.modules.requests.constants import ALREADY_TRIED_MAX, QUESTION_STORED_MAX, DeclineReason
from app.modules.tags.constants import TagType


class AiStatus(Model):
    enabled: bool
    daily_limit: int
    used_today: int


class TextOut(Model):
    """One drafted text: a note, an agenda, a summary, an answer."""

    text: str


# Student


class RequestCoachIn(Model):
    mentor_id: int
    decision_tag_id: int | None = None
    already_tried: str = Field(default="", max_length=ALREADY_TRIED_MAX)
    question: str = Field(default="", max_length=QUESTION_STORED_MAX)
    # A declined or expired request of yours to improve on (asking again after a decline).
    previous_request_id: int | None = None


class RequestCoachOut(Model):
    already_tried: str
    question: str
    decision_tag_id: int | None
    tips: list[str]


class DraftIn(Model):
    """Your own words so far, if any, for the AI to improve on."""

    text: str = Field(default="", max_length=POLISH_TEXT_MAX)


class TagSuggestion(Model):
    tag_id: int
    name: str
    type: TagType
    # Why it fits, from what the person wrote: the tags section's justification.
    why: str


class ProfileTagsOut(Model):
    suggestions: list[TagSuggestion]


class MentorSearchIn(Model):
    query: str = Field(min_length=2, max_length=SEARCH_QUERY_MAX)


class MentorSearchOut(Model):
    """Filters for GET /mentors, using only tags that exist and are active."""

    q: str | None
    pathway: int | None
    domain: int | None
    skill: int | None
    mode: Mode | None
    sort: MentorSort
    explanation: str


class MentorIdIn(Model):
    mentor_id: int


class SessionIdIn(Model):
    session_id: int


class MentorshipIdIn(Model):
    mentorship_id: int


class QuestionsOut(Model):
    questions: list[str]


class PolishIn(Model):
    text: str = Field(min_length=1, max_length=POLISH_TEXT_MAX)
    kind: PolishKind = PolishKind.MESSAGE


class PolishOut(Model):
    text: str
    # How the original might land badly, or that it shares contact details (R7). Null when it reads fine.
    warning: str | None


class ChatTurn(Model):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=CHAT_TURN_MAX)


class AssistantIn(Model):
    messages: list[ChatTurn] = Field(min_length=1, max_length=CHAT_TURNS_MAX)

    @field_validator("messages")
    @classmethod
    def _ends_with_question(cls, turns: list[ChatTurn]) -> list[ChatTurn]:
        if turns[-1].role != "user":
            raise ValueError("The last message must be yours.")
        return turns


# Mentor


class DeclineNoteIn(Model):
    request_id: int
    reason: DeclineReason
    referred_mentor_id: int | None = None


class RequestIdIn(Model):
    request_id: int


class DigestItem(Model):
    request_id: int
    summary: str


class InboxDigestOut(Model):
    overview: str
    items: list[DigestItem]


class Referral(Model):
    mentor_id: int
    name: str
    reason: str


class ReferralOut(Model):
    suggestions: list[Referral]


# Both participants


class AgendaIn(Model):
    mentorship_id: int
    duration_min: int | None = None


class TranslateIn(Model):
    text: str = Field(min_length=1, max_length=TRANSLATE_TEXT_MAX)
    language: str = Field(min_length=2, max_length=LANGUAGE_MAX)


class RepliesOut(Model):
    replies: list[str]


# Admin


class BriefingIn(Model):
    period: InsightsPeriod = InsightsPeriod.ALL
    # Ask something about the numbers instead of getting the usual briefing.
    question: str | None = Field(default=None, max_length=QUESTION_MAX)


class TagMerge(Model):
    tag_ids: list[int]
    names: list[str]
    reason: str


class TagRetire(Model):
    tag_id: int
    name: str
    reason: str


class RelatedPair(Model):
    a: str
    b: str
    reason: str


class TagSuggestionsOut(Model):
    merge: list[TagMerge]
    retire: list[TagRetire]
    related: list[RelatedPair]


class RuleAdvice(Model):
    key: str
    current: int
    suggested: int
    reason: str


class RulesAdviceOut(Model):
    advice: list[RuleAdvice]


class UserIdIn(Model):
    user_id: int


class ChecklistOut(Model):
    summary: str
    checks: list[str]


class ReportIdIn(Model):
    report_id: int


class TriageOut(Model):
    summary: str
    urgency: Urgency
    reason: str


class AuditExplainIn(Model):
    entity_type: AuditEntity
    entity_id: int


class ProviderInfo(Model):
    name: str
    model: str


class DayCalls(Model):
    date: date
    calls: int


class FeatureCalls(Model):
    feature: str
    calls: int


class AiUsageOut(Model):
    enabled: bool
    daily_limit: int
    providers: list[ProviderInfo]
    days: list[DayCalls]
    features: list[FeatureCalls]


class PingOut(Model):
    name: str
    model: str
    ok: bool
    ms: int
    error: str | None


class AiTestOut(Model):
    results: list[PingOut]
