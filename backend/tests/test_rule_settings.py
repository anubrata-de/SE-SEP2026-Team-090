"""R14: rule numbers are stored settings with defaults, not constants in the code."""

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError

from app.modules.profiles.models import MentorProfile
from app.modules.rules.constants import DEFAULT_RULES
from app.modules.rules.models import RuleSetting
from app.modules.rules.service import Rules, get_rules
from tests.helpers import FakeGoogle, sign_up_mentor


def test_every_rule_has_a_default_and_a_field() -> None:
    assert set(DEFAULT_RULES) == set(Rules.model_fields)


def test_defaults_apply_until_a_rule_is_stored(app: FastAPI) -> None:
    with app.state.session_factory() as db:
        assert get_rules(db) == Rules(**DEFAULT_RULES)
        db.add(RuleSetting(key="pending_request_limit", value=5))
        db.commit()
        rules = get_rules(db)
    assert rules.pending_request_limit == 5
    assert rules.request_expiry_days == DEFAULT_RULES["request_expiry_days"]


def test_new_mentors_start_at_the_default_capacity_setting(
    app: FastAPI, client: TestClient, google: FakeGoogle
) -> None:
    with app.state.session_factory() as db:
        db.add(RuleSetting(key="default_capacity", value=4))
        db.commit()
    me = sign_up_mentor(client, google)
    with app.state.session_factory() as db:
        assert db.get(MentorProfile, me["id"]).capacity == 4


@pytest.mark.parametrize("value", [0, 1001])
def test_rule_values_stay_from_1_to_1000(app: FastAPI, value: int) -> None:
    with app.state.session_factory() as db, pytest.raises(IntegrityError, match="ck_rule_settings_value_range"):
        db.add(RuleSetting(key="max_capacity", value=value))
        db.commit()
