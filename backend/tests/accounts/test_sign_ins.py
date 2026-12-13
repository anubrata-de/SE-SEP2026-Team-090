"""D-16: every sign-in is saved, only who and when, for the admin's activity chart, and deleted after SIGN_IN_KEEP_DAYS."""

from datetime import datetime

from sqlalchemy import select

from app.common.clock import clock
from app.jobs import run_due
from app.modules.accounts.constants import SIGN_IN_KEEP_DAYS
from app.modules.accounts.models import SignIn, User
from tests.helpers import STUDENT_EMAIL, expect_error, sign_in
from tests.world import World


def _sign_ins(world: World) -> list[tuple[int, datetime]]:
    with world.app.state.session_factory() as db:
        return [(row.user_id, row.signed_in_at) for row in db.scalars(select(SignIn).order_by(SignIn.id))]


def test_signing_up_and_every_sign_in_are_saved(world: World) -> None:
    assert len(_sign_ins(world)) == 1  # The admin's first sign-in, which created their account.
    _, asha_id = world.student()
    clock.advance(hours=3)
    assert sign_in(world.browser(), world.google, STUDENT_EMAIL).status_code == 200

    saved = _sign_ins(world)[1:]
    assert [user_id for user_id, _ in saved] == [asha_id, asha_id]
    with world.app.state.session_factory() as db:
        assert db.get(User, asha_id).last_login_at == saved[-1][1]  # type: ignore[union-attr]


def test_a_refused_sign_in_is_not_saved(world: World) -> None:
    _, asha_id = world.student()
    world.suspend(asha_id)
    before = _sign_ins(world)
    expect_error(sign_in(world.browser(), world.google, STUDENT_EMAIL), 403, "ACCOUNT_SUSPENDED")
    assert _sign_ins(world) == before


def test_sign_ins_older_than_the_limit_are_deleted(world: World) -> None:
    _, asha_id = world.student()
    clock.advance(days=SIGN_IN_KEEP_DAYS - 1)
    assert sign_in(world.browser(), world.google, STUDENT_EMAIL).status_code == 200
    clock.advance(days=2)  # The admin's and Asha's first sign-ins are now past the limit; her second isn't.

    with world.app.state.session_factory() as db:
        run_due(db)
    assert [user_id for user_id, _ in _sign_ins(world)] == [asha_id]
