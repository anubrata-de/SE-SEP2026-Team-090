"""Every v1 route. The app mounts this at /api/v1; add new areas here."""

from fastapi import APIRouter

from app.api.v1 import admin, auth, health, me, mentors, notifications, profiles, requests, students, tags

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(me.router)
api_router.include_router(notifications.router)
api_router.include_router(profiles.router)
api_router.include_router(students.router)
api_router.include_router(mentors.router)
api_router.include_router(requests.router)
api_router.include_router(tags.router)
api_router.include_router(admin.router)
