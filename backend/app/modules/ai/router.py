"""AI writing help for students and mentors (/ai/...). Every answer is a draft for the caller to edit.

Each route checks the same things as the screen it helps with: another pair's mentorship or session is 404.
A route answers 503 AI_OFF when no provider is set up, 429 AI_LIMIT after the daily limit (AI_DAILY_LIMIT),
and 503 AI_UNAVAILABLE when every provider is busy or out of free quota.
"""

from fastapi import APIRouter

from app.deps import AiDep, DbDep, SettingsDep
from app.middlewares.auth import AnyRole, MentorUser, StudentOrMentor, StudentUser
from app.modules.ai import service as ai_service
from app.modules.ai.schemas import (
    AgendaIn,
    AiStatus,
    AssistantIn,
    DeclineNoteIn,
    DraftIn,
    InboxDigestOut,
    MentorIdIn,
    MentorSearchIn,
    MentorSearchOut,
    MentorshipIdIn,
    PolishIn,
    PolishOut,
    ProfileTagsOut,
    QuestionsOut,
    ReferralOut,
    RepliesOut,
    RequestCoachIn,
    RequestCoachOut,
    RequestIdIn,
    SessionIdIn,
    TextOut,
    TranslateIn,
)

router = APIRouter(prefix="/ai", tags=["ai"])


@router.get("/status")
def get_status(user: AnyRole, db: DbDep, settings: SettingsDep, ai: AiDep) -> AiStatus:
    """Whether AI help is on, and how much of today's limit you've used. The frontend hides AI buttons when off."""
    return ai_service.status(db, settings, ai, user)


@router.post("/request-coach")
def request_coach(body: RequestCoachIn, user: StudentUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> RequestCoachOut:
    """Rewrites your request to a mentor so it's clear and specific, picks the decision pathway and gives tips.
    With `previous_request_id`, improves on your declined or expired request."""
    return ai_service.request_coach(db, settings, ai, user, body)


@router.post("/profile-summary")
def profile_summary(body: DraftIn, user: StudentUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Drafts your profile summary (at most 600 characters) from your profile, improving on `text` if given."""
    return ai_service.profile_summary(db, settings, ai, user, body)


@router.post("/profile-tags")
def profile_tags(body: DraftIn, user: StudentOrMentor, db: DbDep, settings: SettingsDep, ai: AiDep) -> ProfileTagsOut:
    """Tags from the shared lists that fit your profile, each with a one-line reason drawn from what you wrote
    (`text`, or your saved summary or experience). Tags you already have are left out."""
    return ai_service.profile_tags(db, settings, ai, user, body)


@router.post("/mentor-search")
def mentor_search(body: MentorSearchIn, user: AnyRole, db: DbDep, settings: SettingsDep, ai: AiDep) -> MentorSearchOut:
    """Turns a search in your own words into GET /mentors filters, using only active tags."""
    return ai_service.mentor_search(db, settings, ai, user, body.query)


@router.post("/why-mentor")
def why_mentor(body: MentorIdIn, user: StudentUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Explains how a mentor could help you, from their public profile and yours."""
    return ai_service.why_mentor(db, settings, ai, user, body.mentor_id)


@router.post("/session-prep")
def session_prep(body: SessionIdIn, user: StudentOrMentor, db: DbDep, settings: SettingsDep, ai: AiDep) -> QuestionsOut:
    """Questions to prepare for one of your sessions."""
    return ai_service.session_prep(db, settings, ai, user, body.session_id)


@router.post("/polish")
def polish(body: PolishIn, user: StudentOrMentor, db: DbDep, settings: SettingsDep, ai: AiDep) -> PolishOut:
    """Improves your message, feedback or notes, and warns if the original might land badly or shares contact
    details."""
    return ai_service.polish(db, settings, ai, user, body)


@router.post("/assistant")
def assistant(body: AssistantIn, user: AnyRole, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Answers questions about using Mentor Connect, and students' general career questions. The browser keeps the
    conversation and sends its last few turns."""
    return ai_service.assistant(db, settings, ai, user, body)


@router.post("/session-agenda")
def session_agenda(body: AgendaIn, user: StudentOrMentor, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Drafts the next session's agenda (at most 500 characters) from the request and the sessions so far."""
    return ai_service.session_agenda(db, settings, ai, user, body)


@router.post("/session-notes")
def session_notes(body: SessionIdIn, user: StudentOrMentor, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Turns a session's shared notes into key points and next steps. 400 if there are no notes yet."""
    return ai_service.session_notes(db, settings, ai, user, body.session_id)


@router.post("/progress-recap")
def progress_recap(body: MentorshipIdIn, user: StudentOrMentor, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """What one of your mentorships has covered so far, and what's still open."""
    return ai_service.progress_recap(db, settings, ai, user, body.mentorship_id)


@router.post("/translate")
def translate(body: TranslateIn, user: AnyRole, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Translates text you can see into another language."""
    return ai_service.translate(db, settings, ai, user, body)


@router.post("/smart-replies")
def smart_replies(body: MentorshipIdIn, user: StudentOrMentor, db: DbDep, settings: SettingsDep, ai: AiDep) -> RepliesOut:
    """Three short replies you could send next in one of your mentorships' threads."""
    return ai_service.smart_replies(db, settings, ai, user, body.mentorship_id)


@router.post("/decline-note")
def decline_note(body: DeclineNoteIn, user: MentorUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """A kind note (at most 300 characters) for declining a request sent to you."""
    return ai_service.decline_note(db, settings, ai, user, body)


@router.post("/inbox-digest")
def inbox_digest(user: MentorUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> InboxDigestOut:
    """A one-line summary of each request waiting for you, soonest to expire first. No AI call when there are none."""
    return ai_service.inbox_digest(db, settings, ai, user)


@router.post("/welcome-message")
def welcome_message(body: MentorshipIdIn, user: MentorUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Your first message to a student whose request you accepted."""
    return ai_service.welcome_message(db, settings, ai, user, body.mentorship_id)


@router.post("/mentor-profile")
def mentor_profile(body: DraftIn, user: MentorUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """Drafts your profile's experience section (at most 1000 characters), improving on `text` if given."""
    return ai_service.mentor_profile(db, settings, ai, user, body)


@router.post("/referral")
def referral(body: RequestIdIn, user: MentorUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> ReferralOut:
    """Up to three mentors with a free place on the request's pathway who fit a request sent to you."""
    return ai_service.referral(db, settings, ai, user, body.request_id)
