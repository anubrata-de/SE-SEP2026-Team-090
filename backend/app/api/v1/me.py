"""The logged-in user's own account."""

from fastapi import APIRouter

from app.db import utcnow
from app.deps import CurrentUser, DbDep
from app.schemas import MeOut, UpdateMeIn

router = APIRouter(prefix="/me", tags=["me"])


@router.get("")
def read_me(user: CurrentUser) -> MeOut:
    return MeOut.model_validate(user)


@router.patch("")
def update_me(body: UpdateMeIn, user: CurrentUser, db: DbDep) -> MeOut:
    if body.name is not None and body.name != user.name:
        user.name = body.name
        user.profile_edited_at = utcnow()
        db.commit()
    return MeOut.model_validate(user)
