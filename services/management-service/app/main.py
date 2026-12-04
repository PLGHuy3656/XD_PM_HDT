from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from prometheus_fastapi_instrumentator import (
    Instrumentator,
    metrics as pfi_metrics,
    routing as pfi_routing,
)

from app import events
from app.migrations import apply_additive_migrations
from app.routes.auth_routes import router as auth_router
from app.routes.device_routes import camera_router, router as device_router
from app.routes.farm_routes import router as farm_router
from app.routes.inspection_routes import router as inspection_router
from app.routes.internal_routes import router as internal_router
from app.routes.technician_routes import router as technician_router
from app.routes.technician_installation_routes import (
    router as technician_installation_router,
)
from app.routes.user_routes import router as user_router
from app.routes.zone_routes import router as zone_router

logger = logging.getLogger(__name__)

_orig_get_route_name = getattr(pfi_routing, "_orig_get_route_name", pfi_routing._get_route_name)
pfi_routing._orig_get_route_name = _orig_get_route_name


def _compat_get_route_name(scope, routes, route_name=None):
    flat_routes = []
    for r in routes:
        if hasattr(r, "effective_route_contexts"):
            for ctx in r.effective_route_contexts():
                flat_routes.append(
                    ctx.starlette_route if getattr(ctx, "starlette_route", None) is not None else ctx
                )
        else:
            flat_routes.append(r)
    return _orig_get_route_name(scope, flat_routes, route_name)


pfi_routing._get_route_name = _compat_get_route_name
_default_instrumentation = pfi_metrics.default()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        apply_additive_migrations()
    except Exception:
        logger.exception("Additive migrations failed during startup")
    events.start_dispatcher()
    try:
        yield
    finally:
        events.stop_dispatcher()


app = FastAPI(
    title="SwiftletCare Management Service",
    description="Microservice responsible for Farm, Zone, Device Registry, Technician management, Inspection Requests, and Authentication/RBAC.",
    version="0.3.5",
    lifespan=lifespan,
)

# Authentication Router
app.include_router(auth_router)

# Management Domain Routers
app.include_router(farm_router)
app.include_router(zone_router)
app.include_router(device_router)
app.include_router(camera_router)
app.include_router(technician_router)
app.include_router(technician_installation_router)
app.include_router(inspection_router)
app.include_router(user_router)

# Internal Service-to-Service Router (CP11.4-B1-R2-MGMT)
app.include_router(internal_router)

inst = Instrumentator(
    should_group_status_codes=False,
    should_ignore_untemplated=False,
    excluded_handlers=["/metrics", "/health", "/docs", "/openapi.json"],
)
if _default_instrumentation is not None:
    inst.add(_default_instrumentation)
inst.instrument(app).expose(app, endpoint="/metrics")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "management-service",
        "version": "0.3.5",
    }
