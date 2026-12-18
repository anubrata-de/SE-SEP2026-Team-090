"""Possible duplicate tags: the signals (duplicates.py), the admin list, "not the same", and merging."""

from collections.abc import Callable, Sequence

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.modules.audit.models import AuditLog
from app.modules.tags import duplicates
from app.modules.tags import service as tags_service
from app.modules.tags.constants import DuplicateSignal
from tests.helpers import OTHER_STUDENT_EMAIL, THIRD_STUDENT_EMAIL, FakeGoogle, create_tag, expect_error, sign_up_student
from tests.world import World

TAGS = "/api/v1/tags"
ADMIN_TAGS = "/api/v1/admin/tags"
DUPLICATES = f"{ADMIN_TAGS}/duplicates"


class FakeModel:
    """Names in the same group are the same meaning (cosine 1), all others unrelated (cosine 0)."""

    def __init__(self, *groups: Sequence[str]) -> None:
        self.group = {name: i for i, names in enumerate(groups) for name in names}

    def embed(self, texts: Sequence[str]) -> np.ndarray:
        size = len(self.group) + len(texts)
        rows = np.zeros((len(texts), size), np.float32)
        for row, text in enumerate(texts):
            rows[row, self.group.get(text, len(self.group) + row)] = 1
        return rows


@pytest.fixture(autouse=True)
def no_model(monkeypatch: pytest.MonkeyPatch) -> None:
    """Spelling alone, whether or not this machine has the model, unless a test sets one."""
    monkeypatch.setattr(tags_service.embeddings, "load", lambda _: None)


def _pairs(admin: TestClient) -> list[tuple[str, str, str]]:
    response = admin.get(DUPLICATES)
    assert response.status_code == 200, response.text
    return [(d["tags"][0]["name"], d["tags"][1]["name"], d["signal"]) for d in response.json()]


@pytest.mark.parametrize(
    ("a", "b", "signal"),
    [
        ("APIs", "API", DuplicateSignal.SAME_TERM),
        ("ML", "Machine learning", DuplicateSignal.SAME_TERM),  # An alias in terms.json.
        ("RL", "Reinforcement learning", DuplicateSignal.INITIALS),
        ("DSA", "Data structures and algorithms", DuplicateSignal.INITIALS),
        ("Sys design", "System design", DuplicateSignal.SHORTENED),
        ("Go", "Golang", DuplicateSignal.SHORTENED),
        ("Front-end", "Frontend", DuplicateSignal.SPELLING),
        ("Optimisation", "Optimization", DuplicateSignal.SPELLING),
    ],
)
def test_signals_that_list_a_pair(a: str, b: str, signal: DuplicateSignal) -> None:
    found = duplicates.likeness(a, b)
    assert found is not None and found.signal == signal
    assert 0 < found.score <= 1


@pytest.mark.parametrize(
    ("a", "b"), [("Python", "Java"), ("C", "C++"), ("C++", "C#"), ("SQL", "NoSQL"), ("Finance", "Fintech"), ("AI", "AR")]
)
def test_different_things_are_not_listed_on_spelling(a: str, b: str) -> None:
    assert duplicates.likeness(a, b) is None


def test_meaning_lists_a_pair_only_above_its_threshold() -> None:
    assert duplicates.likeness("University applications", "College applications", 0.9) == duplicates.Likeness(
        0.9, DuplicateSignal.MEANING
    )
    assert duplicates.likeness("University applications", "College applications", duplicates.MEANING_MIN - 0.01) is None


def test_admins_see_possible_duplicates_by_type_with_uses_and_the_more_used_first(world: World) -> None:
    admin = world.admin
    ml = create_tag(admin, "SKILL", "ML")
    machine_learning = create_tag(admin, "SKILL", "Machine learning")
    create_tag(admin, "DOMAIN", "Machine learning")  # Another type: never paired with the skill.
    create_tag(admin, "SKILL", "Pythons")
    switched_off = create_tag(admin, "SKILL", "SQLs")
    admin.patch(f"{ADMIN_TAGS}/{switched_off['id']}", json={"active": False})  # Inactive tags aren't listed.
    world.student(tags=["Python"])
    world.mentor("Meera Iyer", tags=["Python"])

    listed = admin.get(DUPLICATES).json()
    assert [(d["tags"][0]["name"], d["tags"][1]["name"], d["signal"], d["score"]) for d in listed] == [
        ("ML", "Machine learning", "SAME_TERM", 1.0),
        ("Python", "Pythons", "SAME_TERM", 1.0),
    ]
    python = listed[1]["tags"][0]
    assert python == {"id": world.tags["Python"], "type": "SKILL", "name": "Python", "active": True, "uses": 2}
    # Equal uses: the older tag first.
    assert [t["id"] for t in listed[0]["tags"]] == [ml["id"], machine_learning["id"]]


def test_the_model_adds_pairs_close_in_meaning(world: World, monkeypatch: pytest.MonkeyPatch) -> None:
    create_tag(world.admin, "DOMAIN", "College applications")
    create_tag(world.admin, "DOMAIN", "University applications")
    model = FakeModel(["College applications", "University applications"])
    monkeypatch.setattr(tags_service.embeddings, "load", lambda _: model)
    assert _pairs(world.admin) == [("College applications", "University applications", "MEANING")]


def test_a_pair_marked_not_the_same_leaves_the_list(world: World) -> None:
    admin = world.admin
    java = create_tag(admin, "SKILL", "Java")
    javascript = create_tag(admin, "SKILL", "JavaScript")
    assert _pairs(admin) == [("Java", "JavaScript", "SHORTENED")]

    for _ in range(2):  # Saying it twice is fine.
        response = admin.post(f"{DUPLICATES}/dismissals", json={"tag_ids": [javascript["id"], java["id"]]})
        assert response.status_code == 204, response.text
    assert _pairs(admin) == []

    expect_error(admin.post(f"{DUPLICATES}/dismissals", json={"tag_ids": [java["id"], java["id"]]}), 400, "VALIDATION", "tag_ids")
    expect_error(admin.post(f"{DUPLICATES}/dismissals", json={"tag_ids": [java["id"], 999]}), 404, "NOT_FOUND")
    pathway = world.tags["Job"]
    expect_error(admin.post(f"{DUPLICATES}/dismissals", json={"tag_ids": [java["id"], pathway]}), 400, "VALIDATION", "tag_ids")


def test_merging_moves_profiles_and_requests_and_retires_the_tag(app: FastAPI, world: World) -> None:
    admin = world.admin
    pathways = world.tags["Job"], world.tags["Research"]
    jobs = create_tag(admin, "PATHWAY", "Jobs")
    world.tags["Jobs"] = jobs["id"]
    mentor, mentor_id = world.mentor("Meera Iyer", tags=["Jobs"])
    both, _ = world.student(tags=["Job", "Jobs"])
    only_merged, _ = world.student(email=OTHER_STUDENT_EMAIL, name="Ravi Das", tags=["Jobs"])
    request = world.sent(only_merged, mentor_id, decision_tag_id=jobs["id"])

    response = admin.post(f"{ADMIN_TAGS}/{jobs['id']}/merge", json={"into_id": pathways[0]})
    assert response.status_code == 200, response.text
    assert response.json() == {
        "kept": {"id": pathways[0], "type": "PATHWAY", "name": "Job", "active": True},
        "merged": {"id": jobs["id"], "type": "PATHWAY", "name": "Jobs", "active": False},
        "profiles_moved": 2,  # The mentor and Ravi; the other student already had Job.
    }

    def pathway_names(client: TestClient, path: str) -> list[str]:
        return [t["name"] for t in client.get(path).json()["pathways"]]

    assert pathway_names(both, "/api/v1/me/student-profile") == ["Job"]
    assert pathway_names(only_merged, "/api/v1/me/student-profile") == ["Job"]
    assert pathway_names(mentor, "/api/v1/me/mentor-profile") == ["Job"]
    assert mentor.get(f"/api/v1/requests/{request['id']}").json()["decision"]["name"] == "Job"
    assert _pairs(admin) == []

    with app.state.session_factory() as db:
        row = db.scalars(select(AuditLog).where(AuditLog.action == "MERGE")).one()
        assert (row.entity_id, row.from_status, row.to_status) == (jobs["id"], "Jobs", "Job")
        assert row.reason == f"Merged into tag {pathways[0]}; 2 profiles moved."


def test_a_student_typing_a_merged_term_gets_the_kept_tag_until_it_is_switched_back_on(
    browser: Callable[[], TestClient], google: FakeGoogle, world: World
) -> None:
    admin = world.admin
    golang = create_tag(admin, "SKILL", "Golang")
    go = create_tag(admin, "SKILL", "Go")
    student = browser()
    sign_up_student(student, google, THIRD_STUDENT_EMAIL)
    assert admin.post(f"{ADMIN_TAGS}/{golang['id']}/merge", json={"into_id": go["id"]}).status_code == 200
    assert student.post(TAGS, json={"type": "SKILL", "name": "golang"}).json()["id"] == go["id"]

    # Merging Go on into a third tag carries Golang with it.
    go_language = create_tag(admin, "SKILL", "Go language")
    assert admin.post(f"{ADMIN_TAGS}/{go['id']}/merge", json={"into_id": go_language["id"]}).status_code == 200
    assert student.post(TAGS, json={"type": "SKILL", "name": "golang"}).json()["id"] == go_language["id"]

    admin.patch(f"{ADMIN_TAGS}/{golang['id']}", json={"active": True})
    assert student.post(TAGS, json={"type": "SKILL", "name": "golang"}).json()["id"] == golang["id"]


def test_merges_need_two_tags_of_one_type_and_an_active_one_to_keep(world: World) -> None:
    admin, tags = world.admin, world.tags
    merge = f"{ADMIN_TAGS}/{tags['Python']}/merge"
    expect_error(admin.post(merge, json={"into_id": tags["Python"]}), 400, "VALIDATION", "into_id")
    expect_error(admin.post(merge, json={"into_id": tags["Finance"]}), 400, "VALIDATION", "into_id")
    expect_error(admin.post(merge, json={"into_id": 999}), 404, "NOT_FOUND")
    admin.patch(f"{ADMIN_TAGS}/{tags['SQL']}", json={"active": False})
    expect_error(admin.post(merge, json={"into_id": tags["SQL"]}), 409, "TAG_INACTIVE")


def test_only_admins_see_and_settle_duplicates(world: World) -> None:
    student, _ = world.student()
    tags = world.tags
    expect_error(student.get(DUPLICATES), 403, "FORBIDDEN")
    expect_error(student.post(f"{DUPLICATES}/dismissals", json={"tag_ids": [tags["Python"], tags["SQL"]]}), 403, "FORBIDDEN")
    expect_error(student.post(f"{ADMIN_TAGS}/{tags['SQL']}/merge", json={"into_id": tags["Python"]}), 403, "FORBIDDEN")
