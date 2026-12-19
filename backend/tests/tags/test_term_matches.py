"""Suggestions while a student types an interest or skill (GET /tags/matches)."""

import pytest
from fastapi.testclient import TestClient

from app.modules.tags import service as tags_service
from app.modules.tags.constants import TERM_MATCH_LIMIT
from tests.helpers import create_tag, expect_error
from tests.tags.test_duplicates import FakeModel
from tests.world import World

MATCHES = "/api/v1/tags/matches"


@pytest.fixture(autouse=True)
def no_model(monkeypatch: pytest.MonkeyPatch) -> None:
    """Text alone, whether or not this machine has the model, unless a test sets one."""
    monkeypatch.setattr(tags_service.embeddings, "load", lambda _: None)


@pytest.fixture
def student(world: World) -> TestClient:
    """Skills Python and SQL from the world, plus a few more."""
    for name in ("System design", "Statistics", "Machine learning"):
        world.tags[name] = create_tag(world.admin, "SKILL", name)["id"]
    return world.student()[0]


def _matches(student: TestClient, q: str, kind: str = "SKILL") -> tuple[str | None, bool, list[str]]:
    response = student.get(MATCHES, params={"type": kind, "q": q})
    assert response.status_code == 200, response.text
    body = response.json()
    return body["term"], body["can_add"], [tag["name"] for tag in body["suggestions"]]


def test_the_same_term_comes_first_and_cant_be_added_again(student: TestClient) -> None:
    assert _matches(student, "ml") == ("Machine learning", False, ["Machine learning"])
    assert _matches(student, "  statistics ") == ("Statistics", False, ["Statistics"])


def test_names_that_start_with_the_text_then_names_with_a_word_that_does(student: TestClient) -> None:
    # Shorter names first among equals. One letter can't be a tag, so there's nothing to add.
    assert _matches(student, "s") == (None, False, ["SQL", "Statistics", "System design"])
    assert _matches(student, "stat") == ("Stat", True, ["Statistics"])
    assert _matches(student, "des") == ("Des", True, ["System design"])


def test_tags_that_may_be_the_same_thing_come_last(student: TestClient, world: World) -> None:
    create_tag(world.admin, "SKILL", "Sys design")
    assert _matches(student, "Machne learning") == ("Machne learning", True, ["Machine learning"])  # A typo.
    assert _matches(student, "sys design") == ("Sys design", False, ["Sys design", "System design"])


def test_the_model_adds_tags_close_in_meaning(student: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    model = FakeModel(["neural networks", "Machine learning"])
    monkeypatch.setattr(tags_service.embeddings, "load", lambda _: model)
    assert _matches(student, "neural networks") == ("Neural network", True, ["Machine learning"])


def test_nothing_alike_leaves_only_the_text_to_add(student: TestClient) -> None:
    assert _matches(student, "Golang") == ("Golang", True, [])
    assert _matches(student, "AI") == ("Artificial intelligence", True, [])  # The alias is what would be saved.
    assert _matches(student, "   ") == (None, False, [])
    assert _matches(student, "py", "DOMAIN") == ("Py", True, [])  # Skills aren't interests.


def test_at_most_a_few_suggestions(student: TestClient, world: World) -> None:
    for i in range(TERM_MATCH_LIMIT + 2):
        create_tag(world.admin, "SKILL", f"Python {i}")
    assert len(_matches(student, "python")[2]) == TERM_MATCH_LIMIT


def test_retired_and_merged_terms(student: TestClient, world: World) -> None:
    admin, sql = world.admin, world.tags["SQL"]
    admin.patch(f"/api/v1/admin/tags/{sql}", json={"active": False})
    assert _matches(student, "sql") == ("SQL", False, [])  # Retired: neither offered nor added.

    golang = create_tag(admin, "SKILL", "Golang")
    go = create_tag(admin, "SKILL", "Go")
    admin.post(f"/api/v1/admin/tags/{golang['id']}/merge", json={"into_id": go["id"]})
    assert _matches(student, "golang")[:2] == ("Golang", False)
    assert _matches(student, "golang")[2][0] == "Go"


def test_only_students_ask_and_only_for_interests_and_skills(student: TestClient, world: World) -> None:
    expect_error(student.get(MATCHES, params={"type": "PATHWAY", "q": "job"}), 400, "VALIDATION")
    expect_error(student.get(MATCHES, params={"type": "SKILL", "q": "x" * 161}), 400, "VALIDATION")
    mentor, _ = world.mentor("Meera Iyer")
    expect_error(mentor.get(MATCHES, params={"type": "SKILL", "q": "py"}), 403, "FORBIDDEN")
