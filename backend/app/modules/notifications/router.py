"""The logged-in user's notifications."""

from fastapi import APIRouter, Response, status

from app.deps import DbDep, DueJobs
from app.middlewares.auth import CurrentUser
from app.modules.notifications import service as notifications
from app.modules.notifications.schemas import NotificationOut

router = APIRouter(prefix="/me/notifications", tags=["notifications"], dependencies=[DueJobs])


@router.get("")
def list_notifications(user: CurrentUser, db: DbDep) -> list[NotificationOut]:
    """Your notifications, newest first."""
    return [NotificationOut.model_validate(row) for row in notifications.list_for(db, user.id)]


@router.post("/read-all", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def mark_all_read(user: CurrentUser, db: DbDep) -> Response:
    notifications.mark_all_read(db, user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{notification_id}/read", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def mark_read(notification_id: int, user: CurrentUser, db: DbDep) -> Response:
    """404 for someone else's notification, so its existence isn't revealed."""
    notifications.mark_read(db, user.id, notification_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
