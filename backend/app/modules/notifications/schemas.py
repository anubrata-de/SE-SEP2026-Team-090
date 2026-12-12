from datetime import datetime

from app.common.schemas import Model
from app.modules.notifications.constants import NotificationType


class NotificationOut(Model):
    id: int
    type: NotificationType
    title: str
    body: str
    link: str | None
    created_at: datetime
    read_at: datetime | None
