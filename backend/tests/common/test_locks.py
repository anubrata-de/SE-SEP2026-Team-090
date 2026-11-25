"""Row locks: two requests checking the same status can't both pass (REQUIREMENTS-ANALYSIS.md §2)."""

from collections.abc import Callable
from threading import Thread

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.common.locks import get_for_update
from app.errors import ApiError
from app.modules.accounts import service as accounts
from app.modules.accounts.constants import VerificationStatus
from app.modules.accounts.models import User
from tests.helpers import FakeGoogle, sign_in_admin, sign_up_student


def test_a_second_admin_waits_for_the_first_then_sees_their_decision(
    app: FastAPI, browser: Callable[[], TestClient], google: FakeGoogle
) -> None:
    student_id = sign_up_student(browser(), google)["id"]
    admin_id = sign_in_admin(browser(), google)["id"]
    outcome: dict[str, str] = {}

    with app.state.session_factory() as first, app.state.session_factory() as second:
        assert get_for_update(first, User, student_id) is not None  # The first admin holds the row.

        def reject_meanwhile() -> None:
            try:
                accounts.reject(second, second.get(User, admin_id), student_id, "Name doesn't match records.")
                outcome["result"] = "rejected"
            except ApiError as exc:
                outcome["result"] = exc.code

        waiting = Thread(target=reject_meanwhile)
        waiting.start()
        waiting.join(timeout=0.5)
        assert waiting.is_alive(), "The second admin should wait for the lock."

        accounts.verify(first, first.get(User, admin_id), student_id)  # Commits, which releases the lock.
        waiting.join(timeout=10)

    assert outcome == {"result": "INVALID_TRANSITION"}
    with app.state.session_factory() as db:
        assert db.get(User, student_id).verification_status == VerificationStatus.VERIFIED
