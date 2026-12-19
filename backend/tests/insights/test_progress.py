"""The Progress Index formulas, against the hand-worked numbers in PROGRESS-TRACKING.md."""

import json
import math
import pathlib
from dataclasses import replace

import pytest

from app.modules.insights.constants import PerformanceBand, ProgressFlag, Trend
from app.modules.insights.progress import (
    Evidence,
    Overdue,
    Platform,
    assess,
    baseline,
    bayesian_average,
    combine,
    cusum,
    ewma,
    gap_chance,
    session_rate,
    trend,
    weekly_activity,
    wilson_centre,
)

CASES = pathlib.Path(__file__).resolve().parents[3] / "frontend" / "tests" / "fixtures" / "progress-cases.json"
PLATFORM = Platform(rating_mean=4.2, activity_median=0.0, rating_min_count=3)
NOTHING = Evidence(completed=0, missed=0, ratings=[], weeks=[], active=True)
# The doc's CUSUM example: an 8-week baseline of 5, 4, 6, 5, 5, 4, 6, 5, then a slide.
BASELINE = [5, 4, 6, 5, 5, 4, 6, 5]
SLIDE = [2, 5, 3, 2, 2, 1]


@pytest.mark.parametrize(("attended", "due", "centre"), [(1, 2, 0.5), (2, 2, 0.71), (3, 3, 0.76), (9, 10, 0.81), (18, 20, 0.85)])
def test_the_wilson_centre_pulls_short_records_towards_a_half(attended: int, due: int, centre: float) -> None:
    assert wilson_centre(attended, due) == pytest.approx(centre, abs=0.005)
    assert wilson_centre(0, 0) is None


@pytest.mark.parametrize(
    ("ratings", "average"),
    [([5], 4.40), ([4.6] * 20, 4.55), ([3, 3], 3.72), ([3.2] * 12, 3.40)],
)
def test_the_bayesian_average_starts_from_the_platform_mean(ratings: list[float], average: float) -> None:
    assert bayesian_average(ratings, 4.2) == pytest.approx(average, abs=0.005)  # type: ignore[arg-type]


def test_weekly_activity_counts_sessions_messages_and_feedback() -> None:
    assert weekly_activity(1, 4, 1) == 3 + 4 + 2
    assert weekly_activity(0, 50, 0) == 10  # Messages are capped.


def test_ewma_and_cusum_follow_the_worked_example() -> None:
    weeks = BASELINE + SLIDE
    smoothed = ewma(weeks)
    assert [round(value, 2) for value in smoothed[7:]] == [5.08, 4.15, 4.41, 3.99, 3.39, 2.97, 2.38]
    mean, sd = baseline(weeks)
    assert (mean, round(sd, 2)) == (5.0, 0.76)
    sums, limit = cusum(weeks[8:], mean, sd)
    assert [round(value, 2) for value in sums] == [2.62, 2.24, 3.87, 6.49, 9.11, 12.73]
    assert round(limit, 2) == 3.02
    assert [value > limit for value in sums] == [False, False, True, True, True, True]  # One bad week isn't enough.


def test_a_perfectly_even_baseline_still_allows_a_slightly_quieter_week() -> None:
    sums, limit = cusum([4], 5.0, 0.0)
    assert sums == [0.75] and limit == 2.0


def test_the_trend_compares_now_with_four_weeks_ago() -> None:
    assert trend([1, 1, 1, 1]) is None
    assert trend([4, 9, 9, 9, 4.7]) == Trend.UP
    assert trend([4, 9, 9, 9, 4.5]) == Trend.FLAT
    assert trend([4, 9, 9, 9, 3.3]) == Trend.DOWN
    assert trend([0, 0, 0, 0, 0]) == Trend.FLAT
    assert trend([0, 1, 1, 1, 1]) == Trend.UP


@pytest.mark.parametrize(("sessions", "days", "rate", "flagged_after"), [(6, 84, 0.071, 42), (1, 30, 0.052, 58)])
def test_an_overdue_session_depends_on_the_students_own_rhythm(sessions: int, days: int, rate: float, flagged_after: int) -> None:
    found = session_rate(sessions, days)
    assert found == pytest.approx(rate, abs=0.0005)
    assert gap_chance(found, flagged_after) < 0.05 <= gap_chance(found, flagged_after - 1)
    assert math.log(20) / found == pytest.approx(flagged_after, abs=1)


def test_the_index_combines_the_parts_and_skips_missing_ones() -> None:
    # The worked example: 100 × (0.36·0.65 + 0.27·0.86 + 0.27·0.59 + 0.10·0.50) = 67.55, rounded.
    assert combine({"attendance": 0.65, "rating": 0.86, "engagement": 0.59, "initiative": 0.50}) == 68
    assert combine({"attendance": 0.65, "rating": None, "engagement": None, "initiative": None}) == 65
    assert combine({"attendance": None, "rating": None, "engagement": None, "initiative": None}) is None
    # Halves round up: 50.5 becomes 51.
    assert combine({"attendance": 0.505, "initiative": None}) == 51


# ---- One student -----------------------------------------------------------------------------


def test_no_data_is_new_with_no_number() -> None:
    found = assess(NOTHING, PLATFORM)
    assert (found.index, found.band, found.trend, found.flags) == (None, PerformanceBand.NEW, None, [])
    assert found.reasons == ["No agreed sessions due yet", "No mentor ratings yet"]


def test_two_of_two_ranks_below_eighteen_of_twenty() -> None:
    two = assess(replace(NOTHING, completed=2), PLATFORM)
    eighteen = assess(replace(NOTHING, completed=18, missed=2), PLATFORM)
    assert two.index is not None and eighteen.index is not None and two.index < eighteen.index


def test_a_perfect_start_isnt_judged_on_too_little() -> None:
    two = assess(replace(NOTHING, completed=2, agreed=2, proposed=1), PLATFORM)
    assert (two.index, two.band) == (67, PerformanceBand.NEW)  # A good start, but two sessions are too few to judge.
    four = assess(replace(NOTHING, completed=4, agreed=4, proposed=2), PLATFORM)
    assert (four.index, four.band) == (73, PerformanceBand.STEADY)
    rated = assess(replace(NOTHING, completed=2, agreed=2, proposed=1, ratings=[5, 5, 5]), PLATFORM)
    assert rated.band == PerformanceBand.HIGH  # A usable rating is enough evidence too.


def test_one_missed_session_moves_the_index_a_little() -> None:
    steady = replace(NOTHING, completed=9, agreed=9, proposed=4, ratings=[5, 4, 5, 4], weeks=[6] * 6)
    before = assess(steady, PLATFORM)
    after = assess(replace(steady, missed=1), PLATFORM)
    assert before.index is not None and after.index is not None
    assert 0 < before.index - after.index <= 5 and before.band == after.band


def test_a_full_student_gets_every_part_and_reason() -> None:
    found = assess(
        Evidence(completed=9, missed=1, ratings=[5, 5, 4, 4, 5], weeks=BASELINE + [5], active=True, agreed=10, proposed=4),
        replace(PLATFORM, activity_median=4.0),
    )
    assert found.attendance == pytest.approx(wilson_centre(9, 10))
    assert found.rating == pytest.approx((bayesian_average([5, 5, 4, 4, 5], 4.2) - 1) / 4)
    assert found.engagement == pytest.approx(1.0)  # Its EWMA, 5.05, is above both baselines.
    assert found.initiative == pytest.approx(wilson_centre(4, 10))
    assert (found.index, found.band, found.trend, found.flags) == (84, PerformanceBand.HIGH, Trend.FLAT, [])
    assert found.reasons == [
        "Attended 9 of 10 agreed sessions",
        "Mentors rate them 4.6 on average (5 ratings)",
        "Proposed 4 of 10 agreed sessions",
        "About as active as a month ago",
    ]


def test_engagement_waits_for_four_weeks_and_measures_against_the_platform_too() -> None:
    assert assess(replace(NOTHING, weeks=[0, 0, 0]), PLATFORM).index is None
    light = replace(NOTHING, weeks=[2, 2, 2, 2])
    assert assess(light, PLATFORM).engagement == 1.0  # As active as they usually are...
    assert assess(light, replace(PLATFORM, activity_median=4.0)).engagement == pytest.approx(0.5)  # ...but light.
    quiet = assess(replace(NOTHING, completed=2, weeks=[1, 1, 1, 1]), replace(PLATFORM, activity_median=4.0))
    assert quiet.reasons[0] == "Little activity in recent weeks"  # Under half the usual is named first.


def test_a_single_quiet_week_doesnt_flag_but_a_sustained_drop_does() -> None:
    quiet = assess(replace(NOTHING, weeks=[*BASELINE, 2]), PLATFORM)
    assert quiet.flags == []
    dropping = assess(replace(NOTHING, weeks=[*BASELINE, 2, 5, 3]), PLATFORM)
    assert dropping.flags == [ProgressFlag.ACTIVITY_DROPPING]
    assert dropping.band == PerformanceBand.LOW
    assert dropping.reasons[0] == "Less active than their usual for several weeks"
    recovered = assess(replace(NOTHING, weeks=[*BASELINE, 2, 5, 3, 5]), PLATFORM)
    assert recovered.flags == []  # Back to their usual this week, though the sum is still over the limit.


def test_only_an_active_mentorship_raises_a_drop_or_an_overdue_session() -> None:
    gap = Overdue(sessions=6, active_days=84, days_since=42)  # The doc's first example
    flagged = assess(replace(NOTHING, completed=6, weeks=[*BASELINE, 2, 5, 3], overdue=gap), PLATFORM)
    assert flagged.flags == [ProgressFlag.OVERDUE_SESSION, ProgressFlag.ACTIVITY_DROPPING]
    assert flagged.reasons[0] == "No session for 42 days, long for them (usually one every 14 days)"
    paused = assess(replace(NOTHING, completed=6, weeks=[*BASELINE, 2, 5, 3], overdue=gap, active=False), PLATFORM)
    assert paused.flags == []


def test_a_first_session_is_overdue_after_thirty_days() -> None:
    def waiting(days: float) -> Evidence:
        return replace(NOTHING, weeks=[10] * 4, overdue=Overdue(sessions=0, active_days=days, days_since=days))

    assert assess(waiting(29.9), PLATFORM).flags == []
    found = assess(waiting(30), PLATFORM)
    assert (found.flags, found.band, found.index) == ([ProgressFlag.OVERDUE_SESSION], PerformanceBand.LOW, None)
    assert found.reasons[0] == "No session held yet, 30 days after their mentorship began"
    # Not when a session is booked (service.py gives no Overdue then), nor while paused.
    assert assess(replace(waiting(90), overdue=None), PLATFORM).flags == []
    assert assess(replace(waiting(90), active=False), PLATFORM).flags == []


def test_a_second_session_is_overdue_thirty_days_after_the_first() -> None:
    def waiting(days: float, sessions: int = 1) -> Evidence:
        overdue = Overdue(sessions=sessions, active_days=days + 7, days_since=days)
        return replace(NOTHING, completed=sessions, agreed=sessions, overdue=overdue)

    assert assess(waiting(29.9), PLATFORM).flags == []
    found = assess(waiting(30.5), PLATFORM)
    assert (found.flags, found.band) == ([ProgressFlag.OVERDUE_SESSION], PerformanceBand.LOW)
    assert found.reasons[0] == "No second session held yet, 30 days after the first"
    # From two sessions on, their own rhythm decides.
    assert assess(waiting(30.5, sessions=2), PLATFORM).flags == []


def test_low_attendance_and_a_low_rating_flag_with_their_reason_first() -> None:
    found = assess(replace(NOTHING, completed=1, missed=3, ratings=[2, 2, 3], agreed=4), PLATFORM)
    assert found.flags == [ProgressFlag.ATTENDANCE_CONCERN, ProgressFlag.RATING_CONCERN]
    assert found.reasons == [
        "Attended 1 of 4 agreed sessions",
        "Mentors rate them 2.3 on average (3 ratings)",
        "Proposed 0 of 4 agreed sessions",
    ]
    # Three due sessions aren't enough for an attendance concern.
    assert assess(replace(NOTHING, completed=0, missed=3), PLATFORM).flags == []


@pytest.mark.parametrize(
    ("attended", "due", "flagged"),
    [(3, 4, False), (4, 5, False), (2, 4, True), (3, 5, True), (4, 6, False), (5, 8, True), (6, 9, False), (12, 20, True)],
)
def test_one_miss_isnt_an_attendance_concern_but_missing_over_a_third_is(attended: int, due: int, flagged: bool) -> None:
    found = assess(replace(NOTHING, completed=attended, missed=due - attended), PLATFORM)
    assert (ProgressFlag.ATTENDANCE_CONCERN in found.flags) == flagged


def test_without_a_session_due_theres_no_index_and_activity_alone_is_never_judged() -> None:
    for weeks in ([10] * 6, [0] * 6):  # Writing a lot, or nothing at all
        found = assess(replace(NOTHING, weeks=weeks), replace(PLATFORM, activity_median=3.0))
        assert (found.index, found.band) == (None, PerformanceBand.NEW)
    assert assess(replace(NOTHING, completed=1, weeks=[10] * 6), PLATFORM).band == PerformanceBand.HIGH
    # A flag still shows: the messages dried up.
    assert assess(replace(NOTHING, weeks=[*BASELINE, 0, 0]), PLATFORM).band == PerformanceBand.LOW


def test_proposing_sessions_lifts_the_index_but_never_proposing_isnt_a_concern() -> None:
    held = replace(NOTHING, completed=6, agreed=6)
    never, half, all_of_them = (assess(replace(held, proposed=n), PLATFORM) for n in (0, 3, 6))
    assert (never.index, half.index, all_of_them.index) == (69, 77, 84)
    assert never.flags == [] and "Proposed 0 of 6 agreed sessions" in never.reasons
    assert half.initiative == pytest.approx(0.5)


def test_a_session_only_the_mentor_missed_isnt_held_against_the_student() -> None:
    # Four agreed: one held, three the mentor missed. service.py leaves those out of `missed`.
    found = assess(replace(NOTHING, completed=1, agreed=4, proposed=2), PLATFORM)
    assert found.attendance == pytest.approx(wilson_centre(1, 1))
    assert found.flags == [] and found.band == PerformanceBand.NEW
    assert found.reasons[0] == "Attended 1 of 1 agreed session"


def test_too_few_ratings_are_neither_used_nor_shown() -> None:
    found = assess(replace(NOTHING, completed=2, ratings=[1, 1]), PLATFORM)
    assert found.rating is None and found.flags == []
    assert "2 mentor ratings so far, too few to count" in found.reasons


# ---- The mock API gives the same results --------------------------------------------------------


@pytest.mark.skipif(not CASES.exists(), reason="the frontend isn't checked out")
def test_the_shared_cases_match() -> None:
    for case in json.loads(CASES.read_text()):
        overdue = case["evidence"].pop("overdue", None)
        evidence = Evidence(**case["evidence"], overdue=Overdue(**overdue) if overdue else None)
        found = assess(evidence, Platform(**case["platform"]))
        expected = case["expected"]
        assert (found.index, found.band, found.trend, found.flags, found.reasons) == (
            expected["index"],
            expected["band"],
            expected["trend"],
            expected["flags"],
            expected["reasons"],
        ), case["name"]
