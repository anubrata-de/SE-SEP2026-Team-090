"""Admins hide mentors from search (R5)."""

from fastapi import APIRouter, Response, status

from app.deps import DbDep
from app.middlewares.auth import AdminUser
from app.modules.profiles import service as profiles

router = APIRouter(prefix="/profiles")


@router.post("/{user_id}/hide", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def hide_profile(user_id: int, admin: AdminUser, db: DbDep) -> Response:
    """Takes a mentor out of search and suggestions. Their account and their mentorships don't change."""
    profiles.set_hidden(db, admin, user_id, True)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{user_id}/unhide", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def unhide_profile(user_id: int, admin: AdminUser, db: DbDep) -> Response:
    """Puts a hidden mentor back in search and suggestions."""
    profiles.set_hidden(db, admin, user_id, False)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
