"""AI writing help: the daily limit, every feature's checks and output, and the provider client.

A fake provider stands in for the AI, so the tests never touch the network. They check what reaches the prompt
(no email addresses, no other pair's data, no names in the admin's numbers) and that answers are cut and
checked before they're returned.
"""

import json
from collections.abc import Iterator
from typing import Any

import pytest
import requests
from fastapi import FastAPI

from app.modules.ai.client import AiUnavailable, OpenAICompatible, PingResult, Provider, providers_from
from app.modules.ai.service import _parse
from app.errors import ApiError
from tests.helpers import expect_error, make_settings
from tests.world import World

AI = "/api/v1/ai"
ADMIN_AI = "/api/v1/admin/ai"


class FakeAi:
    """Answers with what the test queued, in order, and keeps every chat it was sent."""

    def __init__(self) -> None:
        self.answers: list[Any] = []
        self.chats: list[list[dict[str, str]]] = []
        self.fail = False
        self.providers = [Provider("https://fake.ai/v1", "key", "fake-model")]

    def say(self, *answers: Any) -> None:
        self.answers.extend(answers)

    def complete(self, chat: list[dict[str, str]], *, max_tokens: int, json: bool = False) -> str:  # noqa: A002
        self.chats.append(chat)
        if self.fail or not self.answers:
            raise AiUnavailable("down")
        answer = self.answers.pop(0)
        return answer if isinstance(answer, str) else _dumps(answer)

    def ping(self) -> list[PingResult]:
        return [PingResult("fake.ai", "fake-model", True, 5, None)]

    @property
    def prompt(self) -> str:
        """Everything in the last chat, as one text."""
        return "\n".join(turn["content"] for turn in self.chats[-1])


def _dumps(value: Any) -> str:
    return json.dumps(value)


@pytest.fixture
def ai(app: FastAPI) -> Iterator[FakeAi]:
    fake = FakeAi()
    app.state.ai = fake
    yield fake


def _pair(world: World) -> tuple[Any, int, Any, int]:
    mentor, mentor_id = world.mentor("Meera Iyer", tags=["Job", "Data science", "Python"])
    student, student_id = world.student(tags=["Job", "Data science"])
    return student, student_id, mentor, mentor_id


# ---- Status, limits and errors ----------------------------------------------------------------------------


def test_status_says_off_and_every_feature_refuses_without_a_provider(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    ai.providers = []
    assert student.get(f"{AI}/status").json() == {"enabled": False, "daily_limit": 30, "used_today": 0}
    expect_error(student.post(f"{AI}/polish", json={"text": "Hello there"}), 503, "AI_OFF")
    assert ai.chats == []


def test_only_answers_count_towards_the_daily_limit(app: FastAPI, world: World, ai: FakeAi) -> None:
    app.state.settings = make_settings(ai_daily_limit=2)
    student, *_ = _pair(world)
    ai.fail = True
    expect_error(student.post(f"{AI}/polish", json={"text": "Hi"}), 503, "AI_UNAVAILABLE")
    assert student.get(f"{AI}/status").json()["used_today"] == 0
    ai.fail = False
    ai.say({"text": "Hello!", "warning": None}, {"text": "Hello again!", "warning": None})
    assert student.post(f"{AI}/polish", json={"text": "Hi"}).status_code == 200
    assert student.post(f"{AI}/polish", json={"text": "Hi"}).status_code == 200
    assert student.get(f"{AI}/status").json() == {"enabled": True, "daily_limit": 2, "used_today": 2}
    expect_error(student.post(f"{AI}/polish", json={"text": "Hi"}), 429, "AI_LIMIT")


def test_an_answer_that_isnt_json_is_refused_without_counting(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    ai.say("Sorry, I can't do that.")
    expect_error(student.post(f"{AI}/polish", json={"text": "Hi"}), 503, "AI_UNAVAILABLE")


def test_json_is_found_inside_a_code_fence_or_a_sentence() -> None:
    assert _parse('```json\n{"a": 1}\n```') == {"a": 1}
    assert _parse('Here you go: {"a": [1, 2]} hope it helps') == {"a": [1, 2]}
    with pytest.raises(ApiError):
        _parse("[1, 2]")


# ---- Students ----------------------------------------------------------------------------------------------


def test_request_coach_rewrites_the_request_and_picks_a_pathway(world: World, ai: FakeAi) -> None:
    student, _, _, mentor_id = _pair(world)
    ai.say({"already_tried": "I read guides.", "question": "Q" * 900, "decision": "job", "tips": ["Add a date", 5, "x" * 300]})
    body = {"mentor_id": mentor_id, "already_tried": "read stuff", "question": "what do i do"}
    answer = student.post(f"{AI}/request-coach", json=body).json()
    assert answer["already_tried"] == "I read guides."
    assert len(answer["question"]) == 600  # question_max_chars
    assert answer["decision_tag_id"] == world.tags["Job"]
    assert answer["tips"] == ["Add a date", "5", "x" * 200]
    assert "@" not in ai.prompt and "Meera" in ai.prompt and "what do i do" in ai.prompt


def test_request_coach_improves_a_declined_request_of_your_own(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    other, other_id = world.mentor("Ravi Menon", tags=["Job"])
    request = world.sent(student, mentor_id)
    mentor.post(f"/api/v1/requests/{request['id']}/decline", json={"reason": "NO_TIME", "note": "Busy till March"})
    ai.say({"already_tried": "", "question": "", "decision": "nonsense", "tips": "not a list"})
    body = {"mentor_id": other_id, "decision_tag_id": world.tags["Job"], "previous_request_id": request["id"]}
    answer = student.post(f"{AI}/request-coach", json=body).json()
    assert answer == {"already_tried": "", "question": "", "decision_tag_id": world.tags["Job"], "tips": []}
    assert "no time right now" in ai.prompt and "Busy till March" in ai.prompt
    stranger, _ = world.student(email="23f1000999@ds.study.iitm.ac.in", name="Kiran Das")
    expect_error(stranger.post(f"{AI}/request-coach", json=body), 404, "NOT_FOUND")
    expect_error(mentor.post(f"{AI}/request-coach", json=body), 403, "FORBIDDEN")
    assert other is not None


def test_profile_drafts_are_cut_to_the_field(world: World, ai: FakeAi) -> None:
    student, _, mentor, _ = _pair(world)
    ai.say("S" * 700, "E" * 1200)
    assert len(student.post(f"{AI}/profile-summary", json={"text": "I like data"}).json()["text"]) == 600
    assert "I like data" in ai.prompt
    assert len(mentor.post(f"{AI}/mentor-profile", json={}).json()["text"]) == 1000
    assert "Data Analyst at Acme Analytics" in ai.prompt


def test_profile_tags_suggest_listed_tags_with_a_reason(world: World, ai: FakeAi) -> None:
    student, _, mentor, _ = _pair(world)
    ai.say({"suggestions": [{"name": "python", "why": "You mention Python."}, {"name": "Job", "why": "Already have"}, {"name": "Astrology"}, "junk"]})
    assert student.post(f"{AI}/profile-tags", json={"text": "I code in Python"}).json() == {
        "suggestions": [{"tag_id": world.tags["Python"], "name": "Python", "type": "SKILL", "why": "You mention Python."}]
    }
    assert "I code in Python" in ai.prompt and "Astrology" not in ai.prompt
    ai.say({"suggestions": [{"name": "SQL", "why": "Dashboards use SQL."}]})
    assert mentor.post(f"{AI}/profile-tags", json={}).json()["suggestions"][0]["name"] == "SQL"
    assert "Two years building dashboards" in ai.prompt  # Their saved experience.


def test_mentor_search_uses_only_tags_that_exist(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    ai.say({"q": "analyst", "pathway": "JOB", "domain": "Astrology", "skill": "python", "mode": "ongoing", "sort": "free", "explanation": "Data jobs."})
    answer = student.post(f"{AI}/mentor-search", json={"query": "someone in data jobs who uses python"}).json()
    assert answer == {
        "q": "analyst",
        "pathway": world.tags["Job"],
        "domain": None,
        "skill": world.tags["Python"],
        "mode": "ONGOING",
        "sort": "free",
        "explanation": "Data jobs.",
    }
    ai.say({"mode": "weekly", "sort": "random"})
    answer = student.post(f"{AI}/mentor-search", json={"query": "anyone"}).json()
    assert (answer["q"], answer["mode"], answer["sort"]) == (None, None, "best")
    assert answer["explanation"] == "Searching with the filters below."


def test_why_mentor_explains_from_both_profiles(world: World, ai: FakeAi) -> None:
    student, _, _, mentor_id = _pair(world)
    ai.say("You both care about data science.")
    assert student.post(f"{AI}/why-mentor", json={"mentor_id": mentor_id}).json() == {"text": "You both care about data science."}
    assert "Data science" in ai.prompt and "@" not in ai.prompt


def test_polish_warns_and_keeps_to_the_field(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    ai.say({"text": "F" * 900, "warning": "none"}, {"text": "", "warning": "It shares a phone number."})
    assert student.post(f"{AI}/polish", json={"text": "great session", "kind": "FEEDBACK"}).json() == {"text": "F" * 500, "warning": None}
    answer = student.post(f"{AI}/polish", json={"text": "call me on 98400 12345"}).json()
    assert answer == {"text": "call me on 98400 12345", "warning": "It shares a phone number."}


def test_assistant_keeps_the_conversation_and_knows_the_role(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    turns = [{"role": "user", "content": "How do I find a mentor?"}, {"role": "assistant", "content": "Use Find mentors."}]
    expect_error(student.post(f"{AI}/assistant", json={"messages": turns}), 400, "VALIDATION", "messages")
    ai.say("Up to 3 pending requests.")
    turns.append({"role": "user", "content": "How many can I send?"})
    assert student.post(f"{AI}/assistant", json={"messages": turns}).json() == {"text": "Up to 3 pending requests."}
    chat = ai.chats[-1]
    assert "The person is a student" in chat[1]["content"] and "at most 3 pending requests" in chat[1]["content"]
    assert [turn["content"] for turn in chat[-3:]] == ["How do I find a mentor?", "Use Find mentors.", "How many can I send?"]


def test_translate(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    ai.say("नमस्ते")
    assert student.post(f"{AI}/translate", json={"text": "Hello", "language": "Hindi"}).json() == {"text": "नमस्ते"}


# ---- Inside a mentorship -----------------------------------------------------------------------------------


def test_session_help_needs_your_own_session_and_notes(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    mentorship_id = world.mentorship(student, mentor, mentor_id, mode="ONGOING")
    session_id = world.proposed(student, mentorship_id)
    stranger, _ = world.student(email="23f1000999@ds.study.iitm.ac.in", name="Kiran Das")

    expect_error(student.post(f"{AI}/session-notes", json={"session_id": session_id}), 400, "VALIDATION")
    student.patch(f"/api/v1/sessions/{session_id}", json={"shared_notes": "Apply to 5 analyst roles by Friday."})
    ai.say("Key points: apply.")
    assert mentor.post(f"{AI}/session-notes", json={"session_id": session_id}).json() == {"text": "Key points: apply."}
    assert "You are writing for the mentor. The other person is Asha." in ai.prompt
    expect_error(stranger.post(f"{AI}/session-notes", json={"session_id": session_id}), 404, "NOT_FOUND")
    expect_error(student.post(f"{AI}/session-notes", json={"session_id": 999}), 404, "NOT_FOUND")

    ai.say({"questions": ["What should I learn first?", "", "How long?"]})
    assert student.post(f"{AI}/session-prep", json={"session_id": session_id}).json() == {
        "questions": ["What should I learn first?", "How long?"]
    }
    ai.say("A" * 600)
    assert len(student.post(f"{AI}/session-agenda", json={"mentorship_id": mentorship_id, "duration_min": 30}).json()["text"]) == 500
    assert "30-minute" in ai.prompt and "Apply to 5 analyst roles" in ai.prompt
    expect_error(stranger.post(f"{AI}/session-agenda", json={"mentorship_id": mentorship_id}), 404, "NOT_FOUND")
    ai.say("Covered the job search.")
    assert student.post(f"{AI}/progress-recap", json={"mentorship_id": mentorship_id}).json() == {"text": "Covered the job search."}


def test_smart_replies_read_the_latest_messages(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    mentorship_id = world.mentorship(student, mentor, mentor_id)
    ai.say({"replies": ["Hi Meera!"]})
    assert student.post(f"{AI}/smart-replies", json={"mentorship_id": mentorship_id}).json() == {"replies": ["Hi Meera!"]}
    assert "None yet" in ai.prompt
    mentor.post(f"/api/v1/mentorships/{mentorship_id}/messages", json={"body": "When are you free?"})
    ai.say({"replies": ["Tomorrow", "Friday", "Monday", "Never"]})
    assert student.post(f"{AI}/smart-replies", json={"mentorship_id": mentorship_id}).json()["replies"] == ["Tomorrow", "Friday", "Monday"]
    assert "Meera: <data>When are you free?</data>" in ai.prompt


def test_welcome_message_is_for_the_mentor(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    mentorship_id = world.mentorship(student, mentor, mentor_id)
    expect_error(student.post(f"{AI}/welcome-message", json={"mentorship_id": mentorship_id}), 403, "FORBIDDEN")
    ai.say("Welcome, Asha!")
    assert mentor.post(f"{AI}/welcome-message", json={"mentorship_id": mentorship_id}).json() == {"text": "Welcome, Asha!"}


# ---- Mentors -----------------------------------------------------------------------------------------------


def test_decline_note_is_only_for_requests_sent_to_you(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    other, other_id = world.mentor("Ravi Menon", tags=["Job"])
    request = world.sent(student, mentor_id)
    body = {"request_id": request["id"], "reason": "OUTSIDE_EXPERIENCE", "referred_mentor_id": other_id}
    expect_error(other.post(f"{AI}/decline-note", json=body), 404, "NOT_FOUND")
    ai.say("N" * 400)
    assert len(mentor.post(f"{AI}/decline-note", json=body).json()["text"]) == 300
    assert "suggesting Ravi instead" in ai.prompt and "outside the mentor's experience" in ai.prompt


def test_inbox_digest_skips_the_ai_when_nothing_is_waiting(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    assert mentor.post(f"{AI}/inbox-digest").json() == {"overview": "No requests are waiting for you.", "items": []}
    assert ai.chats == []
    request = world.sent(student, mentor_id)
    ai.say({"overview": "", "items": [{"request_id": request["id"], "summary": "Asha: job vs master's."}, {"request_id": 999, "summary": "x"}, "junk"]})
    assert mentor.post(f"{AI}/inbox-digest").json() == {
        "overview": "1 requests are waiting for you.",
        "items": [{"request_id": request["id"], "summary": "Asha: job vs master's."}],
    }


def test_referral_picks_only_open_mentors_on_the_pathway(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    request = world.sent(student, mentor_id)
    assert mentor.post(f"{AI}/referral", json={"request_id": request["id"]}).json() == {"suggestions": []}
    _, ravi = world.mentor("Ravi Menon", tags=["Job"])
    world.mentor("Full Mentor", tags=["Job"], accepting=False)
    ai.say({"suggestions": [{"mentor_id": ravi, "reason": "Analytics hiring"}, {"mentor_id": ravi, "reason": "again"}, {"mentor_id": 999}]})
    assert mentor.post(f"{AI}/referral", json={"request_id": request["id"]}).json() == {
        "suggestions": [{"mentor_id": ravi, "name": "Ravi Menon", "reason": "Analytics hiring"}]
    }
    assert "Full Mentor" not in ai.prompt


# ---- Admins ------------------------------------------------------------------------------------------------


def test_admin_features_are_for_admins_only(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    expect_error(student.post(f"{ADMIN_AI}/briefing", json={}), 403, "FORBIDDEN")
    expect_error(student.get(f"{ADMIN_AI}/usage"), 403, "FORBIDDEN")


def test_briefing_sends_counts_but_no_names(world: World, ai: FakeAi) -> None:
    student, _, mentor, mentor_id = _pair(world)
    world.mentorship(student, mentor, mentor_id)
    ai.say("Going well: 1 request accepted.", "Yes: 1 of 1.")
    assert world.admin.post(f"{ADMIN_AI}/briefing", json={"period": "30d"}).json() == {"text": "Going well: 1 request accepted."}
    assert '"accepted":1' in ai.prompt and "Meera" not in ai.prompt and "Asha" not in ai.prompt and "@" not in ai.prompt
    world.admin.post(f"{ADMIN_AI}/briefing", json={"question": "Were requests accepted?"})
    assert "Were requests accepted?" in ai.prompt


def test_recruiting_note_only_asks_the_ai_when_there_is_a_gap(world: World, ai: FakeAi) -> None:
    assert "no gap" in world.admin.post(f"{ADMIN_AI}/recruiting-note").json()["text"]
    assert ai.chats == []
    world.student(tags=["Research", "Finance"])
    ai.say("Alumni in research, we need you!")
    assert world.admin.post(f"{ADMIN_AI}/recruiting-note").json() == {"text": "Alumni in research, we need you!"}
    assert "Research: 1 students" in ai.prompt


def test_tag_suggestions_are_checked_against_the_tags(world: World, ai: FakeAi) -> None:
    ai.say(
        {
            "merge": [
                {"tag_ids": [world.tags["Python"], world.tags["SQL"]], "reason": "Both code"},
                {"tag_ids": [world.tags["Python"], world.tags["Job"]], "reason": "Different types"},
                {"tag_ids": [world.tags["SQL"]], "reason": "Alone"},
            ],
            "retire": [{"tag_id": world.tags["Finance"], "reason": "Unused"}, {"tag_id": 999}],
            "related": [{"a": "data science", "b": "Finance", "reason": "Quant roles"}, {"a": "Job", "b": "job"}, {"a": "X", "b": "Job"}],
        }
    )
    assert world.admin.post(f"{ADMIN_AI}/tag-suggestions").json() == {
        "merge": [{"tag_ids": [world.tags["Python"], world.tags["SQL"]], "names": ["Python", "SQL"], "reason": "Both code"}],
        "retire": [{"tag_id": world.tags["Finance"], "name": "Finance", "reason": "Unused"}],
        "related": [{"a": "Data science", "b": "Finance", "reason": "Quant roles"}],
    }


def test_rules_advice_keeps_to_real_settings_and_allowed_values(world: World, ai: FakeAi) -> None:
    ai.say(
        {
            "advice": [
                {"key": "default_capacity", "suggested": 3, "reason": "Mentors are full"},
                {"key": "default_capacity", "suggested": 2, "reason": "Same as now"},
                {"key": "auto_verify_students", "suggested": 1},
                {"key": "max_capacity", "suggested": 5000},
                {"key": "made_up", "suggested": 4},
            ]
        }
    )
    assert world.admin.post(f"{ADMIN_AI}/rules-advice").json() == {
        "advice": [{"key": "default_capacity", "current": 2, "suggested": 3, "reason": "Mentors are full"}]
    }


def test_verification_check_reads_the_queue_only(world: World, ai: FakeAi) -> None:
    _, pending = world.mentor("New Mentor", tags=["Job", "Data science"], verify=False)
    _, verified = world.mentor("Old Mentor")
    expect_error(world.admin.post(f"{ADMIN_AI}/verification-check", json={"user_id": verified}), 404, "NOT_FOUND")
    ai.say({"summary": "A data analyst.", "checks": ["Ask for the graduation year proof"]})
    answer = world.admin.post(f"{ADMIN_AI}/verification-check", json={"user_id": pending}).json()
    assert answer == {"summary": "A data analyst.", "checks": ["Ask for the graduation year proof"]}
    assert "mentor account" in ai.prompt


def test_report_triage_suggests_an_urgency(world: World, ai: FakeAi) -> None:
    student, _, _, mentor_id = _pair(world)
    report = student.post("/api/v1/reports", json={"reported_user_id": mentor_id, "reason": "They were rude to me in a call."}).json()
    expect_error(world.admin.post(f"{ADMIN_AI}/report-triage", json={"report_id": 999}), 404, "NOT_FOUND")
    ai.say({"summary": "Rudeness in a call.", "urgency": "extreme", "reason": "Behaviour"})
    answer = world.admin.post(f"{ADMIN_AI}/report-triage", json={"report_id": report["id"]}).json()
    assert answer == {"summary": "Rudeness in a call.", "urgency": "MEDIUM", "reason": "Behaviour"}
    assert "from a student about a mentor" in ai.prompt and "Meera" not in ai.prompt


def test_audit_explain_reads_one_records_history(world: World, ai: FakeAi) -> None:
    _, mentor_id = world.mentor("Meera Iyer")
    assert world.admin.post(f"{ADMIN_AI}/audit-explain", json={"entity_type": "REPORT", "entity_id": 1}).json() == {
        "text": "There's no history for that record yet."
    }
    ai.say("They applied, then an admin verified them.")
    answer = world.admin.post(f"{ADMIN_AI}/audit-explain", json={"entity_type": "USER", "entity_id": mentor_id})
    assert answer.json() == {"text": "They applied, then an admin verified them."}
    assert "by admin: VERIFY PENDING → VERIFIED" in ai.prompt


def test_usage_and_connection_test(world: World, ai: FakeAi) -> None:
    student, *_ = _pair(world)
    ai.say("Hi", "Hello")
    student.post(f"{AI}/translate", json={"text": "Hi", "language": "Tamil"})
    student.post(f"{AI}/translate", json={"text": "Hi", "language": "Tamil"})
    usage = world.admin.get(f"{ADMIN_AI}/usage").json()
    assert usage["enabled"] is True and usage["providers"] == [{"name": "fake.ai", "model": "fake-model"}]
    assert len(usage["days"]) == 14 and usage["days"][-1]["calls"] == 2 and usage["days"][0]["calls"] == 0
    assert usage["features"] == [{"feature": "translate", "calls": 2}]
    assert world.admin.post(f"{ADMIN_AI}/test").json() == {
        "results": [{"name": "fake.ai", "model": "fake-model", "ok": True, "ms": 5, "error": None}]
    }


# ---- The provider client -----------------------------------------------------------------------------------


class FakeResponse:
    def __init__(self, status: int, body: Any = None) -> None:
        self.status_code = status
        self._body = body

    def json(self) -> Any:
        if isinstance(self._body, Exception):
            raise self._body
        return self._body


def _answer(text: Any) -> dict:
    return {"choices": [{"message": {"content": text}}]}


def test_client_falls_back_when_the_main_provider_fails() -> None:
    sent: list[tuple[str, dict]] = []
    replies: list[Any] = [FakeResponse(429), FakeResponse(200, _answer("  OK  "))]

    def post(url: str, *, json: dict, headers: dict, timeout: float) -> Any:  # noqa: A002
        sent.append((url, json))
        reply = replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply

    main = Provider("https://api.groq.com/openai/v1/", "k1", "gpt-oss", "low")
    backup = Provider("https://generativelanguage.googleapis.com/v1beta/openai", "k2", "gemini")
    client = OpenAICompatible([main, backup], 5, post)
    assert client.complete([{"role": "user", "content": "hi"}], max_tokens=50, json=True) == "OK"
    assert sent[0][0] == "https://api.groq.com/openai/v1/chat/completions"
    assert sent[0][1]["reasoning_effort"] == "low" and sent[0][1]["response_format"] == {"type": "json_object"}
    assert "reasoning_effort" not in sent[1][1] and sent[1][1]["model"] == "gemini"

    replies[:] = [FakeResponse(200, _answer(None)), FakeResponse(200, ValueError("not json"))]
    with pytest.raises(AiUnavailable):
        client.complete([], max_tokens=10)

    replies[:] = [requests.Timeout(), FakeResponse(200, {"choices": []})]
    results = client.ping()
    assert [(r.name, r.ok, r.error) for r in results] == [
        ("api.groq.com", False, "timed out"),
        ("generativelanguage.googleapis.com", False, "unexpected response"),
    ]
    replies[:] = [requests.ConnectionError(), FakeResponse(200, _answer("OK"))]
    assert [(r.ok, r.error) for r in client.ping()] == [(False, "couldn't connect"), (True, None)]


def test_providers_need_an_address_a_key_and_a_model() -> None:
    assert providers_from(make_settings()) == []
    settings = make_settings(ai_base_url="https://api.groq.com/openai/v1", ai_api_key="k", ai_model="m", ai_fallback_base_url="https://x")
    assert [p.name for p in providers_from(settings)] == ["api.groq.com"]
