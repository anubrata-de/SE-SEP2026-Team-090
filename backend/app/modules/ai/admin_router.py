"""AI help for admins (/admin/ai/...). It reads counts, statuses, tags and what people wrote for admins
(applications and reports), never messages or notes (R9). It only suggests: the admin decides and acts."""

from fastapi import APIRouter

from app.deps import AiDep, DbDep, SettingsDep
from app.middlewares.auth import AdminUser
from app.modules.ai import service as ai_service
from app.modules.ai.schemas import (
    AiTestOut,
    AiUsageOut,
    AuditExplainIn,
    BriefingIn,
    ChecklistOut,
    ReportIdIn,
    RulesAdviceOut,
    TagSuggestionsOut,
    TextOut,
    TriageOut,
    UserIdIn,
)

router = APIRouter(prefix="/ai", tags=["ai"])


@router.post("/briefing")
def briefing(body: BriefingIn, admin: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """The insights in plain words with suggested actions, or an answer to `question`. Counts only: no names."""
    return ai_service.briefing(db, settings, ai, admin, body)


@router.post("/recruiting-note")
def recruiting_note(admin: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """A call-out to alumni for the areas where students have no mentor with room. No AI call when there's no gap."""
    return ai_service.recruiting_note(db, settings, ai, admin)


@router.post("/tag-suggestions")
def tag_suggestions(admin: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TagSuggestionsOut:
    """Tags that could be merged or retired, and related fields to consider for the matching table (D-18)."""
    return ai_service.tag_suggestions(db, settings, ai, admin)


@router.post("/rules-advice")
def rules_advice(admin: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> RulesAdviceOut:
    """Rule settings the numbers suggest changing. Save them on the settings page as usual."""
    return ai_service.rules_advice(db, settings, ai, admin)


@router.post("/verification-check")
def verification_check(body: UserIdIn, admin: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> ChecklistOut:
    """Things to check on an account waiting for verification. 404 unless it's in the queue."""
    return ai_service.verification_check(db, settings, ai, admin, body.user_id)


@router.post("/report-triage")
def report_triage(body: ReportIdIn, admin: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TriageOut:
    """A neutral summary of a report and a suggested urgency."""
    return ai_service.report_triage(db, settings, ai, admin, body.report_id)


@router.post("/audit-explain")
def audit_explain(body: AuditExplainIn, admin: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> TextOut:
    """One record's audit history in plain words. No AI call when there's none."""
    return ai_service.audit_explain(db, settings, ai, admin, body)


@router.get("/usage")
def get_usage(_: AdminUser, db: DbDep, settings: SettingsDep, ai: AiDep) -> AiUsageOut:
    """AI answers per day for the last 14 days and per feature for the last 30, and the providers set up."""
    return ai_service.usage(db, settings, ai)


@router.post("/test")
def test_providers(_: AdminUser, ai: AiDep) -> AiTestOut:
    """Asks each provider for a one-word answer, to check its key and model. Not counted as usage."""
    return ai_service.test_providers(ai)
