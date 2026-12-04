"""Alert lifecycle (BR-10, INT05-R3): one alert per alertable IoT/AI event, OPEN -> ACKNOWLEDGED -> RESOLVED.

Farm-level authorization is enforced by the API Gateway (resolve_farm_access / resolve_alert_access via
GET /api/v1/alerts/{id}/metadata). This service additionally requires an authenticated caller and records
the actor from the forwarded JWT (never from the request body).
"""
from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter, Header, HTTPException, Query, status
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field

from app.auth import get_user_from_authorization
from app.database import get_connection

STARTED_TO_RECOVERED = {
    "iot.environment.high_temperature.recovered": "iot.environment.high_temperature.started",
    "iot.environment.low_temperature.recovered": "iot.environment.low_temperature.started",
    "iot.environment.high_humidity.recovered": "iot.environment.high_humidity.started",
    "iot.environment.low_humidity.recovered": "iot.environment.low_humidity.started",
    "iot.audio.fault.recovered": "iot.audio.fault.started",
    "iot.device.online": "iot.device.offline",
}
ALERTABLE_EVENT_TYPES = set(STARTED_TO_RECOVERED.values()) | {
    "ai.predator.detected",
    "ai.threat.detected",
    "iot.command.failed",
    "environment.threshold_exceeded",
    "device.offline",
    "device.sensor.timeout",
    "device.actuator.failed",
}
# Same 4-level scale as Analytics (fact_alerts_hourly critical/high/medium/low) and the Web alert filters.
_SEVERITY_ALIASES = {
    "CRITICAL": "CRITICAL", "DANGER": "CRITICAL",
    "HIGH": "HIGH",
    "MEDIUM": "MEDIUM", "WARNING": "MEDIUM", "WARN": "MEDIUM",
    "LOW": "LOW", "INFO": "LOW",
}
_HIGH_EVENTS = {"iot.command.failed", "iot.device.offline", "device.offline", "device.sensor.timeout", "device.actuator.failed"}
_COLUMNS = (
    "id, source_event_id, event_type, source, severity, status, farm_id, zone_id, device_id, camera_id, "
    "title, message, data, created_at, updated_at, acknowledged_at, acknowledged_by, resolved_at, "
    "resolved_by, resolution_note"
)


def alert_severity(event_type: str, data: dict) -> str:
    explicit = _SEVERITY_ALIASES.get(str(data.get("severity") or "").upper())
    if explicit:
        return explicit
    if event_type in ("ai.predator.detected", "ai.threat.detected"):
        return "CRITICAL"
    if event_type in _HIGH_EVENTS:
        return "HIGH"
    return "MEDIUM"


def _confidence_percent(data: dict) -> float | None:
    raw = data.get("confidence")
    try:
        val = float(raw)
    except (TypeError, ValueError):
        return None
    return round(val * 100, 1) if val <= 1 else round(val, 1)


def _row_to_alert(r: tuple) -> dict[str, Any]:
    data = r[12] if isinstance(r[12], dict) else {}
    iso = lambda v: v.isoformat() if v else None  # noqa: E731
    return {
        "id": str(r[0]),
        "sourceEventId": str(r[1]),
        "eventType": r[2],
        "type": r[2],
        "source": r[3],
        "severity": r[4],
        "status": r[5],
        "farmId": r[6],
        "farmName": data.get("farmName"),
        "zoneId": r[7],
        "zoneName": data.get("zoneName"),
        "deviceId": r[8],
        "cameraId": r[9],
        "deviceName": data.get("deviceName") or r[8] or r[9],
        "confidence": _confidence_percent(data),
        "value": data.get("value"),
        "threshold": data.get("threshold"),
        "title": r[10],
        "description": r[11],
        "timestamp": iso(r[13]),
        "createdAt": iso(r[13]),
        "updatedAt": iso(r[14]),
        "acknowledgedAt": iso(r[15]),
        "acknowledgedBy": r[16],
        "resolvedAt": iso(r[17]),
        "resolvedBy": r[18],
        "resolutionNote": r[19],
    }


def upsert_alert_from_event(event: dict, title: str, message: str) -> dict | None:
    """Create the alert for an alertable event (idempotent on source_event_id) or auto-resolve on recovery."""
    event_type = event.get("event_type", "")
    data = event.get("data") or {}
    farm_id = data.get("farmId") or data.get("farm_id")
    if not farm_id:
        return None
    device_id = data.get("deviceId") or data.get("device_id") or data.get("node_id")
    with get_connection() as conn, conn.cursor() as cur:
        if event_type in STARTED_TO_RECOVERED:
            cur.execute(
                f"""UPDATE alerts SET status='RESOLVED', resolved_at=NOW(), resolved_by='system',
                       resolution_note=%s, updated_at=NOW()
                    WHERE farm_id=%s AND event_type=%s AND status<>'RESOLVED'
                      AND device_id IS NOT DISTINCT FROM %s
                    RETURNING {_COLUMNS}""",
                (f"Auto-resolved by {event_type}", str(farm_id), STARTED_TO_RECOVERED[event_type], device_id),
            )
            rows = cur.fetchall()
            return _row_to_alert(rows[0]) if rows else None
        if event_type not in ALERTABLE_EVENT_TYPES:
            return None
        cur.execute(
            f"""INSERT INTO alerts (source_event_id, event_type, source, severity, farm_id, zone_id, device_id,
                                    camera_id, title, message, data)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (source_event_id) DO NOTHING
                RETURNING {_COLUMNS}""",
            (
                UUID(str(event["event_id"])), event_type, "AI" if event_type.startswith("ai.") else "IOT",
                alert_severity(event_type, data), str(farm_id), data.get("zoneId") or data.get("zone_id"),
                device_id, data.get("cameraId") or data.get("camera_id"), title[:255], message, Jsonb(data),
            ),
        )
        row = cur.fetchone()
        return _row_to_alert(row) if row else None


router = APIRouter(prefix="/api/v1/alerts", tags=["Alerts"])


class AlertActionRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")  # legacy clients may still send actorId; it is ignored
    note: str | None = Field(default=None, max_length=1000)
    resolutionNote: str | None = Field(default=None, max_length=1000)


def _get(alert_id: str) -> dict:
    try:
        uid = UUID(alert_id)
    except ValueError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found")
    with get_connection() as conn, conn.cursor() as cur:
        cur.execute(f"SELECT {_COLUMNS} FROM alerts WHERE id=%s", (uid,))
        row = cur.fetchone()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Alert not found")
    return _row_to_alert(row)


@router.get("")
async def list_alerts(
    farm_id: str | None = Query(default=None, alias="farmId", max_length=64),
    status_: str | None = Query(default=None, alias="status", pattern="^(OPEN|ACKNOWLEDGED|RESOLVED)$"),
    severity: str | None = Query(default=None, pattern="^(CRITICAL|HIGH|MEDIUM|LOW)$"),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    authorization: str | None = Header(default=None),
):
    await get_user_from_authorization(authorization)
    clauses, params = [], []
    for col, val in (("farm_id", farm_id), ("status", status_), ("severity", severity)):
        if val:
            clauses.append(f"{col}=%s")
            params.append(val)
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    with get_connection() as conn, conn.cursor() as cur:
        cur.execute(f"SELECT count(*) FROM alerts {where}", params)
        total = cur.fetchone()[0]
        cur.execute(f"SELECT {_COLUMNS} FROM alerts {where} ORDER BY created_at DESC LIMIT %s OFFSET %s",
                    [*params, limit, offset])
        items = [_row_to_alert(r) for r in cur.fetchall()]
    return {"items": items, "total": total, "limit": limit, "offset": offset}


@router.get("/{alert_id}/metadata")
async def get_alert_metadata(alert_id: str, authorization: str | None = Header(default=None)):
    await get_user_from_authorization(authorization)
    a = _get(alert_id)
    return {"alertId": a["id"], "farmId": a["farmId"], "status": a["status"], "severity": a["severity"],
            "eventType": a["eventType"], "deviceId": a["deviceId"], "cameraId": a["cameraId"]}


@router.get("/{alert_id}")
async def get_alert(alert_id: str, authorization: str | None = Header(default=None)):
    await get_user_from_authorization(authorization)
    return _get(alert_id)


def _transition(alert_id: str, target: str, actor: str, note: str | None) -> dict:
    current = _get(alert_id)
    if current["status"] == target:
        return current  # idempotent repeat
    if target == "ACKNOWLEDGED" and current["status"] != "OPEN":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail=f"Invalid transition {current['status']} -> ACKNOWLEDGED")
    if target == "ACKNOWLEDGED":
        sql = "UPDATE alerts SET status='ACKNOWLEDGED', acknowledged_at=NOW(), acknowledged_by=%s, updated_at=NOW() " \
              "WHERE id=%s AND status='OPEN'"
        params = (actor, UUID(alert_id))
    else:
        sql = "UPDATE alerts SET status='RESOLVED', resolved_at=NOW(), resolved_by=%s, resolution_note=%s, " \
              "updated_at=NOW() WHERE id=%s AND status IN ('OPEN','ACKNOWLEDGED')"
        params = (actor, note, UUID(alert_id))
    with get_connection() as conn, conn.cursor() as cur:
        cur.execute(sql + f" RETURNING {_COLUMNS}", params)
        row = cur.fetchone()
    if row is None:  # concurrent transition won the race
        latest = _get(alert_id)
        if latest["status"] == target:
            return latest
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail=f"Invalid transition {latest['status']} -> {target}")
    return _row_to_alert(row)


@router.post("/{alert_id}/acknowledge")
async def acknowledge_alert(alert_id: str, body: AlertActionRequest | None = None,
                            authorization: str | None = Header(default=None)):
    user = await get_user_from_authorization(authorization)
    return _transition(alert_id, "ACKNOWLEDGED", str(user["id"]), None)


@router.post("/{alert_id}/resolve")
async def resolve_alert(alert_id: str, body: AlertActionRequest | None = None,
                        authorization: str | None = Header(default=None)):
    user = await get_user_from_authorization(authorization)
    note = (body.resolutionNote or body.note) if body else None
    return _transition(alert_id, "RESOLVED", str(user["id"]), note)
