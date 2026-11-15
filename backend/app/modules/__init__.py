"""Feature modules. Each one holds:

- constants.py  table names, enums, field limits and lifecycles: the schema's structure
- models.py     its tables, built from those constants
- schemas.py    its request and response bodies
- service.py    its rules; the routers in app/api/v1 stay thin and call these

Register a new module's models in app/db/registry.py and regenerate app/db/schema.sql.
"""
