"""E6: the admin's insights (US-09, US-11), in counts and ratings only (D-12)."""

import csv
import io
from collections import Counter
from datetime import date, datetime, timedelta

import pytest

from app.common.clock import clock, utcnow
from app.modules.mentorships.models import Mentorship
from app.modules.requests.models import MentoringRequest
from tests.helpers import AVATAR, OTHER_STUDENT_EMAIL, STUDENT_EMAIL, THIRD_STUDENT_EMAIL, expect_error, sign_in
from tests.world import QUESTION, World

INSIGHTS = "/api/v1/admin/insights"
WITH_A_PERIOD = ["funnel", "response-times", "feedback", "performance", "export"]
ALL_INSIGHTS = [*WITH_A_PERIOD, "mentor-load", "unmet-demand", "activity"]


def _read(world: World, insight: str, period: str | None = None):  # type: ignore[no-untyped-def]
    response = world.admin.get(f"{INSIGHTS}/{insight}", params={"period": period} if period else {})
    assert response.status_code == 200, response.text
    return response.json()


# ---- Requests ----------------------------------------------------------------------------


def test_the_funnel_follows_requests_to_a_second_session(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", capacity=5)
    priya, priya_id = world.mentor("Priya Nair")
    asha, _ = world.student()
    ravi, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    tara, _ = world.student(email=THIRD_STUDENT_EMAIL, name="Tara Shah")

    ongoing = world.mentorship(asha, meera, meera_id, mode="ONGOING")
    world.held(asha, meera, ongoing)
    second = world.proposed(asha, ongoing)
    assert meera.post(f"/api/v1/sessions/{second}/confirm", json={}).status_code == 200
    assert asha.post(f"/api/v1/sessions/{second}/cancel", json={}).status_code == 200  # It was still agreed (R15).
    world.held(ravi, meera, world.mentorship(ravi, meera, meera_id))
    world.proposed(tara, world.mentorship(tara, meera, meera_id))  # Only proposed, so not agreed.
    declined = world.sent(asha, priya_id)
    assert priya.post(f"/api/v1/requests/{declined['id']}/decline", json={"reason": "NO_TIME"}).status_code == 200
    withdrawn = world.sent(ravi, priya_id)
    assert ravi.post(f"/api/v1/requests/{withdrawn['id']}/withdraw", json={}).status_code == 200
    world.sent(tara, priya_id)
    clock.advance(days=8)  # Reading the funnel expires it first (D-02).
    world.sent(ravi, priya_id)

    expected = {
        "requests": 7,
        "accepted": 3,
        "first_session": 2,
        "continued": 1,
        "outcomes": {"PENDING": 1, "ACCEPTED": 3, "DECLINED": 1, "WITHDRAWN": 1, "EXPIRED": 1, "CANCELLED": 0},
    }
    assert _read(world, "funnel") == expected
    assert _read(world, "funnel", "30d") == expected

    clock.advance(days=23)  # All but the last request are now more than 30 days old.
    recent = _read(world, "funnel", "30d")
    assert (recent["requests"], recent["accepted"], recent["first_session"], recent["continued"]) == (1, 0, 0, 0)
    assert recent["outcomes"]["EXPIRED"] == 1
    assert _read(world, "funnel", "term")["requests"] == 7
    clock.advance(days=90)
    assert _read(world, "funnel", "term")["requests"] == 1  # 121 days after the others, and 113 after the last.
    assert _read(world, "funnel", "all")["requests"] == 7


def test_response_times(world: World) -> None:
    assert _read(world, "response-times") == {
        "median_days": None,
        "buckets": [
            {"label": "Under 1 day", "count": 0},
            {"label": "1 to 3 days", "count": 0},
            {"label": "3 to 7 days", "count": 0},
            {"label": "No reply, expired", "count": 0},
        ],
    }

    student, _ = world.student()
    names = ["Anil", "Bina", "Chitra", "Dev", "Esha"]
    for name, hours in zip(names, [6, 24, 36, 72, None], strict=True):
        mentor, mentor_id = world.mentor(name)
        request_id = world.sent(student, mentor_id)["id"]
        if hours is None:
            continue
        reply = {"reason": "NO_TIME"} if name == "Dev" else {}
        assert mentor.post(f"/api/v1/requests/{request_id}/{'decline' if reply else 'accept'}", json=reply).status_code == 200
        sent_at = utcnow() - timedelta(days=5)
        world.set_row(MentoringRequest, request_id, created_at=sent_at, decided_at=sent_at + timedelta(hours=hours))
    clock.advance(days=8)

    times = _read(world, "response-times")
    assert times["median_days"] == 1.3  # 1.25, between 24 and 36 hours, rounded up as the frontend does.
    assert [bucket["count"] for bucket in times["buckets"]] == [1, 2, 1, 1]  # Exactly 1 and 3 days start a new group.
    clock.advance(days=20)  # 33 days after the answered ones, 28 after the expired one.
    recent = _read(world, "response-times", "30d")
    assert (recent["median_days"], [bucket["count"] for bucket in recent["buckets"]]) == (None, [0, 0, 0, 1])
    clock.advance(days=3)
    assert [bucket["count"] for bucket in _read(world, "response-times", "30d")["buckets"]] == [0, 0, 0, 0]


# ---- Mentors' places ---------------------------------------------------------------------


def test_mentor_load_is_fullest_first_and_counts_stale_mentorships(world: World) -> None:
    anil, anil_id = world.mentor("Anil Das", capacity=1)
    bina, bina_id = world.mentor("Bina Roy", capacity=4)
    _, chitra_id = world.mentor("chitra Pai", accepting=False)
    _, dev_id = world.mentor("Dev Jain")
    _, hidden_id = world.mentor("Hidden Mentor")
    _, suspended_id = world.mentor("Suspended Mentor")
    world.mentor("Waiting Mentor", verify=False)
    world.hide(hidden_id)
    world.suspend(suspended_id)
    asha, _ = world.student()
    ravi, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    world.mentorship(asha, anil, anil_id, mode="ONGOING")
    paused = world.mentorship(asha, bina, bina_id, mode="ONGOING")
    assert asha.post(f"/api/v1/mentorships/{paused}/pause", json={}).status_code == 200
    tara, _ = world.student(email=THIRD_STUDENT_EMAIL, name="Tara Shah")
    world.mentorship(tara, bina, bina_id)
    ended = world.mentorship(ravi, bina, bina_id)
    assert ravi.post(f"/api/v1/mentorships/{ended}/end", json={"reason": "No longer needed"}).status_code == 200

    load = _read(world, "mentor-load")
    assert [(row["mentor"]["id"], row["places_used"], row["capacity"], row["availability"]) for row in load["rows"]] == [
        (anil_id, 1, 1, "FULL"),
        (bina_id, 2, 4, "OPEN"),  # A paused mentorship uses a place (R3); an ended one doesn't.
        (chitra_id, 0, 2, "NOT_ACCEPTING"),
        (dev_id, 0, 2, "OPEN"),
    ]
    assert load["stale_mentorships"] == 0

    clock.advance(days=59)
    world.set_row(Mentorship, paused, last_activity_at=utcnow() - timedelta(days=60))
    world.set_row(Mentorship, ended, last_activity_at=utcnow() - timedelta(days=60))
    assert _read(world, "mentor-load")["stale_mentorships"] == 1  # Open ones only (D-08).
    world.admin.put("/api/v1/admin/settings", json={"stale_flag_days": 59})  # R14
    assert _read(world, "mentor-load")["stale_mentorships"] == 3


def test_unmet_demand_lists_topics_with_no_free_mentor(world: World) -> None:
    anil, anil_id = world.mentor("Anil Das", tags=["Job", "Data science", "Python"], capacity=1)
    _, bina_id = world.mentor("Bina Roy", tags=["Finance"])
    world.mentor("Chitra Pai", tags=["Data science"], accepting=False)
    asha, _ = world.student(tags=["Job", "Finance", "Data science", "Python", "SQL"])
    _, ravi_id = world.student(tags=["Research", "Data science"], email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    world.student(tags=["Research"], email=THIRD_STUDENT_EMAIL, name="Tara Shah", verify=False)

    def unmet() -> list[tuple]:
        rows = _read(world, "unmet-demand")
        assert all(row["mentors_with_room"] == 0 and row["tag"]["active"] for row in rows)
        return [(row["tag"]["name"], row["students"], row["mentors_total"]) for row in rows]

    # Skills are left out, and so is what only an unverified student wants.
    assert unmet() == [("Research", 1, 0)]
    world.mentorship(asha, anil, anil_id)  # Anil's only place.
    assert unmet() == [("Data science", 2, 2), ("Job", 1, 1), ("Research", 1, 0)]
    world.hide(bina_id)
    assert unmet() == [("Data science", 2, 2), ("Job", 1, 1), ("Research", 1, 0), ("Finance", 1, 0)]

    world.suspend(ravi_id)
    assert unmet() == [("Job", 1, 1), ("Data science", 1, 2), ("Finance", 1, 0)]
    assert world.admin.patch(f"/api/v1/admin/tags/{world.tags['Job']}", json={"active": False}).status_code == 200
    assert unmet() == [("Data science", 1, 2), ("Finance", 1, 0)]


# ---- Ratings -----------------------------------------------------------------------------


def test_feedback_counts_both_sides_ratings(world: World) -> None:
    assert _read(world, "feedback") == {
        "average": None,
        "count": 0,
        "distribution": [{"rating": rating, "count": 0} for rating in (5, 4, 3, 2, 1)],
    }
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id, mode="ONGOING")
    first, second = world.held(student, meera, mentorship_id), world.held(student, meera, mentorship_id)
    world.rated(student, first, 5)
    world.rated(meera, first, 4)
    world.rated(student, second, 5)
    clock.advance(days=10)
    world.rated(meera, second, 3)

    everything = _read(world, "feedback")
    assert (everything["average"], everything["count"]) == (4.3, 4)  # 4.25, rounded up as the frontend does.
    assert [row["count"] for row in everything["distribution"]] == [2, 1, 1, 0, 0]
    clock.advance(days=25)
    assert (_read(world, "feedback", "30d")["average"], _read(world, "feedback", "30d")["count"]) == (3.0, 1)


# ---- Performance -------------------------------------------------------------------------


def test_performance_bands_mentors_and_students(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", capacity=5)
    priya, priya_id = world.mentor("Priya Nair")
    _, zoya_id = world.mentor("Zoya Khan")
    _, anil_id = world.mentor("Anil Das")
    _, gone_id = world.mentor("Gone Mentor")
    world.mentor("Waiting Mentor", verify=False)
    asha, asha_id = world.student()
    ravi, ravi_id = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    tara, _ = world.student(email=THIRD_STUDENT_EMAIL, name="Tara Shah")
    world.set_user(gone_id, account_status="DEACTIVATED")
    world.suspend(zoya_id)

    with_asha = world.mentorship(asha, meera, meera_id, mode="ONGOING")
    with_ravi = world.mentorship(ravi, meera, meera_id, mode="ONGOING")
    for _ in range(3):
        session_id = world.held(asha, meera, with_asha)
        world.rated(asha, session_id, 5)
        world.rated(meera, session_id, 4)
    world.held(ravi, meera, with_ravi)
    world.held(ravi, meera, with_ravi, missed=True)
    world.proposed(ravi, with_ravi)  # Not due, so not counted.
    for student in (asha, tara):
        world.sent(student, priya_id)
    clock.advance(days=2)
    pending = world.sent(ravi, priya_id)["id"]
    clock.advance(days=5, hours=1)  # Reading the results expires the first two (D-02).

    results = _read(world, "performance")
    meera_row, priya_row, anil_row, zoya_row = results["mentors"]  # HIGH, LOW, then NEW by name.
    assert meera_row == {
        "mentor": {"id": meera_id, "name": "Meera Iyer", "role": "MENTOR", "avatar_url": AVATAR},
        "band": "HIGH",
        "reasons": ["Average rating 5.0 from 3 ratings", "Answered 2 of 2 requests before expiry"],
        "rating": {"count": 3, "average": 5.0, "min_count": 3},  # Only what students gave.
        "requests_received": 2,
        "requests_answered": 2,
        "requests_expired": 0,
        "reply_rate": 1.0,
        "median_reply_days": 0.0,
        "sessions_completed": 4,
        "sessions_missed": 1,  # Shown, but a missed session doesn't count against the mentor.
    }
    assert (priya_row["mentor"]["id"], priya_row["band"], priya_row["reply_rate"]) == (priya_id, "LOW", 0.0)
    assert (priya_row["requests_received"], priya_row["requests_answered"], priya_row["requests_expired"]) == (3, 0, 2)
    assert priya_row["reasons"] == ["Answered 0 of 2 requests before expiry", "No ratings yet"]
    assert [(row["mentor"]["id"], row["band"], row["reply_rate"]) for row in (anil_row, zoya_row)] == [
        (anil_id, "NEW", None),
        (zoya_id, "NEW", None),  # Suspended accounts stay; deactivated and unverified ones don't.
    ]

    asha_row, ravi_row = results["students"]  # HIGH, then NEW: the Progress Index (test_progress.py)
    # 3 sessions held and 3 ratings given, all within the last 30 days.
    recent = asha_row.pop("recent_activity")
    assert (len(recent), sum(day["count"] for day in recent)) == (30, 6)
    assert asha_row == {
        "student": {"id": asha_id, "name": "Asha Rao", "role": "STUDENT", "avatar_url": AVATAR},
        "band": "HIGH",
        "reasons": [
            "Attended 3 of 3 agreed sessions",
            "Mentors rate them 4.0 on average (3 ratings)",
            "Proposed 3 of 3 agreed sessions",
        ],
        # 3 of 3 has a Wilson centre of 0.763, and three 4s against a platform mean of 4.0 make 0.75. She proposed all
        # three, so initiative is 0.763 too: 100 × (0.36·0.763 + 0.27·0.75 + 0.10·0.763) / 0.73 = 76. There's no
        # complete week of activity yet.
        "progress": {
            "index": 76,
            "trend": None,
            "flags": [],
            "attendance": 0.763,
            "rating": 0.75,
            "engagement": None,
            "initiative": 0.763,
        },
        "sessions_completed": 3,
        "sessions_missed": 0,
        "attendance": 1.0,
        "rating": {"count": 3, "average": 4.0, "min_count": 3},
        "feedback_given": 3,
    }
    # 1 of 2 is too little to judge, whatever its index.
    assert (ravi_row["student"]["id"], ravi_row["band"], ravi_row["progress"]["index"]) == (ravi_id, "NEW", 55)
    assert (ravi_row["attendance"], ravi_row["sessions_completed"], ravi_row["sessions_missed"]) == (0.5, 1, 1)
    assert ravi_row["feedback_given"] == 0
    assert results["students_without_mentorship"] == 1  # Tara

    assert priya.post(f"/api/v1/requests/{pending}/accept", json={}).status_code == 200
    priya_row = next(row for row in _read(world, "performance")["mentors"] if row["mentor"]["id"] == priya_id)
    assert (priya_row["band"], priya_row["requests_answered"], priya_row["reply_rate"]) == ("LOW", 1, 1 / 3)


def test_performance_in_a_period(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    student, _ = world.student()
    mentorship_id = world.mentorship(student, meera, meera_id, mode="ONGOING")
    old = world.held(student, meera, mentorship_id)
    world.rated(student, old, 5)
    clock.advance(days=12)
    world.rated(meera, old, 2)
    clock.advance(days=20)  # The request and session are 32 days old, and the mentor's rating 20.
    world.held(student, meera, mentorship_id, missed=True)

    def rows(period: str) -> tuple[dict, dict]:
        results = _read(world, "performance", period)
        return results["mentors"][0], results["students"][0]

    mentor_row, student_row = rows("all")
    assert (mentor_row["requests_received"], mentor_row["rating"]["count"], mentor_row["median_reply_days"]) == (1, 1, 0.0)
    assert (mentor_row["sessions_completed"], mentor_row["sessions_missed"]) == (1, 1)
    assert (student_row["attendance"], student_row["rating"]["count"], student_row["feedback_given"]) == (0.5, 1, 1)
    mentor_row, student_row = rows("30d")
    assert (mentor_row["requests_received"], mentor_row["rating"]["count"], mentor_row["median_reply_days"]) == (0, 0, None)
    assert (mentor_row["sessions_completed"], mentor_row["sessions_missed"]) == (0, 1)
    assert (student_row["attendance"], student_row["rating"]["count"], student_row["feedback_given"]) == (0.0, 1, 0)


def _progress_of(world: World, student_id: int) -> dict:
    row = next(row for row in _read(world, "performance")["students"] if row["student"]["id"] == student_id)
    return {"band": row["band"], **row["progress"], "reasons": row["reasons"]}


def test_progress_follows_weekly_activity_and_flags_a_gap_and_a_drop(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    asha, asha_id = world.student()
    mentorship_id = world.mentorship(asha, meera, meera_id, mode="ONGOING")
    messages = f"/api/v1/mentorships/{mentorship_id}/messages"
    for week in range(9):  # A session every week, and 1 or 3 messages: activity 4 or 6.
        session_id = world.held(asha, meera, mentorship_id)
        world.rated(meera, session_id, 5)
        for _ in range(1 if week % 2 else 3):
            assert asha.post(messages, json={"body": "Thanks for today"}).status_code == 201
        clock.advance(days=7)

    recent = next(row for row in _read(world, "performance")["students"] if row["student"]["id"] == asha_id)["recent_activity"]
    assert len(recent) == 30 and recent == sorted(recent, key=lambda day: day["date"])
    # The last four sessions, 7 to 28 days ago, with 1, 3, 1 and 3 messages on the same days.
    assert [day["count"] for day in recent if day["count"]] == [2, 4, 2, 4]

    steady = _progress_of(world, asha_id)
    assert (steady["band"], steady["trend"], steady["flags"]) == ("HIGH", "FLAT", [])
    assert steady["engagement"] == 1.0 and steady["index"] >= 75

    # Four silent weeks. 9 sessions in 91 days make a gap unusual after ln(20) / ((9 + 2) / (91 + 28)) = 32 days.
    clock.advance(days=28)
    quiet = _progress_of(world, asha_id)
    assert (quiet["band"], quiet["trend"], quiet["flags"]) == ("LOW", "DOWN", ["OVERDUE_SESSION", "ACTIVITY_DROPPING"])
    assert quiet["reasons"][:2] == [
        "No session for 35 days, long for them (usually one every 11 days)",
        "Less active than their usual for several weeks",
    ]

    exported = world.admin.get(f"{INSIGHTS}/export").text
    assert "student progress flag,Asha Rao,OVERDUE_SESSION\nstudent progress flag,Asha Rao,ACTIVITY_DROPPING\n" in exported

    booked = world.proposed(asha, mentorship_id, hours=24)
    assert meera.post(f"/api/v1/sessions/{booked}/confirm", json={}).status_code == 200
    assert _progress_of(world, asha_id)["flags"] == ["ACTIVITY_DROPPING"]  # A session is booked, so it isn't overdue.

    assert asha.post(f"/api/v1/mentorships/{mentorship_id}/pause", json={}).status_code == 200
    paused = _progress_of(world, asha_id)
    assert paused["flags"] == []  # Only an active mentorship raises flags.


def test_only_sessions_the_student_missed_count_against_them(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    asha, asha_id = world.student()
    mentorship_id = world.mentorship(asha, meera, meera_id, mode="ONGOING")
    world.held(asha, meera, mentorship_id)
    for _ in range(3):
        world.held(asha, meera, mentorship_id, missed=True, missed_by="MENTOR")

    excused = _progress_of(world, asha_id)
    assert excused["attendance"] == 0.635  # 1 of 1: the mentor's misses are left out.
    assert (excused["band"], excused["flags"]) == ("NEW", [])
    assert excused["reasons"][:3] == ["Attended 1 of 1 agreed session", "No mentor ratings yet", "Proposed 4 of 4 agreed sessions"]

    for missed_by in ("STUDENT", "BOTH", "STUDENT"):
        world.held(asha, meera, mentorship_id, missed=True, missed_by=missed_by)
    blamed = _progress_of(world, asha_id)
    assert (blamed["band"], blamed["flags"]) == ("LOW", ["ATTENDANCE_CONCERN"])
    assert blamed["reasons"][0] == "Attended 1 of 4 agreed sessions"  # A miss by both counts too.


# ---- Activity over time (D-16) ---------------------------------------------------------------

INDIA = timedelta(hours=5, minutes=30)


def _india_day(moment: datetime) -> date:
    return (moment + INDIA).date()


def test_activity_counts_each_student_once_a_day_in_india_time(world: World) -> None:
    # From 20:00 UTC it's already the next day in India, which is the day a sign-in belongs to.
    now = utcnow()
    evening = now.replace(hour=20, minute=0, second=0, microsecond=0)
    clock.advance(hours=((evening if evening > now else evening + timedelta(days=1)) - now).total_seconds() / 3600)
    asha, _ = world.student()  # Signing up signs her in.
    _, ravi_id = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar", verify=False)
    world.mentor("Meera Iyer")  # Mentors aren't counted.
    assert sign_in(world.browser(), world.google, STUDENT_EMAIL).status_code == 200  # Asha again: still one student.
    first_day = _india_day(utcnow())
    assert first_day != utcnow().date()
    clock.advance(days=1)
    assert sign_in(world.browser(), world.google, STUDENT_EMAIL).status_code == 200

    data = _read(world, "activity")
    days = data["student_sign_ins"]
    assert len(days) == 30
    assert [day["date"] for day in days[-2:]] == [first_day.isoformat(), _india_day(utcnow()).isoformat()]
    assert [day["count"] for day in days[-2:]] == [2, 1]
    assert sum(day["count"] for day in days) == 3
    assert (data["students_signed_in"], data["students_total"]) == (2, 2)

    world.suspend(ravi_id)  # He can't sign in now, but his earlier sign-in still counts.
    data = _read(world, "activity")
    assert (data["students_signed_in"], data["students_total"]) == (2, 1)

    clock.advance(days=30)
    assert _read(world, "activity")["students_signed_in"] == 0


def test_activity_counts_each_weeks_sign_ups_verifications_requests_and_agreed_sessions(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer")
    asha, _ = world.student()
    world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar", verify=False)
    ongoing = world.mentorship(asha, meera, meera_id, mode="ONGOING")
    world.held(asha, meera, ongoing)
    world.proposed(asha, ongoing)  # Not agreed, so not counted.

    weeks = _read(world, "activity")["weeks"]
    assert len(weeks) == 12
    today = _india_day(utcnow())
    assert weeks[-1]["week_start"] == (today - timedelta(days=today.weekday())).isoformat()
    assert {date.fromisoformat(week["week_start"]).weekday() for week in weeks} == {0}  # Mondays
    fields = ("sign_ups", "verified", "requests", "sessions")
    # The admin's account isn't counted, and Ravi isn't verified.
    assert {key: sum(week[key] for week in weeks) for key in fields} == dict(zip(fields, (3, 2, 1, 1), strict=True))

    clock.advance(days=12 * 7)
    assert all(week[key] == 0 for week in _read(world, "activity")["weeks"] for key in fields)


# ---- Export ------------------------------------------------------------------------------


def test_the_export_has_every_insight(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", tags=["Job"], capacity=1)
    anil, anil_id = world.mentor("Anil Das")
    formula = '=HYPERLINK("http://example.com","Open")'  # Anyone can change their name, even to this.
    assert anil.patch("/api/v1/me", json={"name": formula}).status_code == 200
    student, _ = world.student(tags=["Research"], name="Asha, the Third")
    session_id = world.held(student, meera, world.mentorship(student, meera, meera_id, mode="ONGOING"))
    world.rated(student, session_id, 4)
    world.sent(student, anil_id)

    response = world.admin.get(f"{INSIGHTS}/export", params={"period": "30d"})
    assert response.headers["content-type"] == "text/csv; charset=utf-8"
    assert response.headers["content-disposition"] == 'attachment; filename="mentor-connect-insights-30d.csv"'
    rows = list(csv.reader(io.StringIO(response.text)))
    # Activity over time: 30 days, then 12 weeks of four numbers. Checked by their totals, since helpers move the clock.
    days = [row for row in rows if row[0] == "students signing in"]
    weeks = [row for row in rows if row[0] == "weekly activity"]
    assert len(days) == 30 and sum(int(row[2]) for row in days) == 1  # Asha signed up, which signs her in.
    assert len(weeks) == 12 * 4
    totals = Counter({row[1].partition(": ")[2]: 0 for row in weeks})
    for row in weeks:
        totals[row[1].partition(": ")[2]] += int(row[2])
    assert totals == {"sign-ups": 3, "verified": 3, "requests": 2, "agreed sessions": 1}
    assert weeks[0][1].startswith("week of ") and weeks[-1][1].endswith(": agreed sessions")
    assert [row for row in rows if row not in days and row not in weeks] == [
        ["section", "metric", "value"],
        ["funnel", "requests sent", "2"],
        ["funnel", "accepted", "1"],
        ["funnel", "first agreed session", "1"],
        ["funnel", "continued after first session", "0"],
        ["request outcome", "PENDING", "1"],
        ["request outcome", "ACCEPTED", "1"],
        ["request outcome", "DECLINED", "0"],
        ["request outcome", "WITHDRAWN", "0"],
        ["request outcome", "EXPIRED", "0"],
        ["request outcome", "CANCELLED", "0"],
        ["response time", "median days", "0.0"],
        ["response time", "Under 1 day", "1"],
        ["response time", "1 to 3 days", "0"],
        ["response time", "3 to 7 days", "0"],
        ["response time", "No reply, expired", "0"],
        ["feedback", "average rating", "4.0"],
        ["feedback", "ratings", "1"],
        ["activity", "stale mentorships", "0"],
        ["activity", "students signed in, last 30 days", "1"],
        ["activity", "student accounts", "1"],
        ["mentor load", "Meera Iyer", "1 of 1"],  # Not 1/1, which a spreadsheet would read as a date.
        ["mentor load", f"'{formula}", "0 of 2"],  # The quote makes a spreadsheet show it as text.
        ["unmet demand", "Research", "1"],
        ["mentor performance", "Meera Iyer", "NEW"],
        ["mentor performance", f"'{formula}", "NEW"],
        ["student performance", "Asha, the Third", "NEW"],  # 1 of 1 is too little to judge...
        ["student progress index", "Asha, the Third", "63"],  # ...though 1 of 1 has a Wilson centre of 0.63.
    ]

    clock.advance(days=31)
    old = world.admin.get(f"{INSIGHTS}/export", params={"period": "30d"}).text
    assert "funnel,requests sent,0\n" in old and "response time,median days,\n" in old and "feedback,average rating,\n" in old
    assert "funnel,requests sent,2\n" in world.admin.get(f"{INSIGHTS}/export").text


# ---- Who can read them, and what they never show --------------------------------------------


@pytest.mark.parametrize("insight", ALL_INSIGHTS)
def test_insights_are_for_admins(world: World, insight: str) -> None:
    meera, _ = world.mentor("Meera Iyer")
    student, _ = world.student()
    for client in (student, meera):
        expect_error(client.get(f"{INSIGHTS}/{insight}"), 403, "FORBIDDEN")
    expect_error(world.browser().get(f"{INSIGHTS}/{insight}"), 401, "UNAUTHENTICATED")


@pytest.mark.parametrize("insight", WITH_A_PERIOD)
def test_an_unknown_period_is_refused(world: World, insight: str) -> None:
    expect_error(world.admin.get(f"{INSIGHTS}/{insight}", params={"period": "week"}), 400, "VALIDATION", "period")


def test_insights_never_show_what_people_wrote(world: World) -> None:
    meera, meera_id = world.mentor("Meera Iyer", tags=["Job"])
    student, _ = world.student(tags=["Research"])
    mentorship_id = world.mentorship(student, meera, meera_id, mode="ONGOING")
    sent = student.post(f"/api/v1/mentorships/{mentorship_id}/messages", json={"body": "SECRET message"})
    assert sent.status_code == 201
    session_id = world.held(student, meera, mentorship_id)
    details = {"agenda": "SECRET agenda", "shared_notes": "SECRET notes"}
    assert student.patch(f"/api/v1/sessions/{session_id}", json=details).status_code == 200
    world.rated(student, session_id, 2, comment="SECRET comment")

    for insight in ALL_INSIGHTS:
        text = world.admin.get(f"{INSIGHTS}/{insight}").text
        assert "SECRET" not in text and QUESTION not in text, insight  # D-12
        assert "@" not in text, insight  # R7
