"""Admins read and change the rule values (R14, D-09)."""

from fastapi import APIRouter

from app.deps import DbDep
from app.middlewares.auth import AdminUser
from app.modules.rules import service as rules
from app.modules.rules.schemas import RulesUpdateIn
from app.modules.rules.service import Rules

router = APIRouter()


@router.get("/settings")
def read_settings(_: AdminUser, db: DbDep) -> Rules:
    return rules.get_rules(db)


@router.put("/settings")
def update_settings(body: RulesUpdateIn, admin: AdminUser, db: DbDep) -> Rules:
    """Any subset of the rules. Every value is a whole number from 1 to 1000, except
    `auto_verify_students`, which is true or false (D-17). Rules that depend on each other must stay in
    order. Each changed value writes an audit row (SET <key>)."""
    return rules.update_rules(db, admin, body.model_dump(exclude_unset=True, exclude_none=True))
