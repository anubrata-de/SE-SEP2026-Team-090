"""E3: GET /mentors, GET /mentors/{id} and GET /mentors/suggestions."""

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import UTC, datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.modules.accounts.constants import AccountStatus
from app.modules.accounts.models import User
from app.modules.discovery import links
from app.modules.discovery.links import StudentLinks
from app.modules.profiles import service as profiles_service
from app.modules.profiles.models import MentorProfile
from tests.helpers import (
    AVATAR,
    MENTOR_FORM,
    OTHER_STUDENT_EMAIL,
    STUDENT_EMAIL,
    FakeGoogle,
    create_tag,
    expect_error,
    sign_in_admin,
    sign_up_mentor,
    sign_up_student,
)

MENTORS = "/api/v1/mentors"
MENTOR_DETAILS = {key: value for key, value in MENTOR_FORM.items() if key != "confirms_graduate"}


@dataclass
class World:
    """Builds students and mentors through the API, as they would sign up."""

    app: FastAPI
    browser: Callable[[], TestClient]
    google: FakeGoogle
    admin: TestClient
    tags: dict[str, int]

    def mentor(
        self,
        name: str,
        *,
        tags: Iterable[str] = (),
        verify: bool = True,
        capacity: int | None = None,
        accepting: bool | None = None,
        career: list[dict] | None = None,
        **details: object,
    ) -> tuple[TestClient, int]:
        client = self.browser()
        form = {**MENTOR_DETAILS, **details}
        me = sign_up_mentor(client, self.google, f"{name.lower().replace(' ', '.')}@study.iitm.ac.in", name=name, **form)
        tag_ids = [self.tags[tag] for tag in tags]
        if tag_ids or career:
            body = {**form, "tag_ids": tag_ids, **({"career": career} if career else {})}
            assert client.put("/api/v1/me/mentor-profile", json=body).status_code == 200
        if capacity is not None or accepting is not None:
            change = {key: value for key, value in {"capacity": capacity, "accepting_requests": accepting}.items() if value is not None}
            assert client.patch("/api/v1/me/mentor-profile/availability", json=change).status_code == 200
        if verify:
            assert self.admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204
        return client, me["id"]

    def student(self, *, tags: Iterable[str] = (), verify: bool = True, email: str = STUDENT_EMAIL) -> tuple[TestClient, int]:
        client = self.browser()
        me = sign_up_student(client, self.google, email)
        form = {"level": "DIPLOMA", "expected_graduation": "2027", "summary": "", "tag_ids": [self.tags[tag] for tag in tags]}
        assert client.put("/api/v1/me/student-profile", json=form).status_code == 200
        if verify:
            assert self.admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204
        return client, me["id"]

    def set_user(self, user_id: int, **changes: object) -> None:
        with self.app.state.session_factory() as db:
            user = db.get(User, user_id)
            for key, value in changes.items():
                setattr(user, key, value)
            db.commit()

    def hide(self, mentor_id: int) -> None:
        with self.app.state.session_factory() as db:
            db.get(MentorProfile, mentor_id).is_hidden = True
            db.commit()


@pytest.fixture
def world(app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle) -> World:
    admin = browser()
    sign_in_admin(admin, google)
    tags = {
        name: create_tag(admin, kind, name)["id"]
        for kind, name in [
            ("PATHWAY", "Job"),
            ("PATHWAY", "Research"),
            ("DOMAIN", "Data science"),
            ("DOMAIN", "Finance"),
            ("SKILL", "Python"),
            ("SKILL", "SQL"),
        ]
    }
    return World(app, browser, google, admin, tags)


def _names(response) -> list[str]:  # type: ignore[no-untyped-def]
    assert response.status_code == 200, response.text
    return [card["name"] for card in response.json()["items"]]


def _links(monkeypatch: pytest.MonkeyPatch, student_links: StudentLinks) -> None:
    monkeypatch.setattr(links, "student_links", lambda db, student_id: student_links)


def _places(monkeypatch: pytest.MonkeyPatch, used: dict[int, int]) -> None:
    monkeypatch.setattr(profiles_service, "places_used_by", lambda db, ids: {i: used.get(i, 0) for i in ids})


# ---- Search ------------------------------------------------------------------------------


def test_search_lists_only_verified_active_visible_mentors(world: World) -> None:
    _, meera = world.mentor("Meera Iyer")
    world.mentor("Kabir Shah", verify=False)
    _, tarun = world.mentor("Tarun Bhat", verify=False)
    world.admin.post(f"/api/v1/admin/users/{tarun}/reject", json={"reason": "Add where you work now."})
    farhan_client, _ = world.mentor("Farhan Ali")
    farhan_client.post("/api/v1/me/deactivate", json={})
    _, bhavna = world.mentor("Bhavna Desai")
    world.hide(bhavna)
    _, yash = world.mentor("Yash Mishra")
    world.set_user(yash, account_status=AccountStatus.SUSPENDED)

    student, _ = world.student(verify=False)  # Pending students can browse.
    page = student.get(MENTORS).json()
    assert {key: page[key] for key in ("total", "page", "page_size")} == {"total": 1, "page": 1, "page_size": 9}
    assert page["items"] == [
        {
            "id": meera,
            "name": "Meera Iyer",
            "avatar_url": AVATAR,
            "graduation_year": 2024,
            "current_role": "Data Analyst",
            "organisation": "Acme Analytics",
            "modes_offered": "BOTH",
            "capacity": 2,
            "places_used": 0,
            "availability": "OPEN",
            "relationship": None,
            "pathways": [],
            "domains": [],
            "skills": [],
        }
    ]


def test_filters_by_tag_mode_and_every_word(world: World) -> None:
    masters = {"kind": "STUDY", "title": "MS Data Science", "organisation": "IIT Madras", "start_year": 2023, "end_year": 2024}
    world.mentor("Meera Iyer", tags=["Job", "Data science", "Python"], career=[masters])
    world.mentor("Vikram Rao", tags=["Research", "Finance", "SQL"], modes_offered="ONE_OFF", current_role="Quant researcher", organisation="Northwind Capital")
    world.mentor("Sana Kapoor", tags=["Job", "Finance"], modes_offered="ONGOING", current_role="Product manager", organisation="Contoso")
    student, _ = world.student()

    def search(**params: object) -> list[str]:
        return _names(student.get(MENTORS, params=params))

    assert search(pathway=world.tags["Job"]) == ["Meera Iyer", "Sana Kapoor"]
    assert search(domain=world.tags["Finance"]) == ["Sana Kapoor", "Vikram Rao"]
    assert search(skill=world.tags["SQL"]) == ["Vikram Rao"]
    assert search(pathway=world.tags["Job"], domain=world.tags["Finance"]) == ["Sana Kapoor"]
    assert search(mode="ONE_OFF") == ["Meera Iyer", "Vikram Rao"]  # Mentors offering both match either mode.
    assert search(mode="ONGOING") == ["Meera Iyer", "Sana Kapoor"]
    assert search(q="CAPITAL") == ["Vikram Rao"]  # Organisation, any case.
    assert search(q="iit madras") == ["Meera Iyer"]  # Career path.
    assert search(q="finance contoso") == ["Sana Kapoor"]  # A tag name and the organisation.
    assert search(q="python capital") == []  # Every word must appear.
    assert search(q="100%") == []
    assert search(q="data_") == []  # % and _ are plain characters, not wildcards.


def test_sorting(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    _, aarav = world.mentor("Aarav Mehta", tags=["Finance"], graduation_year=2022)
    _, meera = world.mentor("Meera Iyer", tags=["Job", "Data science"], graduation_year=2024)
    world.mentor("Ravi Kumar", tags=["Job"], graduation_year=2023, capacity=4)
    world.mentor("Nina Shah", tags=["Job", "Data science"], graduation_year=2025, capacity=5, accepting=False)
    student, _ = world.student(tags=["Job", "Data science"])

    # Best: open mentors first, then by match score, then by name.
    assert _names(student.get(MENTORS)) == ["Meera Iyer", "Ravi Kumar", "Aarav Mehta", "Nina Shah"]
    # Most free places first; not accepting last.
    assert _names(student.get(MENTORS, params={"sort": "free"})) == ["Ravi Kumar", "Aarav Mehta", "Meera Iyer", "Nina Shah"]
    assert _names(student.get(MENTORS, params={"sort": "recent"})) == ["Nina Shah", "Meera Iyer", "Ravi Kumar", "Aarav Mehta"]

    _places(monkeypatch, {meera: 2, aarav: 1})  # Meera's 2 places are both taken.
    cards = {card["name"]: card for card in student.get(MENTORS).json()["items"]}
    assert (cards["Meera Iyer"]["availability"], cards["Meera Iyer"]["places_used"]) == ("FULL", 2)
    assert _names(student.get(MENTORS)) == ["Ravi Kumar", "Aarav Mehta", "Meera Iyer", "Nina Shah"]


def test_pages(world: World) -> None:
    for name in ("Aarav Mehta", "Meera Iyer", "Ravi Kumar"):
        world.mentor(name)
    student, _ = world.student()

    first = student.get(MENTORS, params={"page_size": 2}).json()
    assert ([card["name"] for card in first["items"]], first["total"], first["page"]) == (["Aarav Mehta", "Meera Iyer"], 3, 1)
    assert _names(student.get(MENTORS, params={"page_size": 2, "page": 2})) == ["Ravi Kumar"]
    past_the_end = student.get(MENTORS, params={"page_size": 2, "page": 3}).json()
    assert (past_the_end["items"], past_the_end["total"]) == ([], 3)

    expect_error(student.get(MENTORS, params={"page_size": 101}), 400, "VALIDATION", "page_size")
    expect_error(student.get(MENTORS, params={"page": 0}), 400, "VALIDATION", "page")
    expect_error(student.get(MENTORS, params={"sort": "popular"}), 400, "VALIDATION", "sort")


def test_mentors_can_search_for_a_referral_but_never_see_themselves(world: World) -> None:
    meera_client, _ = world.mentor("Meera Iyer")
    world.mentor("Vikram Rao")
    assert _names(meera_client.get(MENTORS)) == ["Vikram Rao"]
    assert _names(world.admin.get(MENTORS)) == ["Meera Iyer", "Vikram Rao"]
    expect_error(world.browser().get(MENTORS), 401, "UNAUTHENTICATED")


# ---- A mentor's page ----------------------------------------------------------------------


def test_a_students_view_of_a_mentor(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    analyst = {"kind": "WORK", "title": "Data Analyst", "organisation": "Acme Analytics", "start_year": 2024, "end_year": None, "summary": ""}
    intern = {"kind": "WORK", "title": "Intern", "organisation": "Acme", "start_year": 2022, "end_year": 2023, "summary": ""}
    meera_client, meera = world.mentor("Meera Iyer", tags=["Job"], career=[intern, analyst])
    student, _ = world.student()

    detail = student.get(f"{MENTORS}/{meera}").json()
    assert detail["experience"] == MENTOR_DETAILS["experience"]
    assert detail["career"] == [analyst, intern]
    assert detail["rating"] == {"count": 0, "average": None, "min_count": 3}
    assert detail["median_reply_days"] is None
    assert detail["request_eligibility"] == {"allowed": True, "code": None, "message": None}
    assert detail["ongoing_limit_reached"] is False
    assert [tag["name"] for tag in detail["pathways"]] == ["Job"]
    assert "email" not in detail

    pending, _ = world.student(verify=False, email=OTHER_STUDENT_EMAIL)
    assert pending.get(f"{MENTORS}/{meera}").json()["request_eligibility"]["code"] == "NOT_VERIFIED"

    _places(monkeypatch, {meera: 2})
    full = student.get(f"{MENTORS}/{meera}").json()["request_eligibility"]
    assert (full["code"], full["message"]) == (
        "MENTOR_FULL",
        "Meera is full right now: 2 of 2 places taken. Try a suggested mentor, or check back later.",
    )

    meera_client.patch("/api/v1/me/mentor-profile/availability", json={"accepting_requests": False})
    closed = student.get(f"{MENTORS}/{meera}").json()["request_eligibility"]
    assert (closed["code"], closed["message"]) == ("NOT_ACCEPTING", "Meera isn't accepting requests right now.")


COOLDOWN_END = datetime(2026, 12, 16, tzinfo=UTC)


@pytest.mark.parametrize(
    ("make_links", "code", "relationship"),
    [
        (lambda m: StudentLinks(pending_requests={m: 7}, pending_count=1), "DUPLICATE_PENDING", {"kind": "PENDING_REQUEST", "request_id": 7}),
        (lambda m: StudentLinks(mentorships={m: 4}), "ALREADY_MENTORED", {"kind": "MENTORSHIP", "mentorship_id": 4}),
        (lambda m: StudentLinks(cooldowns={m: COOLDOWN_END}), "COOLDOWN", {"kind": "COOLDOWN", "until": "2026-12-16T00:00:00Z"}),
        (lambda m: StudentLinks(blocked=frozenset({m})), "BLOCKED", None),
        (lambda m: StudentLinks(pending_count=3), "PENDING_LIMIT", None),
        # A pending request to this mentor is reported before the overall limit.
        (lambda m: StudentLinks(pending_requests={m: 7}, pending_count=3), "DUPLICATE_PENDING", {"kind": "PENDING_REQUEST", "request_id": 7}),
    ],
    ids=["pending-request", "mentorship", "cooldown", "blocked", "pending-limit", "pending-before-limit"],
)
def test_existing_links_decide_eligibility_and_the_relationship(
    world: World,
    monkeypatch: pytest.MonkeyPatch,
    make_links: Callable[[int], StudentLinks],
    code: str,
    relationship: dict | None,
) -> None:
    _, meera = world.mentor("Meera Iyer")
    student, _ = world.student()
    _links(monkeypatch, make_links(meera))

    detail = student.get(f"{MENTORS}/{meera}").json()
    assert (detail["request_eligibility"]["allowed"], detail["request_eligibility"]["code"]) == (False, code)
    assert detail["relationship"] == relationship
    assert student.get(MENTORS).json()["items"][0]["relationship"] == relationship
    if code == "COOLDOWN":
        assert detail["request_eligibility"]["message"] == "You can ask Meera again from 16 Dec."


def test_the_ongoing_limit_is_reported_separately(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    _, meera = world.mentor("Meera Iyer")
    student, _ = world.student()
    _links(monkeypatch, StudentLinks(ongoing_count=2))
    detail = student.get(f"{MENTORS}/{meera}").json()
    assert detail["request_eligibility"]["allowed"] is True  # A one-off call is still possible (R4).
    assert detail["ongoing_limit_reached"] is True


def test_admins_open_any_mentor_and_students_only_discoverable_ones(world: World) -> None:
    _, hidden = world.mentor("Bhavna Desai")
    world.hide(hidden)
    _, pending = world.mentor("Kabir Shah", verify=False)
    student, student_id = world.student()
    meera_client, _ = world.mentor("Meera Iyer")

    for mentor_id in (hidden, pending):
        expect_error(student.get(f"{MENTORS}/{mentor_id}"), 404, "NOT_FOUND")
        detail = world.admin.get(f"{MENTORS}/{mentor_id}").json()
        assert detail["request_eligibility"] == {"allowed": False, "code": "FORBIDDEN", "message": "Only students send requests."}
        assert detail["relationship"] is None

    expect_error(world.admin.get(f"{MENTORS}/{student_id}"), 404, "NOT_FOUND")  # Not a mentor.
    expect_error(world.admin.get(f"{MENTORS}/9999"), 404, "NOT_FOUND")
    expect_error(meera_client.get(f"{MENTORS}/{hidden}"), 403, "FORBIDDEN")


# ---- Suggestions (US-10) ------------------------------------------------------------------


def test_suggestions_are_the_best_three_open_matches_with_reasons(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    _, meera = world.mentor("Meera Iyer", tags=["Job", "Data science", "Python"])  # 3 + 2 + 1
    _, ravi = world.mentor("Ravi Kumar", tags=["Job", "Python", "SQL"])  # 3 + 1 + 1
    world.mentor("Vikram Rao", tags=["Data science"])  # 2
    world.mentor("Sana Kapoor", tags=["SQL"])  # 1
    world.mentor("Aarav Mehta", tags=["Finance"])  # No shared tag.
    world.mentor("Nina Shah", tags=["Job", "Data science", "Python", "SQL"], accepting=False)
    student, _ = world.student(tags=["Job", "Data science", "Python", "SQL"])

    suggestions = student.get(f"{MENTORS}/suggestions").json()
    assert [(s["name"], s["score"], s["reasons"]) for s in suggestions] == [
        ("Meera Iyer", 6, ["Same pathway: Job", "Same domain: Data science", "1 of your skills match"]),
        ("Ravi Kumar", 5, ["Same pathway: Job", "2 of your skills match"]),
        ("Vikram Rao", 2, ["Same domain: Data science"]),
    ]
    assert suggestions[0]["availability"] == "OPEN"

    # A pending request, mentorship, cooldown or block with a mentor leaves them out, as does being full.
    _links(monkeypatch, StudentLinks(pending_requests={meera: 1}, blocked=frozenset({ravi})))
    assert [s["name"] for s in student.get(f"{MENTORS}/suggestions").json()] == ["Vikram Rao", "Sana Kapoor"]


def test_no_tags_means_no_suggestions_and_only_students_get_them(world: World) -> None:
    mentor_client, _ = world.mentor("Meera Iyer", tags=["Job"])
    student, _ = world.student()
    assert student.get(f"{MENTORS}/suggestions").json() == []
    expect_error(mentor_client.get(f"{MENTORS}/suggestions"), 403, "FORBIDDEN")
    expect_error(world.admin.get(f"{MENTORS}/suggestions"), 403, "FORBIDDEN")
