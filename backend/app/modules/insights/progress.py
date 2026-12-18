"""The Progress Index: how a student is doing, from counts and dates only (PROGRESS-TRACKING.md, D-12).

Pure functions, so every formula can be checked by hand. service.py gathers each student's Evidence.

- Attendance: the centre of the Wilson interval, so 2 of 2 counts for less than 18 of 20. Only sessions the mentor
  marked as missed by the student count against them. The lower bound decides an attendance concern.
- Initiative: the Wilson centre of the agreed sessions the student proposed.
- Mentors' rating: a Bayesian average, pulled towards the platform mean until there are enough ratings.
- Engagement: an EWMA of weekly activity against the student's own baseline, with a trend arrow.
- Needs-help flags: an overdue session (Poisson), a sustained drop (CUSUM), low attendance or a low rating.
"""

import math
from collections.abc import Sequence
from dataclasses import dataclass

from app.common.numbers import one_decimal
from app.modules.insights.constants import (
    ACTIVITY_FEEDBACK,
    ACTIVITY_MESSAGE,
    ACTIVITY_MESSAGE_CAP,
    ACTIVITY_SESSION,
    ATTENDANCE_CONCERN_BELOW,
    BASELINE_WEEKS,
    CUSUM_LIMIT,
    CUSUM_MIN_SD,
    CUSUM_SLACK,
    ENGAGEMENT_LOW,
    ENGAGEMENT_MIN_WEEKS,
    EWMA_ALPHA,
    MIN_DUE_SESSIONS,
    OVERDUE_CHANCE,
    OVERDUE_PRIOR_DAYS,
    OVERDUE_PRIOR_SESSIONS,
    PROGRESS_HIGH,
    PROGRESS_STEADY,
    PROGRESS_WEIGHTS,
    RATING_CONCERN_BELOW,
    RATING_PRIOR_WEIGHT,
    TREND_CHANGE,
    TREND_WEEKS,
    WILSON_Z,
    PerformanceBand,
    ProgressFlag,
    Trend,
)

# ---- The formulas ----------------------------------------------------------------------------


def wilson_lower_bound(successes: int, trials: int, z: float = WILSON_Z) -> float | None:
    """The lowest success rate still plausible after `successes` of `trials`. None with no trials."""
    if trials <= 0:
        return None
    p, z2 = successes / trials, z * z
    centre = p + z2 / (2 * trials)
    spread = z * math.sqrt(p * (1 - p) / trials + z2 / (4 * trials * trials))
    return max(0.0, (centre - spread) / (1 + z2 / trials))


def wilson_centre(successes: int, trials: int, z: float = WILSON_Z) -> float | None:
    """The middle of the Wilson interval: the success rate pulled towards a half, less so with more trials. 2 of 2 gives
    0.71 and 18 of 20 gives 0.85, so more sessions still count for more, but a short perfect record isn't marked down
    as hard as by the lower bound. None with no trials."""
    if trials <= 0:
        return None
    z2 = z * z
    return (successes / trials + z2 / (2 * trials)) / (1 + z2 / trials)


def bayesian_average(ratings: Sequence[int], prior_mean: float, prior_weight: float = RATING_PRIOR_WEIGHT) -> float:
    """The mean of `ratings` plus `prior_weight` imaginary ones at `prior_mean`."""
    return (prior_weight * prior_mean + sum(ratings)) / (prior_weight + len(ratings))


def weekly_activity(sessions_completed: int, messages_sent: int, feedback_given: int) -> int:
    """One week's activity score. Messages are counted, never read, and capped so chatting can't outweigh sessions."""
    return (
        ACTIVITY_SESSION * sessions_completed
        + ACTIVITY_MESSAGE * min(messages_sent, ACTIVITY_MESSAGE_CAP)
        + ACTIVITY_FEEDBACK * feedback_given
    )


def ewma(values: Sequence[float], alpha: float = EWMA_ALPHA) -> list[float]:
    """The exponentially weighted moving average after each value, starting from the first."""
    smoothed: list[float] = []
    for value in values:
        smoothed.append(value if not smoothed else alpha * value + (1 - alpha) * smoothed[-1])
    return smoothed


def baseline(weeks: Sequence[float]) -> tuple[float, float]:
    """The mean and sample standard deviation of the first BASELINE_WEEKS weeks (all of them, if fewer)."""
    first = weeks[:BASELINE_WEEKS]
    mean = sum(first) / len(first)
    variance = sum((week - mean) ** 2 for week in first) / (len(first) - 1) if len(first) > 1 else 0.0
    return mean, math.sqrt(variance)


def cusum(values: Sequence[float], mean: float, sd: float) -> tuple[list[float], float]:
    """The lower CUSUM after each value, and the limit it's flagged above. Each week below `mean` by more than the
    slack adds to the sum, and better weeks pay it back, so one quiet week doesn't flag but a run of them does."""
    sd = max(sd, CUSUM_MIN_SD)
    slack, limit = CUSUM_SLACK * sd, CUSUM_LIMIT * sd
    sums: list[float] = []
    for value in values:
        sums.append(max(0.0, (sums[-1] if sums else 0.0) + mean - value - slack))
    return sums, limit


def session_rate(sessions: int, days: float) -> float:
    """Sessions a day, shrunk towards the prior of 2 every 28 days so one session isn't judged on its own."""
    return (sessions + OVERDUE_PRIOR_SESSIONS) / (days + OVERDUE_PRIOR_DAYS)


def gap_chance(rate: float, days: float) -> float:
    """The chance of going at least `days` without a session at `rate` a day (Poisson): e^(−λt)."""
    return math.exp(-rate * days)


def trend(smoothed: Sequence[float]) -> Trend | None:
    """The EWMA now against TREND_WEEKS weeks ago. None until there are that many weeks and one more."""
    if len(smoothed) <= TREND_WEEKS:
        return None
    now, before = smoothed[-1], smoothed[-1 - TREND_WEEKS]
    if before == 0:
        return Trend.UP if now > 0 else Trend.FLAT
    change = (now - before) / before
    return Trend.UP if change > TREND_CHANGE else Trend.DOWN if change < -TREND_CHANGE else Trend.FLAT


def combine(components: dict[str, float | None]) -> int | None:
    """The 0–100 index. Components without data are left out and the other weights scaled up. None with no data."""
    weights = PROGRESS_WEIGHTS._asdict()
    known = {name: value for name, value in components.items() if value is not None}
    if not known:
        return None
    total = sum(weights[name] for name in known)
    score = 100 * sum(weights[name] * value for name, value in known.items()) / total
    # Halves round up. Rounding to 6 places first keeps 66.4999… (floating point for 66.5) from rounding down.
    return math.floor(round(score, 6) + 0.5)


def band(index: int | None, flags: Sequence[ProgressFlag], judged: bool = True) -> PerformanceBand:
    """Any flag is LOW. Otherwise the index decides, once there's enough evidence (`judged`) to trust it."""
    if flags:
        return PerformanceBand.LOW
    if index is None or not judged:
        return PerformanceBand.NEW
    return PerformanceBand.HIGH if index >= PROGRESS_HIGH else PerformanceBand.STEADY if index >= PROGRESS_STEADY else PerformanceBand.LOW


# ---- One student -----------------------------------------------------------------------------


@dataclass(frozen=True)
class Overdue:
    """A student's open ACTIVE mentorships, for the overdue-session flag."""

    sessions: int  # Completed in them
    active_days: float  # Since the earliest of them started
    days_since: float  # Since the last completed session in them, or since that start if none


@dataclass(frozen=True)
class Evidence:
    completed: int  # Agreed sessions the mentor marked as held...
    missed: int  # ...and as missed by the student (or by both). A session only the mentor missed isn't counted.
    ratings: Sequence[int]  # Mentors' ratings of the student
    weeks: Sequence[float]  # Activity in each complete week since their first mentorship began, oldest first
    active: bool  # In an ACTIVE mentorship, so a drop or a gap can be flagged
    overdue: Overdue | None = None  # None when not in an ACTIVE mentorship, or a session is already booked
    agreed: int = 0  # Sessions both sides agreed to (D-13), whatever happened to them...
    proposed: int = 0  # ...and how many of those the student proposed


@dataclass(frozen=True)
class Platform:
    rating_mean: float  # Mean of every rating mentors have given students
    activity_median: float  # Median of students' baselines, so a low baseline can't make a student look busy
    rating_min_count: int  # D-07: fewer ratings than this aren't shown or used


@dataclass(frozen=True)
class Progress:
    index: int | None
    band: PerformanceBand
    trend: Trend | None
    flags: list[ProgressFlag]
    reasons: list[str]
    attendance: float | None = None
    rating: float | None = None
    engagement: float | None = None
    initiative: float | None = None


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


_TREND_REASON = {
    Trend.UP: "More active than a month ago",
    Trend.FLAT: "About as active as a month ago",
    Trend.DOWN: "Less active than a month ago",
}


def assess(evidence: Evidence, platform: Platform) -> Progress:
    """The index, trend, flags and plain-language reasons for one student. The reason behind a flag comes first."""
    due = evidence.completed + evidence.missed
    attendance = wilson_centre(evidence.completed, due)
    initiative = wilson_centre(evidence.proposed, evidence.agreed)
    # The concern uses the lower bound: only attendance that's surely low is flagged.
    attendance_floor = wilson_lower_bound(evidence.completed, due)

    rated = len(evidence.ratings) >= platform.rating_min_count  # D-07: too few ratings are neither shown nor used.
    bayes = bayesian_average(evidence.ratings, platform.rating_mean) if rated else None
    rating = (bayes - 1) / 4 if bayes is not None else None

    weeks = list(evidence.weeks)
    smoothed = ewma(weeks)
    engagement = None
    dropping = False
    if len(weeks) >= ENGAGEMENT_MIN_WEEKS:
        own, sd = baseline(weeks)
        expected = max(own, platform.activity_median)
        engagement = min(1.0, smoothed[-1] / expected) if expected > 0 else None
        if len(weeks) > BASELINE_WEEKS and evidence.active:
            sums, limit = cusum(weeks[BASELINE_WEEKS:], own, sd)
            # Normal weeks pay the sum back slowly, so the flag also needs the latest week to still be below their
            # usual. A student who's back to normal isn't flagged for weeks afterwards.
            dropping = sums[-1] > limit and weeks[-1] < own
    direction = trend(smoothed)

    flags: list[ProgressFlag] = []
    first: list[str] = []
    overdue = evidence.overdue
    if overdue is not None and evidence.active:
        rate = session_rate(overdue.sessions, overdue.active_days)
        if gap_chance(rate, overdue.days_since) < OVERDUE_CHANCE:
            flags.append(ProgressFlag.OVERDUE_SESSION)
            first.append(f"No session for {math.floor(overdue.days_since)} days, long for them (usually one every {math.floor(1 / rate + 0.5)} days)")
    if dropping:
        flags.append(ProgressFlag.ACTIVITY_DROPPING)
        first.append("Less active than their usual for several weeks")

    attended = f"Attended {evidence.completed} of {_count(due, 'agreed session')}" if due else "No agreed sessions due yet"
    if attendance_floor is not None and due >= MIN_DUE_SESSIONS and attendance_floor < ATTENDANCE_CONCERN_BELOW:
        flags.append(ProgressFlag.ATTENDANCE_CONCERN)
        first.append(attended)
    if rated:
        average = sum(evidence.ratings) / len(evidence.ratings)
        rating_reason = f"Mentors rate them {one_decimal(average):.1f} on average ({_count(len(evidence.ratings), 'rating')})"
    elif evidence.ratings:
        rating_reason = f"{_count(len(evidence.ratings), 'mentor rating')} so far, too few to count"
    else:
        rating_reason = "No mentor ratings yet"
    if bayes is not None and bayes < RATING_CONCERN_BELOW:
        flags.append(ProgressFlag.RATING_CONCERN)
        first.append(rating_reason)

    rest = [attended, rating_reason]
    if engagement is not None and engagement < ENGAGEMENT_LOW:
        rest.insert(0, "Little activity in recent weeks")
    if evidence.agreed:
        rest.append(f"Proposed {evidence.proposed} of {_count(evidence.agreed, 'agreed session')}")
    if direction is not None:
        rest.append(_TREND_REASON[direction])

    index = combine(
        {"attendance": attendance, "rating": rating, "engagement": engagement, "initiative": initiative}
    )
    judged = due >= MIN_DUE_SESSIONS or rating is not None or engagement is not None
    return Progress(
        index=index,
        band=band(index, flags, judged),
        trend=direction,
        flags=flags,
        reasons=[*first, *(reason for reason in rest if reason not in first)],
        attendance=attendance,
        rating=rating,
        engagement=engagement,
        initiative=initiative,
    )
