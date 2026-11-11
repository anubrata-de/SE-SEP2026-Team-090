"""The logged-in user's own account."""

from fastapi import APIRouter
from sqlalchemy import update

from app.db import utcnow
from app.deps import CurrentUser, DbDep, StudentOrMentor
from app.errors import conflict
from app.models import User, VerificationStatus
from app.schemas import MeOut, UpdateMeIn

router = APIRouter(prefix="/me", tags=["me"])


@router.get("")
def read_me(user: CurrentUser) -> MeOut:
    return MeOut.model_validate(user)


@router.patch("")
def update_me(body: UpdateMeIn, user: CurrentUser, db: DbDep) -> MeOut:
    # A profile edit never changes verification status; it only makes resubmitting possible (D-11).
    if body.name is not None and body.name != user.name:
        user.name = body.name
        user.profile_edited_at = utcnow()
        db.commit()
    return MeOut.model_validate(user)


@router.post("/resubmit-verification")
def resubmit_verification(user: StudentOrMentor, db: DbDep) -> MeOut:
    """REJECTED → PENDING after a profile edit saved since the rejection (D-11, PRODUCT.md §3).

    Clears the rejection reason and puts the account back in the admin verification queue.
    The checks and the change are one conditional UPDATE, so a double submit or an admin
    acting at the same moment can't slip between them. 409 INVALID_TRANSITION if the account
    isn't REJECTED, 409 NO_EDIT_SINCE_REJECTION if nothing was saved since the rejection.
    """
    result = db.execute(
        update(User)
        .where(
            User.id == user.id,
            User.verification_status == VerificationStatus.REJECTED,
            User.profile_edited_at > User.rejected_at,  # NULL on either side never matches.
        )
        .values(
            verification_status=VerificationStatus.PENDING,
            rejection_reason=None,
            submitted_at=utcnow(),
            resubmitted=True,
        )
        .execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        db.rollback()
        db.refresh(user)  # Explain the refusal from the stored state, not this request's copy.
        if user.verification_status != VerificationStatus.REJECTED:
            raise conflict("INVALID_TRANSITION", "Only a rejected account can be resubmitted for verification.")
        raise conflict("NO_EDIT_SINCE_REJECTION", "Edit and save your profile to fix the reason given, then resubmit.")
    db.commit()
    db.refresh(user)
    return MeOut.model_validate(user)
