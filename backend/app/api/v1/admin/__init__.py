"""Admin routes under /admin. Every one returns 403 for any other role."""

from fastapi import APIRouter

from app.api.v1.admin import settings, tags, verification

router = APIRouter(prefix="/admin", tags=["admin"])
router.include_router(verification.router)
router.include_router(tags.router)
router.include_router(settings.router)
