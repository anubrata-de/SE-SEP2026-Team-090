"""E5: feedback after a session (R8) and what a mentor learns from it (D-07)."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.common.clock import clock
from app.modules.sessions.constants import SessionStatus
from app.modules.sessions.models import Feedback, MentoringSession
from tests.helpers import OTHER_STUDENT_EMAIL, expect_error
from tests.world import World

SUMMARY = "/api/v1/me/feedback-summary"


def _held(world: World, student: TestClient, mentor: TestClient, mentorship_id: int) -> int:
    """A session that was agreed, took place and was marked complete."""
    session_id = world.proposed(student, mentorship_id, hours=1)
    assert mentor.post(f"/api/v1/sessions/{session_id}/confirm", json={}).status_code == 200
    clock.advance(hours=2)
    assert student.post(f"/api/v1/sessions/{session_id}/complete", json={}).status_code == 200
    return session_id


def _rate(client: TestClient, session_id: int, rating: object = 5, **body: object):  # type: ignore[no-untyped-def]
    return client.post(f"/api/v1/sessions/{session_id}/feedback", json={"rating": rating, **body})


def test_each_participant_rates_a_completed_session_once(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    session_id = _held(world, student, meera, mentorship_id)
    link = f"/mentorships/{mentorship_id}"
    for client in (student, meera):
        notes = [n for n in client.get("/api/v1/me/notifications").json() if n["type"] == "FEEDBACK_OPEN"]
        assert [(n["title"], n["body"], n["link"]) for n in notes] == [("How useful was the session?", "Feedback is open for 14 days.", link)]

    response = _rate(student, session_id, 4, comment="  Very clear. " + "x" * 600)
    assert response.status_code == 201, response.text
    feedback = response.json()["feedback"]
    assert (feedback["open"], feedback["mine"]["rating"], len(feedback["mine"]["comment"])) == (False, 4, 500)
    expect_error(_rate(student, session_id, 5), 409, "FEEDBACK_EXISTS")

    # The mentor still has their own to give, and can't see the student's.
    [seen] = meera.get(f"/api/v1/mentorships/{mentorship_id}/sessions").json()
    assert (seen["feedback"]["open"], seen["feedback"]["mine"]) == (True, None)
    assert "Very clear" not in meera.get(f"/api/v1/mentorships/{mentorship_id}/sessions").text
    assert _rate(meera, session_id, 5).json()["feedback"]["mine"]["comment"] == ""


@pytest.mark.parametrize("rating", [0, 6, 4.5, None, "great"])
def test_a_rating_is_a_whole_number_from_1_to_5(world: World, rating: object) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    session_id = _held(world, student, meera, world.mentorship(student, meera, meera_id))
    expect_error(_rate(student, session_id, rating), 400, "VALIDATION", "rating")
    assert meera.get(SUMMARY).json()["count"] == 0


@pytest.mark.parametrize("status", [s for s in SessionStatus if s != SessionStatus.COMPLETED])
def test_only_completed_sessions_take_feedback(world: World, status: SessionStatus) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    session_id = world.proposed(student, world.mentorship(student, meera, meera_id))
    world.set_row(MentoringSession, session_id, status=status)
    expect_error(_rate(student, session_id), 409, "INVALID_TRANSITION")


def test_feedback_closes_after_the_window(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id)
    session_id = _held(world, student, meera, mentorship_id)
    clock.advance(days=13, hours=23)
    assert _rate(student, session_id).status_code == 201
    clock.advance(hours=2)
    refused = expect_error(_rate(meera, session_id), 409, "FEEDBACK_CLOSED")
    assert refused["message"] == "Feedback closes 14 days after a session."
    [seen] = meera.get(f"/api/v1/mentorships/{mentorship_id}/sessions").json()
    assert seen["feedback"]["open"] is False

    world.admin.put("/api/v1/admin/settings", json={"feedback_window_days": 20})  # R14
    assert _rate(meera, session_id).status_code == 201


def test_a_mentor_sees_an_average_only_after_three_ratings_by_students(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    vikram, vikram_id = world.mentor("Vikram Rao")
    student, _ = world.student()
    other, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    first = world.mentorship(student, meera, meera_id, mode="ONGOING")
    second = world.mentorship(other, meera, meera_id, mode="ONGOING")
    elsewhere = world.mentorship(student, vikram, vikram_id)
    assert _rate(student, _held(world, student, vikram, elsewhere), 1).status_code == 201  # Another mentor's rating.

    for expected, (client, mentorship_id, rating) in enumerate([(student, first, 4), (other, second, 4)], start=1):
        session_id = _held(world, client, meera, mentorship_id)
        _rate(client, session_id, rating)
        _rate(meera, session_id, 1)  # What the mentor gives doesn't count towards their own average.
        assert meera.get(SUMMARY).json() == {"count": expected, "average": None, "min_count": 3}  # D-07
    assert student.get(f"/api/v1/mentors/{meera_id}").json()["rating"]["average"] is None

    _rate(student, _held(world, student, meera, first), 4)
    assert meera.get(SUMMARY).json() == {"count": 3, "average": 4.0, "min_count": 3}
    _rate(student, _held(world, student, meera, first), 5)
    summary = {"count": 4, "average": 4.3, "min_count": 3}  # 4.25, rounded up as the frontend does.
    assert meera.get(SUMMARY).json() == summary
    assert student.get(f"/api/v1/mentors/{meera_id}").json()["rating"] == summary

    expect_error(student.get(SUMMARY), 403, "FORBIDDEN")
    expect_error(world.admin.get(SUMMARY), 403, "FORBIDDEN")


def test_the_database_refuses_a_second_rating_too(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, student_id = world.student()
    session_id = _held(world, student, meera, world.mentorship(student, meera, meera_id))
    _rate(student, session_id)
    with world.app.state.session_factory() as db, pytest.raises(IntegrityError):
        db.add(Feedback(session_id=session_id, given_by_id=student_id, rating=1))
        db.commit()
