"""Sending and reading in-app notifications."""

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.common.clock import utcnow
from app.errors import not_found
from app.modules.notifications.constants import BODY_MAX, TITLE_MAX, NotificationType
from app.modules.notifications.models import Notification


def notify(
    db: Session, user_id: int, kind: NotificationType, title: str, body: str = "", link: str | None = None
) -> Notification:
    """Adds a notification to this transaction, so it's only sent if the change it reports is saved."""
    row = Notification(user_id=user_id, type=kind, title=title[:TITLE_MAX], body=body[:BODY_MAX], link=link)
    db.add(row)
    return row


def list_for(db: Session, user_id: int) -> list[Notification]:
    """The user's notifications, newest first."""
    query = (
        select(Notification)
        .where(Notification.user_id == user_id)
        .order_by(Notification.created_at.desc(), Notification.id.desc())
    )
    return list(db.scalars(query))


def mark_read(db: Session, user_id: int, notification_id: int) -> None:
    """Marks one of the user's own notifications read. Someone else's is 404, so it isn't revealed."""
    row = db.get(Notification, notification_id)
    if row is None or row.user_id != user_id:
        raise not_found("That notification")
    if row.read_at is None:
        row.read_at = utcnow()
        db.commit()


def mark_all_read(db: Session, user_id: int) -> None:
    db.execute(
        update(Notification)
        .where(Notification.user_id == user_id, Notification.read_at.is_(None))
        .values(read_at=utcnow())
    )
    db.commit()
