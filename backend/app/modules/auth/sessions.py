"""Login sessions: a signed, HttpOnly cookie (Starlette SessionMiddleware) holding only the user ID.

The user is reloaded on every request, so suspending an account takes effect at once.
"""

from fastapi import Request

from app.modules.accounts.models import User

_USER_ID = "uid"


def start_session(request: Request, user: User) -> None:
    request.session.clear()
    request.session[_USER_ID] = user.id


def end_session(request: Request) -> None:
    request.session.clear()


def session_user_id(request: Request) -> int | None:
    value = request.session.get(_USER_ID)
    return value if isinstance(value, int) else None
