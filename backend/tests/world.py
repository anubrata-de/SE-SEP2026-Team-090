"""A small world of students and mentors, built through the API the way they'd sign up.

The `world` fixture in conftest.py gives each test one, with an admin and a tag list.
"""

from collections.abc import Callable, Iterable
from dataclasses import dataclass
from datetime import timedelta
from typing import Any

from fastapi import FastAPI
from fastapi.testclient import TestClient
from httpx import Response
from sqlalchemy import select

from app.common.clock import clock, utcnow
from app.modules.accounts.models import User
from app.modules.audit.models import AuditLog
from tests.helpers import MENTOR_FORM, STUDENT_EMAIL, FakeGoogle, sign_up_mentor, sign_up_student

MENTOR_DETAILS = {key: value for key, value in MENTOR_FORM.items() if key != "confirms_graduate"}
QUESTION = "I'm choosing between a data analyst job and a master's. Which skills matter most in the first year?"


@dataclass
class World:
    app: FastAPI
    browser: Callable[[], TestClient]
    google: FakeGoogle
    admin: TestClient
    tags: dict[str, int]

    def mentor(
        self,
        name: str,
        *,
        tags: Iterable[str] = (),
        verify: bool = True,
        capacity: int | None = None,
        accepting: bool | None = None,
        career: list[dict] | None = None,
        **details: object,
    ) -> tuple[TestClient, int]:
        """A mentor signed up as `name`, verified unless told otherwise. Returns their browser and id."""
        client = self.browser()
        form = {**MENTOR_DETAILS, **details}
        me = sign_up_mentor(client, self.google, f"{name.lower().replace(' ', '.')}@alumni.iitm.ac.in", name=name, **form)
        tag_ids = [self.tags[tag] for tag in tags]
        if tag_ids or career:
            body = {**form, "tag_ids": tag_ids, **({"career": career} if career else {})}
            assert client.put("/api/v1/me/mentor-profile", json=body).status_code == 200
        if capacity is not None or accepting is not None:
            change = {key: value for key, value in {"capacity": capacity, "accepting_requests": accepting}.items() if value is not None}
            assert client.patch("/api/v1/me/mentor-profile/availability", json=change).status_code == 200
        if verify:
            assert self.admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204
        return client, me["id"]

    def student(
        self, *, tags: Iterable[str] = (), verify: bool = True, email: str = STUDENT_EMAIL, name: str = "Asha Rao"
    ) -> tuple[TestClient, int]:
        """A student, verified unless told otherwise. Returns their browser and id."""
        client = self.browser()
        me = sign_up_student(client, self.google, email, name=name)
        form = {"level": "DIPLOMA", "expected_graduation": "2027", "summary": "", "tag_ids": [self.tags[tag] for tag in tags]}
        assert client.put("/api/v1/me/student-profile", json=form).status_code == 200
        if verify:
            assert self.admin.post(f"/api/v1/admin/users/{me['id']}/verify", json={}).status_code == 204
        return client, me["id"]

    def request(self, student: TestClient, to: int, **changes: object) -> Response:
        """Sends mentor `to` a request for a one-off call about the Job pathway, unless told otherwise."""
        body = {
            "mentor_id": to,
            "decision_tag_id": self.tags["Job"],
            "already_tried": "Read two career guides and asked my seniors.",
            "question": QUESTION,
            "mode": "ONE_OFF",
            **changes,
        }
        return student.post("/api/v1/requests", json=body)

    def sent(self, student: TestClient, to: int, **changes: object) -> dict:
        response = self.request(student, to, **changes)
        assert response.status_code == 201, response.text
        return response.json()

    def mentorship(self, student: TestClient, mentor: TestClient, mentor_id: int, **changes: object) -> int:
        """The id of an ACTIVE mentorship, started by a request the mentor accepts. One-off unless told otherwise."""
        request = self.sent(student, mentor_id, **changes)
        accepted = mentor.post(f"/api/v1/requests/{request['id']}/accept", json={})
        assert accepted.status_code == 200, accepted.text
        return accepted.json()["mentorship_id"]

    def propose(self, proposer: TestClient, mentorship_id: int, *, hours: float = 48, **changes: object) -> Response:
        """Proposes a 45-minute session `hours` from now, unless told otherwise."""
        body = {
            "scheduled_at": (utcnow() + timedelta(hours=hours)).isoformat(),
            "duration_min": 45,
            "agenda": "Compare the two offers",
            **changes,
        }
        return proposer.post(f"/api/v1/mentorships/{mentorship_id}/sessions", json=body)

    def proposed(self, proposer: TestClient, mentorship_id: int, **changes: Any) -> int:
        response = self.propose(proposer, mentorship_id, **changes)
        assert response.status_code == 201, response.text
        return response.json()["id"]

    def held(
        self, student: TestClient, mentor: TestClient, mentorship_id: int, *, missed: bool = False, missed_by: str = "STUDENT"
    ) -> int:
        """The id of an agreed session whose time has passed, marked complete, or missed (by the student unless told
        otherwise), by the mentor. Takes two hours."""
        session_id = self.proposed(student, mentorship_id, hours=1)
        assert mentor.post(f"/api/v1/sessions/{session_id}/confirm", json={}).status_code == 200
        clock.advance(hours=2)
        path = f"/api/v1/sessions/{session_id}/{'missed' if missed else 'complete'}"
        marked = mentor.post(path, json={"missed_by": missed_by} if missed else {})
        assert marked.status_code == 200, marked.text
        return session_id

    def rated(self, client: TestClient, session_id: int, rating: int, comment: str = "") -> None:
        body = {"rating": rating, "comment": comment}
        assert client.post(f"/api/v1/sessions/{session_id}/feedback", json=body).status_code == 201

    def audit(self, entity: str) -> list[tuple]:
        """The entity type's audit rows, oldest first: (actor, entity id, action, from, to, reason)."""
        with self.app.state.session_factory() as db:
            rows = db.scalars(select(AuditLog).where(AuditLog.entity_type == entity).order_by(AuditLog.id))
            return [(r.actor_id, r.entity_id, r.action, r.from_status, r.to_status, r.reason) for r in rows]

    def set_row(self, model: type, row_id: int, **changes: object) -> None:
        """Puts a row in a state directly, for cases the API can't reach yet or that would take many calls."""
        with self.app.state.session_factory() as db:
            row = db.get(model, row_id)
            for key, value in changes.items():
                setattr(row, key, value)
            db.commit()

    def set_user(self, user_id: int, **changes: object) -> None:
        self.set_row(User, user_id, **changes)

    def hide(self, mentor_id: int) -> None:
        assert self.admin.post(f"/api/v1/admin/profiles/{mentor_id}/hide", json={}).status_code == 204

    def suspend(self, user_id: int) -> None:
        assert self.admin.post(f"/api/v1/admin/users/{user_id}/suspend", json={}).status_code == 204

    def block(self, blocker: TestClient, user_id: int) -> None:
        assert blocker.post(f"/api/v1/blocks/{user_id}", json={}).status_code == 204

    def reported(self, reporter: TestClient, user_id: int, **changes: object) -> int:
        """The id of an OPEN report about `user_id`."""
        body = {"reported_user_id": user_id, "reason": "Asked for my phone number after I said no, twice.", **changes}
        response = reporter.post("/api/v1/reports", json=body)
        assert response.status_code == 201, response.text
        return response.json()["id"]
