"""Feature modules (the npcyf-backend module pattern). Each one holds:

- router.py        its routes (admin_router.py for its /admin routes), thin: they call service.py
- constants.py     table names, enums, field limits and lifecycles: the schema's structure
- models.py        its tables, built from those constants
- schemas.py       its request and response bodies
- service.py       its rules

Mount a new module's routers in app/api/v1/router.py, register its models in app/db/registry.py
and regenerate app/db/schema.sql.
"""
