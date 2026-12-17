"""AI writing help: the usage table, the features and their limits.

Every feature only drafts: a person reads, edits and saves the result themselves. A prompt carries only what the
caller can already see on their own screens, never an email address (R7), and admins' features read counts,
statuses and what was written for admins, never messages or notes (R9).
"""

from enum import StrEnum

AI_USAGE_TABLE = "ai_usage"
FEATURE_MAX = 40


class AiFeature(StrEnum):
    """One kind of AI help. The value is its path under /ai or /admin/ai, and what the usage table records."""

    REQUEST_COACH = "request-coach"
    PROFILE_SUMMARY = "profile-summary"
    MENTOR_SEARCH = "mentor-search"
    WHY_MENTOR = "why-mentor"
    SESSION_PREP = "session-prep"
    POLISH = "polish"
    ASSISTANT = "assistant"
    DECLINE_NOTE = "decline-note"
    INBOX_DIGEST = "inbox-digest"
    WELCOME_MESSAGE = "welcome-message"
    MENTOR_PROFILE = "mentor-profile"
    REFERRAL = "referral"
    SESSION_AGENDA = "session-agenda"
    SESSION_NOTES = "session-notes"
    PROGRESS_RECAP = "progress-recap"
    TRANSLATE = "translate"
    SMART_REPLIES = "smart-replies"
    BRIEFING = "briefing"
    RECRUITING_NOTE = "recruiting-note"
    TAG_SUGGESTIONS = "tag-suggestions"
    RULES_ADVICE = "rules-advice"
    VERIFICATION_CHECK = "verification-check"
    REPORT_TRIAGE = "report-triage"
    AUDIT_EXPLAIN = "audit-explain"
    PROFILE_TAGS = "profile-tags"


class PolishKind(StrEnum):
    MESSAGE = "MESSAGE"
    FEEDBACK = "FEEDBACK"
    NOTES = "NOTES"


class Urgency(StrEnum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"


# Inputs people type into an AI box.
SEARCH_QUERY_MAX = 200
POLISH_TEXT_MAX = 4000
TRANSLATE_TEXT_MAX = 4000
LANGUAGE_MAX = 40
QUESTION_MAX = 300  # The admin's question about the insights.
CHAT_TURN_MAX = 1000
CHAT_TURNS_MAX = 8  # The assistant reads the last few turns, which the browser keeps.

# What comes back, cut to fit the fields it's meant for.
TIP_MAX, TIPS_MAX = 200, 4
SHORT_TEXT_MAX = 600
LONG_TEXT_MAX = 2000
REPLY_MAX, REPLIES_MAX = 300, 3
PREP_QUESTIONS_MAX = 5
REFERRALS_MAX = 3
DIGEST_LINE_MAX = 160
SUGGESTIONS_MAX = 6
CHECKS_MAX = 6

# Context sent with a prompt, kept small for free-tier token limits.
RECENT_MESSAGES = 12
AUDIT_ROWS = 40
REFERRAL_CANDIDATES = 25
USAGE_DAYS = 14
USAGE_FEATURE_DAYS = 30
