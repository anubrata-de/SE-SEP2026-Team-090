"""Allowed status changes. A change that isn't listed is refused with 409 INVALID_TRANSITION (R13).

Each module lists its lifecycles in its constants.py as {from_status: frozenset({to_status, ...})},
following PRODUCT.md §3.
"""

from collections.abc import Mapping
from enum import StrEnum
from typing import TypeVar

from app.errors import conflict

S = TypeVar("S", bound=StrEnum)


def can_transition(transitions: Mapping[S, frozenset[S]], current: S, target: S) -> bool:
    return target in transitions.get(current, frozenset())


def require_transition(transitions: Mapping[S, frozenset[S]], current: S, target: S, message: str) -> None:
    if not can_transition(transitions, current, target):
        raise conflict("INVALID_TRANSITION", message)
