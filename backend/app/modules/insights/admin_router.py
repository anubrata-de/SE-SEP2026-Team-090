"""The admin's insights page and its CSV export (E6). Counts and ratings only: no message, note or comment text (D-12)."""

from fastapi import APIRouter
from fastapi.responses import PlainTextResponse

from app.deps import DbDep, DueJobs
from app.middlewares.auth import AdminUser
from app.modules.insights import service as insights
from app.modules.insights.constants import InsightsPeriod
from app.modules.insights.schemas import (
    ActivityInsight,
    FeedbackInsight,
    FunnelInsight,
    MentorLoadInsight,
    PerformanceInsight,
    ResponseTimeInsight,
    UnmetDemandRow,
)

router = APIRouter(prefix="/insights")


class CsvResponse(PlainTextResponse):
    media_type = "text/csv"


@router.get("/funnel", dependencies=[DueJobs])
def get_funnel(_: AdminUser, db: DbDep, period: InsightsPeriod = InsightsPeriod.ALL) -> FunnelInsight:
    """The requests sent in the period: how many were accepted, led to an agreed session (D-13) and to a second one,
    and how many are in each status."""
    return insights.funnel(db, period)


@router.get("/mentor-load")
def get_mentor_load(_: AdminUser, db: DbDep) -> MentorLoadInsight:
    """Each mentor students can find, with their places used, capacity and availability, fullest first. Also the number
    of open mentorships with no activity for `stale_flag_days` (D-08). Always the current state."""
    return insights.mentor_load(db)


@router.get("/response-times", dependencies=[DueJobs])
def get_response_times(_: AdminUser, db: DbDep, period: InsightsPeriod = InsightsPeriod.ALL) -> ResponseTimeInsight:
    """Median days from a request to the mentor accepting or declining it, the replies grouped by how long they took,
    and the requests that expired with no reply."""
    return insights.response_times(db, period)


@router.get("/unmet-demand")
def get_unmet_demand(_: AdminUser, db: DbDep) -> list[UnmetDemandRow]:
    """The pathways and domains that verified students chose but no mentor with a free place covers, most wanted first.
    Always the current state."""
    return insights.unmet_demand(db)


@router.get("/feedback")
def get_feedback(_: AdminUser, db: DbDep, period: InsightsPeriod = InsightsPeriod.ALL) -> FeedbackInsight:
    """The ratings given in the period, by students and mentors: how many, their average, and the count of each from 5
    to 1. Never the comments."""
    return insights.feedback(db, period)


@router.get("/performance", dependencies=[DueJobs])
def get_performance(_: AdminUser, db: DbDep, period: InsightsPeriod = InsightsPeriod.ALL) -> PerformanceInsight:
    """Mentors banded on ratings and replies, and students with a mentorship banded by their Progress Index: `HIGH`,
    `LOW` (needs support), `STEADY` or `NEW` (not enough data), in that order, with the counts and reasons behind each.
    A student's `progress` is as of now, from all their history, whatever the period: a 0–100 index, a trend and
    needs-help flags (PROGRESS-TRACKING.md). Any flag makes the student `LOW`."""
    return insights.performance(db, period)


@router.get("/activity")
def get_activity(_: AdminUser, db: DbDep) -> ActivityInsight:
    """Students who signed in on each of the last 30 days, each counted once a day, and how many different students
    that was. Also sign-ups, verifications, requests and agreed sessions (D-13) in each of the last 12 weeks. Days and
    weeks are India time; weeks start on Monday. Only counts of sign-ins are kept and shown (D-16)."""
    return insights.activity(db)


@router.get("/export", response_class=CsvResponse, dependencies=[DueJobs])
def export_insights(_: AdminUser, db: DbDep, period: InsightsPeriod = InsightsPeriod.ALL) -> CsvResponse:
    """Every insight as one CSV with the columns `section`, `metric` and `value`."""
    return CsvResponse(
        insights.export_csv(db, period),
        headers={"Content-Disposition": f'attachment; filename="mentor-connect-insights-{period.value}.csv"'},
    )
