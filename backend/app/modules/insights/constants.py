"""Admin insights: periods, bands and the thresholds behind them (frontend/src/mocks/README.md "Insights (admin)").
Insights have no tables of their own."""

from collections.abc import Mapping
from datetime import timedelta, timezone
from enum import StrEnum
from types import MappingProxyType
from typing import NamedTuple

from app.modules.tags.constants import TagType


class InsightsPeriod(StrEnum):
    LAST_30_DAYS = "30d"
    TERM = "term"
    ALL = "all"


# How far back each period goes. ALL has no start.
PERIOD_DAYS: Mapping[InsightsPeriod, int] = {InsightsPeriod.LAST_30_DAYS: 30, InsightsPeriod.TERM: 120}


class PerformanceBand(StrEnum):
    HIGH = "HIGH"
    STEADY = "STEADY"
    LOW = "LOW"  # Shown as "Needs support".
    NEW = "NEW"  # Not enough data to judge.


# The bands worth acting on come first.
BAND_ORDER: Mapping[PerformanceBand, int] = {
    PerformanceBand.HIGH: 0,
    PerformanceBand.LOW: 1,
    PerformanceBand.STEADY: 2,
    PerformanceBand.NEW: 3,
}


class Threshold(NamedTuple):
    good: float  # At or above this counts towards HIGH.
    low: float  # Below this is LOW.


# The same values as frontend/src/utils/health.ts, which the insights page explains the bands with.
# tests/insights/test_bands.py fails if the two drift apart.
RATING = Threshold(good=4.5, low=3.5)  # Average out of 5
REPLY_RATE = Threshold(good=0.8, low=0.5)  # Share of a mentor's requests answered before they expired
ATTENDANCE = Threshold(good=0.9, low=0.75)  # Share of a student's agreed sessions that took place
MIN_EVIDENCE = 2  # Fewer answered-or-expired requests, or due sessions, than this isn't enough to judge.
HIGH_SESSIONS = 3  # A student needs this many due sessions to be HIGH on attendance alone.

# Reply times, by the number of days they took: at least the first number, under the second.
REPLY_BUCKETS: tuple[tuple[str, float, float], ...] = (
    ("Under 1 day", 0, 1),
    ("1 to 3 days", 1, 3),
    ("3 to 7 days", 3, float("inf")),
)
EXPIRED_BUCKET = "No reply, expired"

# The tags that unmet demand is worked out for: the ones matching runs on.
DEMAND_TAG_TYPES = frozenset({TagType.PATHWAY, TagType.DOMAIN})

CSV_COLUMNS = ("section", "metric", "value")

# Activity over time (D-16): students signing in on each of the last SIGN_IN_DAYS days, today included, and what
# happened in each of the last ACTIVITY_WEEKS weeks, Monday to Sunday, this week included.
SIGN_IN_DAYS = 30
ACTIVITY_WEEKS = 12
# Days and weeks start at midnight India time, where IITM's students and alumni are. India has no daylight saving.
ACTIVITY_TIMEZONE = timezone(timedelta(hours=5, minutes=30), "IST")


# The ideal mentee (TA feedback, Dec 2026): attends every agreed session, rates every completed one, is rated 5/5 by
# mentors, and keeps going for at least IDEAL_SESSIONS sessions. A mentee's ideal score is how close they are, from
# 0 to 100: each measure's share of its ideal, weighted, over the measures that have happened yet.
IDEAL_SESSIONS = 3
IDEAL_RATING = 5
IDEAL_WEIGHTS: Mapping[str, int] = MappingProxyType({"attendance": 40, "rating": 30, "feedback": 20, "sessions": 10})
IDEAL_MENTEE = (
    "Attends every agreed session (100% attendance)",
    f"Mentors rate their sessions {IDEAL_RATING} out of {IDEAL_RATING}",
    "Gives feedback on every completed session",
    f"Keeps going for at least {IDEAL_SESSIONS} completed sessions",
)
IDEAL_GAPS_MAX = 2
