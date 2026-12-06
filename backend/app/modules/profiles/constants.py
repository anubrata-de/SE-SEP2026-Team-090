"""Profiles: tables, enums, field limits and career path rules
(REQUIREMENTS-ANALYSIS.md §2, frontend/src/mocks/README.md "Profiles and tags" and "Career path")."""

import re
from enum import StrEnum

from app.modules.tags.constants import TagType

# ---- Tables ------------------------------------------------------------------------------

STUDENT_PROFILES_TABLE = "student_profiles"
MENTOR_PROFILES_TABLE = "mentor_profiles"
PROFILE_TAGS_TABLE = "profile_tags"
CAREER_STEPS_TABLE = "career_steps"


# ---- Enums -------------------------------------------------------------------------------


class StudentLevel(StrEnum):
    FOUNDATION = "FOUNDATION"
    DIPLOMA = "DIPLOMA"
    DEGREE = "DEGREE"


class ModesOffered(StrEnum):
    ONE_OFF = "ONE_OFF"
    ONGOING = "ONGOING"
    BOTH = "BOTH"


class Mode(StrEnum):
    """The kind of help a request asks for. A mentor offering BOTH matches either."""

    ONE_OFF = "ONE_OFF"
    ONGOING = "ONGOING"


# How the offer reads in a sentence: "Offers ...", "Meera only offers ...".
MODES_OFFERED_LABEL = {
    ModesOffered.ONE_OFF: "one-off calls",
    ModesOffered.ONGOING: "ongoing mentorship",
    ModesOffered.BOTH: "one-off calls and ongoing mentorship",
}


class CareerKind(StrEnum):
    WORK = "WORK"
    STUDY = "STUDY"


# ---- Students ----------------------------------------------------------------------------

EXPECTED_GRADUATION_PATTERN = r"^\d{4}$"
EXPECTED_GRADUATION_MAX = 7
STUDENT_SUMMARY_MAX = 600  # Longer summaries are cut to this.


# ---- Mentors -----------------------------------------------------------------------------

FIRST_GRADUATION_YEAR = 2021  # The first IITM BS graduates (D-10).
CURRENT_ROLE_MIN, CURRENT_ROLE_MAX = 2, 80
ORGANISATION_MIN, ORGANISATION_MAX = 2, 80
EXPERIENCE_MIN, EXPERIENCE_MAX = 20, 1000
MIN_CAPACITY = 1  # R3. The maximum is the max_capacity rule setting.


# ---- Career path -------------------------------------------------------------------------

CAREER_MAX_STEPS = 8
CAREER_EARLIEST_YEAR = 2015
CAREER_TITLE_MIN, CAREER_TITLE_MAX = 2, 80
CAREER_ORGANISATION_MIN, CAREER_ORGANISATION_MAX = 2, 80
CAREER_SUMMARY_MAX = 300

# ---- Filled in --------------------------------------------------------------------------
# A new account goes to the admin's verification queue once its profile has at least one pathway
# and one domain: matching runs on these, so a profile without them has nothing to verify or match.
FILLED_IN_TAG_TYPES = frozenset({TagType.PATHWAY, TagType.DOMAIN})

# ---- Profile links -----------------------------------------------------------------------
# Optional public links on any profile. They're profile links, not contact details (R7): only https,
# LinkedIn and GitHub on their own sites, and a CV anywhere (a Google Drive or Dropbox link, say).
PROFILE_LINK_MAX = 300
PROFILE_LINK_FIELDS = ("linkedin_url", "github_url", "cv_url")
LINKEDIN_HOSTS = ("linkedin.com",)
GITHUB_HOSTS = ("github.com",)
# A new mentor's first step is STUDY when their current role names a course of study.
STUDY_ROLE_PATTERN = re.compile(r"\b(student|ms|msc|mba|phd|master)", re.IGNORECASE)
