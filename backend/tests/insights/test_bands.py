"""How mentors are banded, at the edges of each threshold. Students have the Progress Index (test_progress.py)."""

import pathlib
import re

import pytest

from app.modules.discovery.schemas import RatingSummary
from app.modules.insights import constants
from app.modules.insights.bands import mentor_band

HEALTH_TS = pathlib.Path(__file__).resolve().parents[3] / "frontend" / "src" / "utils" / "health.ts"


def _rating(average: float | None, count: int | None = None) -> RatingSummary:
    return RatingSummary(count=count if count is not None else (3 if average is not None else 0), average=average, min_count=3)


@pytest.mark.parametrize(
    ("average", "answered", "expired", "band"),
    [
        (None, 0, 0, "NEW"),
        (None, 1, 0, "NEW"),  # One request isn't enough to judge...
        (None, 0, 1, "NEW"),
        (None, 2, 0, "STEADY"),  # ...two are, but HIGH needs a rating too.
        (None, 1, 1, "STEADY"),  # Exactly 50% answered
        (None, 1, 2, "LOW"),
        (3.4, 0, 0, "LOW"),
        (3.5, 0, 0, "STEADY"),
        (4.4, 5, 0, "STEADY"),
        (4.5, 0, 0, "HIGH"),
        (4.5, 0, 1, "HIGH"),  # One expired request isn't enough to judge.
        (4.5, 4, 1, "HIGH"),  # Exactly 80% answered
        (4.5, 3, 1, "STEADY"),
        (5.0, 0, 2, "LOW"),  # A good rating doesn't make up for not replying.
        (3.4, 9, 0, "LOW"),
    ],
)
def test_mentor_bands(average: float | None, answered: int, expired: int, band: str) -> None:
    assert mentor_band(_rating(average), answered, expired)[0] == band


def test_the_reason_that_decided_the_band_comes_first() -> None:
    assert mentor_band(_rating(4.6, 7), 3, 0)[1] == ["Average rating 4.6 from 7 ratings", "Answered 3 of 3 requests before expiry"]
    assert mentor_band(_rating(5.0), 0, 2)[1] == ["Answered 0 of 2 requests before expiry", "Average rating 5.0 from 3 ratings"]
    assert mentor_band(_rating(2.0), 0, 2)[1][0] == "Average rating 2.0 from 3 ratings"
    assert mentor_band(_rating(None), 1, 0)[1] == ["No ratings yet", "Answered 1 of 1 request before expiry"]
    assert mentor_band(_rating(None, 1), 0, 0)[1] == [
        "1 rating so far, too few for an average",
        "No requests answered or expired yet",
    ]


@pytest.mark.skipif(not HEALTH_TS.exists(), reason="the frontend isn't checked out")
def test_the_thresholds_match_the_page_that_explains_them() -> None:
    source = HEALTH_TS.read_text()
    for name, threshold in [("rating", constants.RATING), ("replyRate", constants.REPLY_RATE), ("attendance", constants.ATTENDANCE)]:
        found = re.search(rf"\b{name}: {{ good: ([\d.]+), low: ([\d.]+) }}", source)
        assert found and tuple(map(float, found.groups())) == threshold, name
    found = re.search(r"\bminEvidence: (\d+)", source)
    assert found and int(found[1]) == constants.MIN_EVIDENCE
    found = re.search(r"\bprogress: { high: (\d+), steady: (\d+), minDue: (\d+), minWeeks: (\d+) }", source)
    expected = (constants.PROGRESS_HIGH, constants.PROGRESS_STEADY, constants.MIN_DUE_SESSIONS, constants.ENGAGEMENT_MIN_WEEKS)
    assert found and tuple(map(int, found.groups())) == expected, "progress"
    weights = re.search(r"\bprogressWeights: { attendance: ([\d.]+), rating: ([\d.]+), engagement: ([\d.]+), initiative: ([\d.]+) }", source)
    assert weights and tuple(map(float, weights.groups())) == tuple(constants.PROGRESS_WEIGHTS), "progressWeights"
