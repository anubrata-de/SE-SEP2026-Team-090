"""GET /requests/{id}/referrals: who a mentor could refer a student to when declining (US-05)."""

import pathlib

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.modules.discovery import embeddings
from tests.helpers import OTHER_STUDENT_EMAIL, expect_error
from tests.world import World

REQUESTS = "/api/v1/requests"
MODEL_DIR = pathlib.Path(__file__).resolve().parents[2] / "models" / "bge-small-en-v1.5"
needs_model = pytest.mark.skipif(embeddings.load(str(MODEL_DIR)) is None, reason="the text model isn't downloaded")
FINANCE_QUESTION = "Which quantitative finance skills should I build before applying to trading firms in 2027?"


@pytest.fixture
def without_model(app: FastAPI, monkeypatch: pytest.MonkeyPatch, tmp_path: pathlib.Path) -> None:
    monkeypatch.setattr(app.state.settings, "embedding_model_dir", str(tmp_path / "none"))


@pytest.fixture
def with_model(app: FastAPI, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(app.state.settings, "embedding_model_dir", str(MODEL_DIR))


def _quant(world: World, **changes: object) -> tuple[TestClient, int]:
    details = {
        "tags": ["Finance"],
        "current_role": "Quant developer",
        "organisation": "Trading firm",
        "experience": "Quant developer at a trading firm: pricing models and low-latency execution.",
    }
    return world.mentor("Kiran Shetty", **{**details, **changes})  # type: ignore[arg-type]


def _teacher(world: World, name: str, **changes: object) -> tuple[TestClient, int]:
    details = {"current_role": "School teacher", "organisation": "City school", "experience": "Teaching in a school, and how to train for it."}
    return world.mentor(name, **{**details, **changes})  # type: ignore[arg-type]


def _page(mentor: TestClient, request_id: int) -> dict:
    response = mentor.get(f"{REQUESTS}/{request_id}/referrals")
    assert response.status_code == 200, response.text
    return response.json()


def _referrals(mentor: TestClient, request_id: int) -> list[dict]:
    return _page(mentor, request_id)["suggestions"]


@pytest.mark.usefixtures("without_model")
def test_without_the_model_the_questions_field_and_tags_decide(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer", tags=["Job", "Finance"])
    _, quant = _quant(world)
    _, helper = _teacher(world, "Asif Khan", tags=["Job", "Python"])
    _teacher(world, "Bina Roy")  # Nothing in common.
    student, _ = world.student(tags=["Research", "Finance", "Python"])
    sent = world.sent(student, meera, question=FINANCE_QUESTION)

    found = _referrals(meera_client, sent["id"])
    assert [m["id"] for m in found] == [quant, helper]
    assert found[0] == {
        "id": quant,
        "name": "Kiran Shetty",
        "current_role": "Quant developer",
        "organisation": "Trading firm",
        "reasons": ["Works in a field the question mentions", "Shared interest: Finance"],
    }
    # The decision on the request counts, not the pathway on the student's profile.
    assert found[1]["reasons"] == ["Helps with Job", "Shared skill: Python"]
    assert student.get(f"{REQUESTS}/{sent['id']}").json()["status"] == "PENDING"  # Looking changes nothing.


@needs_model
@pytest.mark.usefixtures("with_model")
def test_the_model_ranks_by_the_question_before_the_tags(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    _, quant = _quant(world, tags=[])
    _, helper = _teacher(world, "Asif Khan", tags=["Job", "Python"])
    student, _ = world.student(tags=["Python"])
    question = "I'm fascinated by markets, options pricing and writing code that buys and sells automatically. Where do I start?"
    found = _referrals(meera_client, world.sent(student, meera, question=question)["id"])
    assert [m["id"] for m in found] == [quant, helper]
    assert found[0]["reasons"][0] == "Experience close to the question"


@needs_model
@pytest.mark.usefixtures("with_model")
def test_a_meaningless_question_leaves_the_order_to_the_tags(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    _quant(world, tags=["Python"])
    _, helper = _teacher(world, "Asif Khan", tags=["Job", "Python"])
    student, _ = world.student(tags=["Python"])
    found = _referrals(meera_client, world.sent(student, meera, question="fejk bkee hjku bcuu yfrc gueg yfgc hywh rwhc hhhy thgr bhbh")["id"])
    assert found[0]["id"] == helper
    assert all("Experience close to the question" not in m["reasons"] for m in found)


@pytest.mark.usefixtures("without_model")
def test_at_most_three_are_suggested(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    for name in ("Asif Khan", "Bina Roy", "Chitra Nair", "Dev Shah"):
        _teacher(world, name, tags=["Job"])
    student, _ = world.student()
    _teacher(world, "Esha Goel", tags=["Research"])  # Not on the request's pathway.
    page = _page(meera_client, world.sent(student, meera)["id"])
    assert [m["name"] for m in page["suggestions"]] == ["Asif Khan", "Bina Roy", "Chitra Nair"]
    assert [(m["name"], m["pathways"]) for m in page["others"]] == [("Dev Shah", ["Job"])]  # No one is in both.


@pytest.mark.usefixtures("without_model")
def test_only_mentors_the_student_could_ask_now(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer", tags=["Job"])
    _teacher(world, "Not Accepting", tags=["Job"], accepting=False)
    _teacher(world, "Ongoing Only", tags=["Job"], modes_offered="ONGOING")
    _teacher(world, "Not Verified", tags=["Job"], verify=False)
    _, asked = _teacher(world, "Already Asked", tags=["Job"])
    blocker, _ = _teacher(world, "Has Blocked", tags=["Job"])
    student, student_id = world.student()
    world.sent(student, asked)
    assert blocker.post(f"/api/v1/blocks/{student_id}").status_code == 204
    sent = world.sent(student, meera)
    assert _page(meera_client, sent["id"]) == {"suggestions": [], "others": []}

    _, free = _teacher(world, "Free Mentor", tags=["Job"])
    assert [m["id"] for m in _referrals(meera_client, sent["id"])] == [free]


@pytest.mark.usefixtures("without_model")
def test_only_the_mentor_asked_while_it_waits(world: World) -> None:
    meera_client, meera = world.mentor("Meera Iyer")
    vikram_client, _ = world.mentor("Vikram Rao")
    student, _ = world.student()
    other, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Kumar")
    page = f"{REQUESTS}/{world.sent(student, meera)['id']}"

    expect_error(vikram_client.get(f"{page}/referrals"), 403, "FORBIDDEN")
    expect_error(student.get(f"{page}/referrals"), 403, "FORBIDDEN")
    expect_error(other.get(f"{page}/referrals"), 403, "FORBIDDEN")
    expect_error(meera_client.get(f"{REQUESTS}/9999/referrals"), 404, "NOT_FOUND")
    assert meera_client.post(f"{page}/decline", json={"reason": "NO_TIME"}).status_code == 200
    expect_error(meera_client.get(f"{page}/referrals"), 409, "INVALID_TRANSITION")
