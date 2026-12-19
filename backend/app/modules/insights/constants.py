"""Admin insights: periods, bands and the thresholds behind them (frontend/src/mocks/README.md "Insights (admin)").
Insights have no tables of their own."""

from collections.abc import Mapping
from datetime import timedelta, timezone
from enum import StrEnum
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
MIN_EVIDENCE = 2  # Fewer answered-or-expired requests than this isn't enough to judge a mentor.

# ---- The Progress Index (PROGRESS-TRACKING.md) ----------------------------------------------
# Students are judged with it; mentors keep the bands above. frontend/src/mocks/progress.ts has the same values.


class Trend(StrEnum):
    UP = "UP"
    FLAT = "FLAT"
    DOWN = "DOWN"


class ProgressFlag(StrEnum):
    """Needs-help signals. Any one of them makes the student LOW, whatever the index."""

    OVERDUE_SESSION = "OVERDUE_SESSION"  # Unusually long without a session, for them (Poisson, or 30 days under two held)
    ACTIVITY_DROPPING = "ACTIVITY_DROPPING"  # Less active than their own baseline for weeks (CUSUM)
    ATTENDANCE_CONCERN = "ATTENDANCE_CONCERN"
    RATING_CONCERN = "RATING_CONCERN"


WILSON_Z = 1.645  # The Wilson interval's z (90%): how hard short records are pulled towards a half.
RATING_PRIOR_WEIGHT = 3  # C: imaginary ratings at the platform mean each student starts with (D-07's 3).
RATING_PRIOR_FALLBACK = 4.0  # The platform mean before any mentor has rated a student.

# Weekly activity: 3 per session completed, 1 per message sent (at most 10 a week), 2 per piece of feedback given.
# Sign-ins aren't counted: admins see them as daily totals only (D-16).
ACTIVITY_SESSION, ACTIVITY_MESSAGE, ACTIVITY_FEEDBACK = 3, 1, 2
ACTIVITY_MESSAGE_CAP = 10
EWMA_ALPHA = 0.3  # This week counts 30%, last week 21%, the one before 15%...
BASELINE_WEEKS = 8  # A student's normal level is the mean of their first 8 complete weeks.
ENGAGEMENT_MIN_WEEKS = 4  # Fewer complete weeks than this and engagement isn't judged yet.
ENGAGEMENT_LOW = 0.5  # Under half their usual activity is named as a reason, first.
TREND_WEEKS = 4  # The trend compares the EWMA now with this many weeks ago...
TREND_CHANGE = 0.15  # ...and calls more than 15% either way up or down.
CUSUM_SLACK, CUSUM_LIMIT = 0.5, 4.0  # k and h, in standard deviations of the baseline (the textbook values)
CUSUM_MIN_SD = 0.5  # So a perfectly even baseline doesn't flag the first slightly quieter week.

# Overdue session: sessions arrive at rate λ = (k + a) / (T + b) a day, a prior of 2 sessions in 28 days.
OVERDUE_PRIOR_SESSIONS, OVERDUE_PRIOR_DAYS = 2, 28
OVERDUE_CHANCE = 0.05  # Flagged when a gap this long had under a 5% chance.
# Under two held sessions there's no rhythm to go by, and the prior alone never flags. So the first or second session is
# overdue after this many days, as many as before the inactivity nudge (D-08).
RHYTHM_MIN_SESSIONS = 2
EARLY_SESSION_DAYS = 30

# Fewer due sessions than this, with no usable rating or engagement yet, isn't enough to band a student, and no due
# sessions at all never is. Attendance concerns need this many too.
MIN_DUE_SESSIONS = 4
# The attendance part (Wilson centre). One miss never takes it below this; missing over a third does.
ATTENDANCE_CONCERN_BELOW = 0.6
RATING_CONCERN_BELOW = 3.5  # Bayesian average, once the average can be shown (D-07)


class ProgressWeights(NamedTuple):
    attendance: float
    rating: float
    engagement: float
    initiative: float


# A component without data is left out and the others are scaled up to add to 1. Feedback given isn't a part: a
# student can only rate a session their mentor marked as held, so it would mostly repeat attendance. It still counts
# towards weekly activity.
PROGRESS_WEIGHTS = ProgressWeights(attendance=0.36, rating=0.27, engagement=0.27, initiative=0.10)
PROGRESS_HIGH, PROGRESS_STEADY = 75, 50  # 75 and over is HIGH, 50 to 74 STEADY, under 50 LOW.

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
# Each student's own activity on the performance table covers this many days, today included.
RECENT_DAYS = 30
# Days and weeks start at midnight India time, where IITM's students and alumni are. India has no daylight saving.
ACTIVITY_TIMEZONE = timezone(timedelta(hours=5, minutes=30), "IST")
