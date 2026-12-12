"""The logged-in user's own account."""

from fastapi import APIRouter, Request, Response, status

from app.deps import DbDep
from app.middlewares.auth import CurrentUser, StudentOrMentor
from app.modules.accounts import service as accounts
from app.modules.accounts.schemas import MeOut, UpdateMeIn
from app.modules.auth.sessions import end_session

router = APIRouter(prefix="/me", tags=["me"])


@router.get("")
def read_me(user: CurrentUser, db: DbDep) -> MeOut:
    return accounts.me_out(db, user)


@router.patch("")
def update_me(body: UpdateMeIn, user: CurrentUser, db: DbDep) -> MeOut:
    if body.name is not None:
        accounts.rename(db, user, body.name)
    return accounts.me_out(db, user)


@router.post("/resubmit-verification")
def resubmit_verification(user: StudentOrMentor, db: DbDep) -> MeOut:
    """REJECTED → PENDING after a profile edit saved since the rejection (D-11, PRODUCT.md §3).

    Clears the rejection reason and puts the account back in the admin verification queue.
    409 INVALID_TRANSITION if the account isn't REJECTED, 409 NO_EDIT_SINCE_REJECTION if
    nothing was saved since the rejection.
    """
    return accounts.me_out(db, accounts.resubmit(db, user))


@router.post("/deactivate", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def deactivate_me(request: Request, user: StudentOrMentor, db: DbDep) -> Response:
    """ACTIVE → DEACTIVATED (R10), then logs out. The account can't sign in again."""
    accounts.deactivate(db, user)
    end_session(request)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
