"""Every module's tables. Import `metadata` from here, so no table is left out.

A new module adds one import below, then regenerates schema.sql with `python -m app.db.schema`.
"""

from app.db.base import Base
from app.modules.accounts import models as accounts  # noqa: F401
from app.modules.ai import models as ai  # noqa: F401
from app.modules.audit import models as audit  # noqa: F401
from app.modules.mentorships import models as mentorships  # noqa: F401
from app.modules.notifications import models as notifications  # noqa: F401
from app.modules.profiles import models as profiles  # noqa: F401
from app.modules.requests import models as requests  # noqa: F401
from app.modules.rules import models as rules  # noqa: F401
from app.modules.safety import models as safety  # noqa: F401
from app.modules.sessions import models as sessions  # noqa: F401
from app.modules.tags import models as tags  # noqa: F401

metadata = Base.metadata
