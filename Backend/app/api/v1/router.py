from fastapi import APIRouter

from app.api.routers import (
    academics,
    audit,
    auth,
    availability,
    dashboard,
    departments,
    exports,
    health,
    imports,
    policies,
    portal,
    resources,
    scheduling,
    users,
)

api_v1_router = APIRouter()
api_v1_router.include_router(health.router)
api_v1_router.include_router(auth.router)
api_v1_router.include_router(users.users_router)
api_v1_router.include_router(users.roles_router)
api_v1_router.include_router(departments.router)
api_v1_router.include_router(academics.router)
api_v1_router.include_router(resources.router)
api_v1_router.include_router(availability.router)
api_v1_router.include_router(dashboard.router)
api_v1_router.include_router(policies.router)
api_v1_router.include_router(imports.router)
api_v1_router.include_router(exports.router)
api_v1_router.include_router(audit.router)
api_v1_router.include_router(scheduling.router)
api_v1_router.include_router(portal.router)
api_v1_router.include_router(portal.authenticated_router)
