import asyncio
import logging
import os
from contextlib import asynccontextmanager, suppress

from fastapi import FastAPI

from app.config import settings
from app.mqtt.client import mqtt_manager
from app.routes import iot_router, ws_router

logger = logging.getLogger("iot_service.main")


async def command_timeout_sweeper(interval_seconds: float) -> None:
    """INT01-R1: server-authoritative runtime TIMEOUT for commands without ACK.

    Periodically moves PENDING/PUBLISHED commands past their deadline to the terminal
    TIMEOUT state (atomic with the MQTT ACK path, see InMemoryCommandRepository).
    """
    from app.services.command_service import command_service

    while True:
        await asyncio.sleep(interval_seconds)
        try:
            timed_out = await asyncio.to_thread(command_service.evaluate_command_timeouts)
            if timed_out:
                logger.info("[COMMAND TIMEOUT SWEEP] %d command(s) -> TIMEOUT", len(timed_out))
        except Exception as exc:  # never let the sweeper die
            logger.warning("[COMMAND TIMEOUT SWEEP WARNING] %s", exc)


async def presence_stale_sweeper(interval_seconds: float) -> None:
    """CP08: background heartbeat watchdog transitioning silent ONLINE devices to STALE.

    Handles temporary DB/runtime exceptions without terminating the watchdog loop.
    """
    from app.services.presence_service import presence_service

    while True:
        await asyncio.sleep(interval_seconds)
        try:
            stale = await asyncio.to_thread(presence_service.evaluate_stale_devices)
            if stale:
                logger.info(
                    "[PRESENCE STALE SWEEP] %d device(s) -> STALE",
                    len(stale),
                )
        except Exception as exc:  # never let the watchdog die on temporary DB failures
            logger.warning("[PRESENCE STALE SWEEP WARNING] %s", exc)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Manages service lifespan: initializes PostgreSQL pool & migrations (when configured),
    recovers presence & pending commands safely, starts background MQTT client and command
    TIMEOUT sweeper on startup, and stops all cleanly on shutdown.
    """
    app.state.db_initialized = False
    if settings.iot_database_url:
        from app.database import close_pool, init_pool, run_migrations
        from app.services.command_service import command_service
        from app.services.presence_service import presence_service

        try:
            init_pool(settings.iot_database_url)
            app.state.db_initialized = True
        except Exception as exc:
            logger.error("[IOT DB STARTUP ERROR] Failed to initialize iot_db pool: %s", exc)

        if app.state.db_initialized and settings.iot_auto_migrate:
            try:
                applied = run_migrations(settings.iot_database_url)
                if applied:
                    logger.info("[IOT DB] Applied migrations on startup: %s", applied)
            except Exception as exc:
                logger.error("[IOT DB MIGRATION ERROR] Failed to apply migrations on startup: %s", exc)

        if app.state.db_initialized:
            try:
                presence_service.recover_presence_on_startup()
            except Exception as exc:
                logger.error("[IOT PRESENCE RECOVERY ERROR] %s", exc)
            try:
                command_service.recover_pending_commands_on_startup()
            except Exception as exc:
                logger.error("[IOT COMMAND RECOVERY ERROR] %s", exc)

    if settings.mqtt_auto_start:
        mqtt_manager.start()
    sweeper_task = None
    if settings.command_timeout_sweeper_enabled:
        sweeper_task = asyncio.create_task(
            command_timeout_sweeper(settings.command_timeout_sweep_interval_seconds)
        )
    app.state.command_timeout_sweeper = sweeper_task

    presence_sweeper_task = None
    if settings.presence_stale_sweeper_enabled:
        presence_sweeper_task = asyncio.create_task(
            presence_stale_sweeper(settings.presence_stale_sweep_interval_seconds)
        )
    app.state.presence_stale_sweeper = presence_sweeper_task

    # INT05-R3 FR-ALT-07: predator alarm automation (kill switch + allowlist are enforced inside the service)
    alarm_task, alarm_consumer = None, None
    if app.state.db_initialized:
        from app.services.predator_alarm_service import get_predator_alarm_service

        alarm_service = get_predator_alarm_service()

        async def _alarm_off_sweeper() -> None:
            while True:
                try:
                    await asyncio.to_thread(alarm_service.send_due_offs)
                except Exception as exc:
                    logger.error("[PREDATOR ALARM] OFF sweeper error: %s", exc)
                await asyncio.sleep(1.0)

        alarm_task = asyncio.create_task(_alarm_off_sweeper())
        if os.getenv("RABBITMQ_ENABLED", "false").lower() == "true":
            from app.services.predator_alarm_consumer import PredatorAlarmConsumer

            alarm_consumer = PredatorAlarmConsumer(alarm_service)
            alarm_consumer.start()
    yield
    if alarm_consumer is not None:
        alarm_consumer.stop()
    if alarm_task is not None:
        alarm_task.cancel()
        with suppress(asyncio.CancelledError):
            await alarm_task
    if presence_sweeper_task is not None:
        presence_sweeper_task.cancel()
        with suppress(asyncio.CancelledError):
            await presence_sweeper_task
    if sweeper_task is not None:
        sweeper_task.cancel()
        with suppress(asyncio.CancelledError):
            await sweeper_task
    if settings.mqtt_auto_start:
        mqtt_manager.stop()
    if settings.iot_database_url:
        from app.database import close_pool

        close_pool()


app = FastAPI(
    title="SwiftletCare IoT Service",
    description="Microservice responsible for MQTT lifecycle, telemetry processing, device presence, and control configuration.",
    version="0.1.0",
    lifespan=lifespan,
)

app.include_router(iot_router)
app.include_router(ws_router)


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": settings.service_name,
    }


@app.get("/health/runtime")
def health_runtime():
    """INT01-R1: runtime dependency status (no secrets, no device data).

    HTTP 200 only proves the process is up; ``mqtt`` tells whether the broker link
    that every IoT business flow depends on is actually connected.
    """
    if not settings.mqtt_auto_start:
        mqtt_state = "disabled"
    else:
        mqtt_state = "connected" if mqtt_manager.is_connected else "disconnected"
    sweeper = getattr(app.state, "command_timeout_sweeper", None)
    presence_sweeper = getattr(app.state, "presence_stale_sweeper", None)
    if not settings.iot_database_url:
        db_state = "memory"
    else:
        from app.database import check_database_health

        db_state = "connected" if check_database_health(settings.iot_database_url) else "degraded"

    overall = "ok" if (mqtt_state != "disconnected" and db_state != "degraded") else "degraded"
    return {
        "status": overall,
        "service": settings.service_name,
        "database": db_state,
        "mqtt": mqtt_state,
        "commandTimeoutSweeper": "running" if (sweeper is not None and not sweeper.done()) else "stopped",
        "commandAckTimeoutSeconds": settings.command_ack_timeout_seconds,
        "presenceStaleSweeper": (
            "running" if (presence_sweeper is not None and not presence_sweeper.done()) else "stopped"
        ),
        "deviceStaleTimeoutSeconds": settings.device_stale_timeout_seconds,
    }


# Prometheus Metrics Instrumentation (INT04-C)
from prometheus_fastapi_instrumentator import Instrumentator, routing as pfi_routing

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

Instrumentator(
    should_group_status_codes=False,
    should_ignore_untemplated=False,
    excluded_handlers=["/metrics", "/health", "/health/runtime", "/docs", "/openapi.json"],
).instrument(app).expose(app, endpoint="/metrics")
