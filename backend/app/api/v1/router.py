"""Every v1 route. The app mounts this at /api/v1.

Each feature module owns its routes: `router.py`, plus `admin_router.py` for its /admin routes.
Add a new module's routers here, keeping this order (it is the order paths are matched in).
"""

from fastapi import APIRouter

from app.api.v1 import health
from app.modules.accounts import admin_router as accounts_admin
from app.modules.accounts import router as accounts
from app.modules.ai import admin_router as ai_admin
from app.modules.ai import router as ai
from app.modules.audit import admin_router as audit_admin
from app.modules.auth import router as auth
from app.modules.discovery import router as discovery
from app.modules.insights import admin_router as insights_admin
from app.modules.mentorships import admin_router as mentorships_admin
from app.modules.mentorships import router as mentorships
from app.modules.notifications import router as notifications
from app.modules.profiles import admin_router as profiles_admin
from app.modules.profiles import router as profiles
from app.modules.profiles import students_router as students
from app.modules.requests import router as requests
from app.modules.rules import admin_router as rules_admin
from app.modules.safety import admin_router as safety_admin
from app.modules.safety import router as safety
from app.modules.sessions import router as sessions
from app.modules.tags import admin_router as tags_admin
from app.modules.tags import router as tags

# Admin routes under /admin. Every one returns 403 for any other role.
admin_router = APIRouter(prefix="/admin", tags=["admin"])
admin_router.include_router(accounts_admin.router)
admin_router.include_router(profiles_admin.router)
admin_router.include_router(safety_admin.router)
admin_router.include_router(mentorships_admin.router)
admin_router.include_router(tags_admin.router)
admin_router.include_router(rules_admin.router)
admin_router.include_router(insights_admin.router)
admin_router.include_router(audit_admin.router)
admin_router.include_router(ai_admin.router)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(accounts.router)
api_router.include_router(notifications.router)
api_router.include_router(profiles.router)
api_router.include_router(students.router)
api_router.include_router(discovery.router)
api_router.include_router(requests.router)
api_router.include_router(mentorships.router)
api_router.include_router(sessions.router)
api_router.include_router(safety.router)
api_router.include_router(tags.router)
api_router.include_router(ai.router)
api_router.include_router(admin_router)
