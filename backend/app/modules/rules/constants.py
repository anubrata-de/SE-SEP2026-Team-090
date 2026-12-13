"""Rule settings: table, limits and the default for each rule (PRODUCT.md §4 and §6)."""

from collections.abc import Mapping
from types import MappingProxyType

RULE_SETTINGS_TABLE = "rule_settings"
RULE_KEY_MAX = 40
RULE_VALUE_MIN, RULE_VALUE_MAX = 1, 1000

# Saves take this transaction-wide advisory lock, so two admins can't interleave checks across rules.
RULES_LOCK_KEY = 1_400_014  # "R14"
# Audit action for a changed rule: "SET <key>", on entity SETTING with entity id 0.
SET_ACTION = "SET"
SETTING_ENTITY_ID = 0

# Each rule's default and the decision behind it. A rule with no row in rule_settings uses its default,
# so a new database needs no seeding. Keys match the frontend's Settings type.
#
# A switch (a bool) is off by default and stored as 1 while it's on, with no row while it's off: stored
# values run from RULE_VALUE_MIN to RULE_VALUE_MAX, so 0 can't be saved.
DEFAULT_RULES: Mapping[str, int | bool] = MappingProxyType(
    {
        "pending_request_limit": 3,  # D-01, R1
        "request_expiry_days": 7,  # D-02
        "reminder_first_day": 3,  # D-02
        "reminder_second_day": 6,  # D-02
        "rerequest_cooldown_days": 30,  # D-03, R2
        "default_capacity": 2,  # D-04, R3
        "max_capacity": 5,  # D-04, R3
        "ongoing_mentorship_limit": 2,  # D-05, R4
        "question_min_chars": 50,  # D-06, R6
        "question_max_chars": 600,  # D-06, R6
        "feedback_window_days": 14,  # D-07, R8
        "rating_min_count": 3,  # D-07, R8
        "inactivity_nudge_days": 30,  # D-08, R12
        "stale_flag_days": 60,  # D-08, R12
        "auto_verify_students": False,  # D-17: a new student's filled-in profile skips the admin queue
    }
)
SWITCH_ON = 1
