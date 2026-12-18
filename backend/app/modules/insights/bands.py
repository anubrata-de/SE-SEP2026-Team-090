"""How a mentor is banded, and the plain-language facts behind it. The thresholds are in constants.py. Students are
judged with the Progress Index instead (progress.py).

The average that's judged is the rounded one, so the band always agrees with the number on the page.
"""

from app.modules.discovery.schemas import RatingSummary
from app.modules.insights.constants import MIN_EVIDENCE, RATING, REPLY_RATE, PerformanceBand


def _count(number: int, noun: str) -> str:
    return f"{number} {noun}" if number == 1 else f"{number} {noun}s"


def _rating_fact(rating: RatingSummary) -> str:
    if rating.average is not None:
        return f"Average rating {rating.average:.1f} from {_count(rating.count, 'rating')}"
    if rating.count:
        return f"{_count(rating.count, 'rating')} so far, too few for an average"
    return "No ratings yet"


def mentor_band(rating: RatingSummary, answered: int, expired: int) -> tuple[PerformanceBand, list[str]]:
    """Judged on students' ratings and on answering requests before they expire."""
    due = answered + expired
    average = rating.average
    reply_rate = answered / due if due >= MIN_EVIDENCE else None
    low_rating = average is not None and average < RATING.low
    low_replies = reply_rate is not None and reply_rate < REPLY_RATE.low

    rated = _rating_fact(rating)
    replied = f"Answered {answered} of {_count(due, 'request')} before expiry" if due else "No requests answered or expired yet"
    reasons = [replied, rated] if low_replies and not low_rating else [rated, replied]

    if average is None and reply_rate is None:
        return PerformanceBand.NEW, reasons
    if low_rating or low_replies:
        return PerformanceBand.LOW, reasons
    if average is not None and average >= RATING.good and (reply_rate is None or reply_rate >= REPLY_RATE.good):
        return PerformanceBand.HIGH, reasons
    return PerformanceBand.STEADY, reasons
