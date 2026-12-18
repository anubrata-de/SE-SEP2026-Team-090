"""POST /requests/coach: tips on a draft request, and how close it is to the mentor's experience."""

import pathlib

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.modules.discovery import embeddings
from app.modules.requests.coach import is_specific, writing_tips
from app.modules.requests.models import MentoringRequest
from tests.helpers import expect_error
from tests.world import World

COACH = "/api/v1/requests/coach"
ROOT = pathlib.Path(__file__).resolve().parents[3]
MODEL_DIR = ROOT / "backend" / "models" / "bge-small-en-v1.5"
TRIED = "Read three firms' careers pages, did two online courses and asked a senior who works in banking."
needs_model = pytest.mark.skipif(embeddings.load(str(MODEL_DIR)) is None, reason="the text model isn't downloaded")


def _codes(question: str, tried: str = TRIED) -> set[str]:
    return {tip.code for tip in writing_tips(question, tried, "Kiran")}


# ---- How it's written ----------------------------------------------------------------------


def test_a_clear_specific_question_gets_no_writing_tips() -> None:
    assert _codes("Should I take the analyst offer in Pune or wait for the quant internship results in March?") == set()


def test_a_vague_question_is_asked_for_details() -> None:
    assert "VAGUE" in _codes("Can you guide me and give any advice on my career please?")


def test_a_statement_with_no_question_is_asked_for_one() -> None:
    assert "NO_QUESTION" in _codes("I like markets and maths and I've been reading about trading firms in Mumbai.")


def test_a_list_of_questions_is_asked_to_pick() -> None:
    assert "TOO_MANY_QUESTIONS" in _codes("Is it hard? Which firm? What salary? Should I learn C++? Is Python enough?")


@pytest.mark.parametrize("tried", ["nothing", "Not yet", "googled", "asked one friend"])
def test_thin_what_ive_tried_is_asked_for_more(tried: str) -> None:
    assert "TRIED_THIN" in _codes("Should I take the analyst offer in Pune or wait for the quant results?", tried)


def test_repeating_the_question_as_what_ive_tried_is_pointed_out() -> None:
    question = "Should I learn C++ or Python first for quant developer interviews at trading firms?"
    assert "REPEATS_TRIED" in _codes(question, "learn C++ or Python first for quant developer interviews at trading firms")


@pytest.mark.parametrize(
    ("question", "specific"),
    [
        ("Should I apply this year or next?", True),  # options
        ("How do I get into data science?", True),  # a field
        ("What should I do after 2026?", True),  # a date
        ("How do people get hired at Jane Street?", True),  # a name mid-sentence
        ("What should I do with my life now?", False),
    ],
)
def test_what_counts_as_specific(question: str, specific: bool) -> None:
    assert is_specific(question) is specific


# ---- The route -----------------------------------------------------------------------------


@pytest.fixture
def without_model(app: FastAPI, monkeypatch: pytest.MonkeyPatch, tmp_path: pathlib.Path) -> None:
    monkeypatch.setattr(app.state.settings, "embedding_model_dir", str(tmp_path / "none"))


@pytest.fixture
def with_model(app: FastAPI, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(app.state.settings, "embedding_model_dir", str(MODEL_DIR))


def _quant(world: World) -> int:
    return world.mentor(
        "Kiran Shetty",
        tags=["Job", "Finance"],
        current_role="Quant developer",
        organisation="Trading firm",
        experience="Quant developer at a trading firm: pricing models and low-latency execution.",
    )[1]


def _analyst(world: World) -> int:
    return world.mentor("Kavya Nair", tags=["Job", "SQL"], experience="Data analyst at an e-commerce company: SQL rounds and dashboards.")[1]


def _coach(student: TestClient, mentor_id: int, question: str, **changes: object) -> dict:
    response = student.post(COACH, json={"mentor_id": mentor_id, "question": question, "already_tried": TRIED, **changes})
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.usefixtures("without_model")
def test_without_the_model_a_shared_field_is_a_good_fit(world: World) -> None:
    quant = _quant(world)
    student, _ = world.student()
    fit = _coach(student, quant, "Which quantitative finance skills should I build before applying in 2027?")["fit"]
    assert fit["level"] == "GOOD"
    assert "Kiran's experience (Quant developer)" in fit["message"]


@pytest.mark.usefixtures("without_model")
def test_without_the_model_a_far_question_names_closer_open_mentors(world: World) -> None:
    quant, analyst = _quant(world), _analyst(world)
    student, _ = world.student()
    fit = _coach(student, analyst, "Which quantitative finance skills should I build before applying in 2027?")["fit"]
    assert fit["level"] == "WEAK"
    assert [mentor["id"] for mentor in fit["better"]] == [quant]


@pytest.mark.usefixtures("without_model")
def test_without_the_model_a_question_naming_no_field_isnt_judged(world: World) -> None:
    analyst = _analyst(world)
    student, _ = world.student()
    question = "Should I take the offer in Pune or wait until March for the other one?"
    assert _coach(student, analyst, question, already_tried="Talked to my parents and two seniors from my batch about both offers.")["fit"] is None


@needs_model
@pytest.mark.usefixtures("with_model")
def test_the_model_matches_by_meaning_without_shared_words(world: World) -> None:
    quant, analyst = _quant(world), _analyst(world)
    _, researcher = world.mentor(
        "Ananya Pillai",
        tags=["Research"],
        current_role="Research assistant",
        organisation="University research lab",
        experience="Joined a lab after the BS. Can help with approaching professors and writing a research statement.",
    )
    student, _ = world.student()
    question = "I'm fascinated by markets, options pricing and writing code that buys and sells automatically. Where do I start?"
    assert _coach(student, quant, question)["fit"]["level"] == "GOOD"
    assert _coach(student, analyst, question)["fit"]["level"] == "PARTIAL"  # Some overlap: an analyst works with numbers.
    weak = _coach(student, researcher, question)["fit"]
    assert weak["level"] == "WEAK"
    assert [mentor["id"] for mentor in weak["better"]][0] == quant


@pytest.mark.usefixtures("without_model")
def test_a_decision_the_mentor_doesnt_help_with_is_pointed_out(world: World) -> None:
    analyst = _analyst(world)
    student, _ = world.student()
    tips = _coach(student, analyst, "Should I take the offer in Pune or wait?", decision_tag_id=world.tags["Research"])["tips"]
    assert {"code": "PATHWAY_NOT_OFFERED", "message": "Kavya doesn't list Research among the decisions they help with. Say why you chose Kavya."} in tips


@pytest.mark.usefixtures("without_model")
def test_coaching_saves_nothing_and_is_for_students_only(world: World) -> None:
    mentor_client, analyst = world.mentor("Kavya Nair", tags=["Job"])
    student, _ = world.student()
    _coach(student, analyst, "Any advice?", already_tried="nothing")
    with world.app.state.session_factory() as db:
        assert db.query(MentoringRequest).count() == 0
    expect_error(mentor_client.post(COACH, json={"mentor_id": analyst, "question": "Any advice?"}), 403, "FORBIDDEN")


@pytest.mark.usefixtures("without_model")
def test_a_mentor_the_student_cant_see_is_not_found(world: World) -> None:
    _, hidden = world.mentor("Kavya Nair", tags=["Job"])
    world.hide(hidden)
    student, _ = world.student()
    expect_error(student.post(COACH, json={"mentor_id": hidden, "question": "Any advice?"}), 404, "NOT_FOUND")
