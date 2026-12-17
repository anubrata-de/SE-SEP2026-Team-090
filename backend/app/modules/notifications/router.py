"""The logged-in user's notifications."""

from fastapi import APIRouter, Request, Response, status
from fastapi.responses import StreamingResponse

from app.deps import DbDep, DueJobs
from app.middlewares.auth import CurrentUser
from app.modules.notifications import service as notifications
from app.modules.notifications.schemas import NotificationOut

router = APIRouter(prefix="/me/notifications", tags=["notifications"], dependencies=[DueJobs])


@router.get("")
def list_notifications(user: CurrentUser, db: DbDep) -> list[NotificationOut]:
    """Your notifications, newest first."""
    return [NotificationOut.model_validate(row) for row in notifications.list_for(db, user.id)]


@router.get(
    "/stream",
    response_class=StreamingResponse,
    responses={200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}}},
)
def stream_notifications(request: Request, user: CurrentUser, db: DbDep) -> StreamingResponse:
    """Stays open and sends a `change` event whenever you have something new (server-sent events). Fetch
    the list when one arrives: the event says only that something changed."""
    user_id = user.id
    db.close()  # The stream can stay open for hours: give its database connection back first.
    return StreamingResponse(
        request.app.state.live.stream(user_id),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def mark_all_read(user: CurrentUser, db: DbDep) -> Response:
    notifications.mark_all_read(db, user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def mark_read(notification_id: int, user: CurrentUser, db: DbDep) -> Response:
    """404 for someone else's notification, so its existence isn't revealed."""
    notifications.mark_read(db, user.id, notification_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
