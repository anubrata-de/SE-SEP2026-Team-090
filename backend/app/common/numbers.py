"""Numbers shown to one decimal place: average ratings and median reply times."""

import math
import statistics
from collections.abc import Collection
from datetime import timedelta


def one_decimal(value: float) -> float:
    """Rounds halves up (4.25 is 4.3), as the frontend does. round() would give 4.2."""
    return math.floor(value * 10 + 0.5) / 10


def median_days(durations: Collection[timedelta]) -> float | None:
    """The median in days, to one decimal place. None when there are no durations."""
    return one_decimal(statistics.median(durations) / timedelta(days=1)) if durations else None
