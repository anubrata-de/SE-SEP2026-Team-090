"""Matching by meaning (D-18): which terms are close, and how that ranks suggestions."""

import json
import pathlib

import pytest

from app.modules.discovery.semantics import closeness, similarity
from app.modules.tags.constants import TagType
from app.modules.tags.models import Tag
from tests.helpers import create_tag
from tests.world import World

ROOT = pathlib.Path(__file__).resolve().parents[3]
FIELDS = ROOT / "backend" / "app" / "modules" / "discovery" / "related_fields.json"
SUGGESTIONS = "/api/v1/mentors/suggestions"
UNRELATED = "Museum curator"  # A job title in none of the fields.


def _tags(*names: str, kind: TagType = TagType.DOMAIN, start: int = 1) -> list[Tag]:
    return [Tag(id=start + i, type=kind, name=name, active=True) for i, name in enumerate(names)]


def test_the_frontend_mock_has_the_same_fields() -> None:
    assert (ROOT / "frontend" / "src" / "mocks" / "relatedFields.json").read_text() == FIELDS.read_text()


def test_the_table_is_sound() -> None:
    data = json.loads(FIELDS.read_text())
    phrases = [phrase for names in data["fields"].values() for phrase in names]
    assert len(phrases) == len(set(phrases))
    pairs = [frozenset(row[:2]) for row in data["related"]]
    assert len(pairs) == len(set(pairs))
    assert all(len(pair) == 2 and pair <= data["fields"].keys() for pair in pairs)
    assert all(0 < row[2] < 1 for row in data["related"])


# The same cases are in frontend/tests/mocks/matching.test.ts.
@pytest.mark.parametrize(
    ("a", "b", "expected"),
    [
        ("Data science", "AI engineer", 0.8),
        ("Machine learning", "Deep learning", 0.8),
        ("Quantitative finance", "Finance", 0.7),  # Read as one phrase, not as Finance.
        ("Entrepreneurship", "Co-founder", 0.8),
        ("Finance", "finance", 1.0),
        ("Finance", "Data analyst", 0.0),
        ("Maintenance", "ML engineer", 0.0),  # Whole words only: "ai" is inside "maintenance".
        ("Beekeeping", "Pottery", 0.0),
    ],
)
def test_closeness(a: str, b: str, expected: float) -> None:
    assert closeness(a, b) == closeness(b, a) == expected


def test_similarity_runs_from_0_to_1_and_a_shared_tag_beats_a_related_one() -> None:
    [science, ai, finance] = _tags("Data science", "AI research", "Finance")
    assert similarity([science], [science], UNRELATED).rank == 1
    assert similarity([science], [ai], UNRELATED).rank == pytest.approx(0.8**2)
    assert similarity([science], [finance], UNRELATED).rank == 0
    assert similarity([science], [], UNRELATED).rank == 0
    # One mentor tag can't match several of the student's.
    several = _tags("Machine learning", "Deep learning", "NLP", start=10)
    assert similarity(several, [ai], UNRELATED).rank == pytest.approx((2 * 0.8) ** 2 / (6 * 2))


def test_a_job_title_can_help_but_never_hurts() -> None:
    [science, finance] = _tags("Data science", "Finance")
    assert similarity([science], [finance], "AI engineer").related == [("Data science", "AI engineer")]
    assert similarity([science], [science], "Founder") == similarity([science], [science], UNRELATED)


def test_pathways_match_only_when_they_are_the_same() -> None:
    startup = _tags("Startup", kind=TagType.PATHWAY)
    assert similarity(startup, _tags("Entrepreneurship", start=5), "Founder").rank == 0


def test_related_mentors_are_suggested_below_those_who_share_the_tag(world: World) -> None:
    ai = create_tag(world.admin, "DOMAIN", "AI research")
    world.tags[ai["name"]] = ai["id"]
    world.mentor("Ananya Pillai", tags=["AI research"], current_role="Research fellow")
    world.mentor("Sana Kapoor", tags=["Finance"], current_role="AI engineer")
    world.mentor("Zoya Khan", tags=["Data science"], current_role=UNRELATED)
    world.mentor("Kabir Shah", tags=["Finance"], current_role=UNRELATED)
    student, _ = world.student(tags=["Data science"])

    assert [(item["name"], item["score"], item["reasons"]) for item in student.get(SUGGESTIONS).json()] == [
        ("Zoya Khan", 2, ["Same domain: Data science"]),
        ("Ananya Pillai", 0, ["Related: Data science and AI research"]),
        ("Sana Kapoor", 0, ["Related: Data science and AI engineer"]),
    ]


def test_a_term_a_student_adds_matches_at_once(world: World) -> None:
    world.mentor("Sana Kapoor", current_role="AI engineer")
    student, _ = world.student()
    assert student.get(SUGGESTIONS).json() == []
    tag = student.post("/api/v1/tags", json={"type": "SKILL", "name": "neural networks"}).json()
    profile = {"level": "DIPLOMA", "expected_graduation": "2027", "summary": "", "tag_ids": [tag["id"]]}
    assert student.put("/api/v1/me/student-profile", json=profile).status_code == 200
    assert [item["reasons"] for item in student.get(SUGGESTIONS).json()] == [["Related: Neural network and AI engineer"]]
