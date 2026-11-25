"""Database access: PostgreSQL, or a throwaway SQLite copy of the mock data (USE_MOCK_DATA).

- base.py      the declarative base, constraint naming and column helpers
- session.py   the engine and the per-request session
- registry.py  imports every module's models, so Base.metadata has every table
- schema.py    writes schema.sql, the whole schema in one file
"""

from app.db.base import Base, UTCDateTime, enum_column, fk
from app.db.session import get_db, make_engine

__all__ = ["Base", "UTCDateTime", "enum_column", "fk", "get_db", "make_engine"]
