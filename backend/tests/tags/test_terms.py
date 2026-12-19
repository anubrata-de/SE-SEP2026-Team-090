"""Interests and skills students add themselves: POST /tags and the name each term gets (D-18)."""

import pathlib
from collections.abc import Callable

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.modules.audit.models import AuditLog
from app.modules.tags.terms import term_name
from tests.helpers import FakeGoogle, create_tag, expect_error, sign_in_admin, sign_up_mentor, sign_up_student

TAGS = "/api/v1/tags"
ROOT = pathlib.Path(__file__).resolve().parents[3]


def test_the_frontend_mock_has_the_same_word_lists() -> None:
    backend = ROOT / "backend" / "app" / "modules" / "tags" / "terms.json"
    assert (ROOT / "frontend" / "src" / "mocks" / "terms.json").read_text() == backend.read_text()


# The same cases are in frontend/tests/mocks/matching.test.ts.
@pytest.mark.parametrize(
    ("typed", "name"),
    [
        ("  neural   NETWORKS ", "Neural network"),
        ("Case studies", "Case study"),
        ("Analyses", "Analysis"),
        ("ML", "Machine learning"),
        ("ml engineering", "ML engineering"),
        ("apis", "API"),
        ("LLMs", "LLM"),
        ("javascript", "JavaScript"),
        ("natural language processing", "NLP"),
        ("c++", "C++"),
        # Words that only look plural.
        ("statistics", "Statistics"),
        ("saas", "SaaS"),
        ("Keras", "Keras"),
        ("gis", "GIS"),
        ("business", "Business"),
        ("DevOps", "DevOps"),
    ],
)
def test_a_term_gets_one_name_however_it_is_typed(typed: str, name: str) -> None:
    assert term_name(typed) == name
    assert term_name(name) == name


def test_a_student_adds_a_term_and_the_next_spelling_reuses_it(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    student = browser()
    me = sign_up_student(student, google)
    added = student.post(TAGS, json={"type": "SKILL", "name": "neural networks"})
    assert added.status_code == 200, added.text
    tag = added.json()
    assert tag == {"id": tag["id"], "type": "SKILL", "name": "Neural network", "active": True}
    assert student.post(TAGS, json={"type": "SKILL", "name": " Neural  Network "}).json() == tag
    assert student.get(TAGS).json() == [tag]
    # The same words as an interest are another tag.
    assert student.post(TAGS, json={"type": "DOMAIN", "name": "neural networks"}).json()["id"] != tag["id"]

    with app.state.session_factory() as db:
        rows = list(db.scalars(select(AuditLog).where(AuditLog.entity_type == "TAG", AuditLog.entity_id == tag["id"])))
        assert [(row.actor_id, row.action) for row in rows] == [(me["id"], "CREATE")]


def test_a_term_reuses_an_admins_tag_but_not_a_retired_one(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    admin, student = browser(), browser()
    sign_in_admin(admin, google)
    sign_up_student(student, google)
    plural = create_tag(admin, "SKILL", "Databases")
    assert student.post(TAGS, json={"type": "SKILL", "name": "database"}).json() == plural

    admin.patch(f"/api/v1/admin/tags/{plural['id']}", json={"active": False})
    expect_error(student.post(TAGS, json={"type": "SKILL", "name": "database"}), 409, "TAG_INACTIVE")


def test_terms_are_for_students_and_never_pathways(browser: Callable[[], TestClient], google: FakeGoogle) -> None:
    student, mentor = browser(), browser()
    sign_up_student(student, google)
    sign_up_mentor(mentor, google)
    expect_error(mentor.post(TAGS, json={"type": "SKILL", "name": "Rust"}), 403, "FORBIDDEN")
    expect_error(student.post(TAGS, json={"type": "PATHWAY", "name": "Travel"}), 400, "VALIDATION", "type")
    for name in ("", "   ", "x", "!!", "x" * 41):
        expect_error(student.post(TAGS, json={"type": "SKILL", "name": name}), 400, "VALIDATION", "name")
    assert student.get(TAGS).json() == []
