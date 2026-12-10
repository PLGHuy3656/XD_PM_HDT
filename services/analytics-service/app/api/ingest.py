"""
Internal ETL Ingestion API for Analytics Service (INT04).
Protected by X-Internal-Service-Key (fail-closed) and backed by atomic
deduplication (stg_event_dedup_ledger / stg_count_updates) + hourly OLAP rollups.
"""
from datetime import datetime, timezone
import hashlib
import hmac
import logging
import os
from typing import List, Optional

import psycopg
from fastapi import APIRouter, Depends, Header, HTTPException, status
from prometheus_client import Counter
from pydantic import BaseModel, Field

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/internal/v1/analytics/ingest", tags=["Internal ETL Ingest"])

ANALYTICS_INGEST_REQUESTS_TOTAL = Counter(
    "analytics_ingest_requests_total",
    "Total Analytics ETL ingestion items processed by stream and status",
    ["stream", "status"],
)


def _get_internal_service_token() -> str:
    return (
        os.getenv("INTERNAL_SERVICE_TOKEN")
        or os.getenv("ANALYTICS_INTERNAL_SERVICE_KEY")
        or ""
    ).strip()


def _get_analytics_database_url() -> str:
    return (
        os.getenv("ANALYTICS_DATABASE_URL")
        or os.getenv("DATABASE_URL")
        or ""
    ).strip()


def verify_internal_service_key(
    x_internal_service_key: Optional[str] = Header(default=None, alias="X-Internal-Service-Key"),
) -> None:
    expected = _get_internal_service_token()
    if not expected:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "INTERNAL_AUTH_NOT_CONFIGURED",
                "message": "Internal service token is not configured on analytics-service.",
            },
        )
    if not x_internal_service_key or not hmac.compare_digest(x_internal_service_key, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail={
                "code": "INVALID_INTERNAL_SERVICE_KEY",
                "message": "Missing or invalid X-Internal-Service-Key.",
            },
        )


def _truncate_hour_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt.replace(minute=0, second=0, microsecond=0)


def _connect():
    db_url = _get_analytics_database_url()
    if not db_url:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "DATABASE_NOT_CONFIGURED",
                "message": "ANALYTICS_DATABASE_URL is not configured.",
            },
        )
    return psycopg.connect(db_url)


# ---------------------------------------------------------------------------
# Request / Response Schemas
# ---------------------------------------------------------------------------

class DimFarmItem(BaseModel):
    farm_id: str = Field(..., min_length=1, max_length=100)
    name: str = Field(..., min_length=1, max_length=255)
    owner_id: str = Field(..., min_length=1, max_length=100)
    address: Optional[str] = None


class DimZoneItem(BaseModel):
    zone_id: str = Field(..., min_length=1, max_length=100)
    farm_id: str = Field(..., min_length=1, max_length=100)
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None


class DimDeviceItem(BaseModel):
    device_id: str = Field(..., min_length=1, max_length=100)
    farm_id: str = Field(..., min_length=1, max_length=100)
    zone_id: Optional[str] = Field(default=None, max_length=100)
    status: str = Field(default="ACTIVE", max_length=32)
    metadata_version: int = Field(default=1, ge=1)


class DimensionsIngestRequest(BaseModel):
    farms: List[DimFarmItem] = Field(default_factory=list)
    zones: List[DimZoneItem] = Field(default_factory=list)
    devices: List[DimDeviceItem] = Field(default_factory=list)


class DimensionsIngestResponse(BaseModel):
    status: str = "ok"
    farms_upserted: int
    zones_upserted: int
    devices_upserted: int


class TelemetryIngestItem(BaseModel):
    event_fingerprint: Optional[str] = Field(default=None, max_length=128)
    farm_id: str = Field(..., min_length=1, max_length=100)
    zone_id: str = Field(..., min_length=1, max_length=100)
    device_id: str = Field(..., min_length=1, max_length=100)
    recorded_at: datetime
    temperature: Optional[float] = None
    humidity: Optional[float] = None
    co2: Optional[float] = None
    lux: Optional[float] = None
    audio_rms: Optional[float] = None
    has_data_gaps: bool = False


class TelemetryIngestRequest(BaseModel):
    items: List[TelemetryIngestItem] = Field(default_factory=list)


class CountIngestItem(BaseModel):
    farm_id: str = Field(..., min_length=1, max_length=100)
    zone_id: str = Field(..., min_length=1, max_length=100)
    camera_id: str = Field(..., min_length=1, max_length=100)
    frame_id: int = Field(..., ge=0)
    recorded_at: datetime
    delta_entry: int = Field(default=0, ge=0)
    delta_exit: int = Field(default=0, ge=0)
    is_coverage_healthy: bool = True


class CountIngestRequest(BaseModel):
    items: List[CountIngestItem] = Field(default_factory=list)


class AlertIngestItem(BaseModel):
    event_fingerprint: Optional[str] = Field(default=None, max_length=128)
    farm_id: str = Field(..., min_length=1, max_length=100)
    zone_id: str = Field(default="GLOBAL", min_length=1, max_length=100)
    severity: str = Field(..., min_length=1, max_length=32)
    recorded_at: datetime


class AlertIngestRequest(BaseModel):
    items: List[AlertIngestItem] = Field(default_factory=list)


class BatchIngestResponse(BaseModel):
    status: str = "ok"
    accepted: int
    duplicates: int


# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@router.post(
    "/dimensions",
    response_model=DimensionsIngestResponse,
    dependencies=[Depends(verify_internal_service_key)],
)
def ingest_dimensions(payload: DimensionsIngestRequest) -> DimensionsIngestResponse:
    """Idempotent upsert of farm, zone, and device dimension tables."""
    try:
        with _connect() as conn:
            with conn.cursor() as cur:
                for farm in payload.farms:
                    cur.execute(
                        """
                        INSERT INTO dim_farms (farm_id, name, owner_id, address, synced_at)
                        VALUES (%s, %s, %s, %s, CURRENT_TIMESTAMP)
                        ON CONFLICT (farm_id) DO UPDATE SET
                            name = EXCLUDED.name,
                            owner_id = EXCLUDED.owner_id,
                            address = EXCLUDED.address,
                            synced_at = CURRENT_TIMESTAMP;
                        """,
                        (farm.farm_id, farm.name, farm.owner_id, farm.address),
                    )

                for zone in payload.zones:
                    cur.execute(
                        """
                        INSERT INTO dim_zones (zone_id, farm_id, name, description, synced_at)
                        VALUES (%s, %s, %s, %s, CURRENT_TIMESTAMP)
                        ON CONFLICT (zone_id) DO UPDATE SET
                            farm_id = EXCLUDED.farm_id,
                            name = EXCLUDED.name,
                            description = EXCLUDED.description,
                            synced_at = CURRENT_TIMESTAMP;
                        """,
                        (zone.zone_id, zone.farm_id, zone.name, zone.description),
                    )

                for device in payload.devices:
                    cur.execute(
                        """
                        INSERT INTO dim_devices (device_id, farm_id, zone_id, status, metadata_version, synced_at)
                        VALUES (%s, %s, %s, %s, %s, CURRENT_TIMESTAMP)
                        ON CONFLICT (device_id) DO UPDATE SET
                            farm_id = EXCLUDED.farm_id,
                            zone_id = EXCLUDED.zone_id,
                            status = EXCLUDED.status,
                            metadata_version = EXCLUDED.metadata_version,
                            synced_at = CURRENT_TIMESTAMP;
                        """,
                        (
                            device.device_id,
                            device.farm_id,
                            device.zone_id,
                            device.status,
                            device.metadata_version,
                        ),
                    )
            conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="dimensions", status="error").inc()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "DIMENSION_FK_VIOLATION", "message": str(exc)},
        ) from exc

    total = len(payload.farms) + len(payload.zones) + len(payload.devices)
    if total:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="dimensions", status="accepted").inc(total)

    return DimensionsIngestResponse(
        farms_upserted=len(payload.farms),
        zones_upserted=len(payload.zones),
        devices_upserted=len(payload.devices),
    )


def _telemetry_fingerprint(item: TelemetryIngestItem) -> str:
    if item.event_fingerprint:
        return item.event_fingerprint
    raw = (
        f"{item.farm_id}|{item.zone_id}|{item.device_id}|"
        f"{item.recorded_at.astimezone(timezone.utc).isoformat() if item.recorded_at.tzinfo else item.recorded_at.replace(tzinfo=timezone.utc).isoformat()}|"
        f"{item.temperature}|{item.humidity}|{item.co2}|{item.lux}|{item.audio_rms}"
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


@router.post(
    "/telemetry",
    response_model=BatchIngestResponse,
    dependencies=[Depends(verify_internal_service_key)],
)
def ingest_telemetry(payload: TelemetryIngestRequest) -> BatchIngestResponse:
    """Idempotent telemetry ingestion with atomic dedup + hourly rollup."""
    accepted = 0
    duplicates = 0

    try:
        with _connect() as conn:
            with conn.cursor() as cur:
                for item in payload.items:
                    fp = _telemetry_fingerprint(item)
                    rec_utc = (
                        item.recorded_at.astimezone(timezone.utc)
                        if item.recorded_at.tzinfo
                        else item.recorded_at.replace(tzinfo=timezone.utc)
                    )
                    bucket = _truncate_hour_utc(rec_utc)

                    resolved_zone_id = item.zone_id
                    if not resolved_zone_id or resolved_zone_id.upper() == "UNASSIGNED":
                        cur.execute(
                            "SELECT zone_id FROM dim_devices WHERE device_id = %s;",
                            (item.device_id,),
                        )
                        dim_row = cur.fetchone()
                        if dim_row and dim_row[0]:
                            resolved_zone_id = str(dim_row[0])

                    cur.execute(
                        """
                        INSERT INTO stg_event_dedup_ledger (source_subsystem, event_fingerprint, event_timestamp)
                        VALUES ('IOT', %s, %s)
                        ON CONFLICT (source_subsystem, event_fingerprint) DO NOTHING
                        RETURNING event_fingerprint;
                        """,
                        (fp, rec_utc),
                    )
                    if cur.fetchone() is None:
                        duplicates += 1
                        continue

                    cur.execute(
                        """
                        INSERT INTO fact_telemetry_hourly (
                            farm_id, zone_id, device_id, time_bucket,
                            avg_temperature, min_temperature, max_temperature,
                            avg_humidity, min_humidity, max_humidity,
                            avg_co2, avg_lux, avg_audio_rms,
                            sample_count, has_data_gaps, updated_at
                        )
                        VALUES (
                            %s, %s, %s, %s,
                            %s, %s, %s,
                            %s, %s, %s,
                            %s, %s, %s,
                            1, %s, CURRENT_TIMESTAMP
                        )
                        ON CONFLICT (farm_id, zone_id, device_id, time_bucket) DO UPDATE SET
                            avg_temperature = CASE
                                WHEN EXCLUDED.avg_temperature IS NULL THEN fact_telemetry_hourly.avg_temperature
                                WHEN fact_telemetry_hourly.avg_temperature IS NULL THEN EXCLUDED.avg_temperature
                                ELSE ((fact_telemetry_hourly.avg_temperature * fact_telemetry_hourly.sample_count) + EXCLUDED.avg_temperature)
                                     / (fact_telemetry_hourly.sample_count + 1)
                            END,
                            min_temperature = LEAST(fact_telemetry_hourly.min_temperature, EXCLUDED.min_temperature),
                            max_temperature = GREATEST(fact_telemetry_hourly.max_temperature, EXCLUDED.max_temperature),
                            avg_humidity = CASE
                                WHEN EXCLUDED.avg_humidity IS NULL THEN fact_telemetry_hourly.avg_humidity
                                WHEN fact_telemetry_hourly.avg_humidity IS NULL THEN EXCLUDED.avg_humidity
                                ELSE ((fact_telemetry_hourly.avg_humidity * fact_telemetry_hourly.sample_count) + EXCLUDED.avg_humidity)
                                     / (fact_telemetry_hourly.sample_count + 1)
                            END,
                            min_humidity = LEAST(fact_telemetry_hourly.min_humidity, EXCLUDED.min_humidity),
                            max_humidity = GREATEST(fact_telemetry_hourly.max_humidity, EXCLUDED.max_humidity),
                            avg_co2 = CASE
                                WHEN EXCLUDED.avg_co2 IS NULL THEN fact_telemetry_hourly.avg_co2
                                WHEN fact_telemetry_hourly.avg_co2 IS NULL THEN EXCLUDED.avg_co2
                                ELSE ((fact_telemetry_hourly.avg_co2 * fact_telemetry_hourly.sample_count) + EXCLUDED.avg_co2)
                                     / (fact_telemetry_hourly.sample_count + 1)
                            END,
                            avg_lux = CASE
                                WHEN EXCLUDED.avg_lux IS NULL THEN fact_telemetry_hourly.avg_lux
                                WHEN fact_telemetry_hourly.avg_lux IS NULL THEN EXCLUDED.avg_lux
                                ELSE ((fact_telemetry_hourly.avg_lux * fact_telemetry_hourly.sample_count) + EXCLUDED.avg_lux)
                                     / (fact_telemetry_hourly.sample_count + 1)
                            END,
                            avg_audio_rms = CASE
                                WHEN EXCLUDED.avg_audio_rms IS NULL THEN fact_telemetry_hourly.avg_audio_rms
                                WHEN fact_telemetry_hourly.avg_audio_rms IS NULL THEN EXCLUDED.avg_audio_rms
                                ELSE ((fact_telemetry_hourly.avg_audio_rms * fact_telemetry_hourly.sample_count) + EXCLUDED.avg_audio_rms)
                                     / (fact_telemetry_hourly.sample_count + 1)
                            END,
                            sample_count = fact_telemetry_hourly.sample_count + 1,
                            has_data_gaps = fact_telemetry_hourly.has_data_gaps OR EXCLUDED.has_data_gaps,
                            updated_at = CURRENT_TIMESTAMP;
                        """,
                        (
                            item.farm_id,
                            resolved_zone_id,
                            item.device_id,
                            bucket,
                            item.temperature,
                            item.temperature,
                            item.temperature,
                            item.humidity,
                            item.humidity,
                            item.humidity,
                            item.co2,
                            item.lux,
                            item.audio_rms,
                            item.has_data_gaps,
                        ),
                    )
                    accepted += 1
            conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="telemetry", status="error").inc()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "DIMENSION_NOT_FOUND",
                "message": "Referenced farm/zone/device dimension missing. Sync /dimensions first.",
            },
        ) from exc

    if accepted:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="telemetry", status="accepted").inc(accepted)
    if duplicates:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="telemetry", status="duplicate").inc(duplicates)

    return BatchIngestResponse(accepted=accepted, duplicates=duplicates)


@router.post(
    "/counts",
    response_model=BatchIngestResponse,
    dependencies=[Depends(verify_internal_service_key)],
)
def ingest_counts(payload: CountIngestRequest) -> BatchIngestResponse:
    """Idempotent AI line-crossing bird count ingestion (passage counts, not flock population)."""
    accepted = 0
    duplicates = 0

    try:
        with _connect() as conn:
            with conn.cursor() as cur:
                for item in payload.items:
                    rec_utc = (
                        item.recorded_at.astimezone(timezone.utc)
                        if item.recorded_at.tzinfo
                        else item.recorded_at.replace(tzinfo=timezone.utc)
                    )
                    bucket = _truncate_hour_utc(rec_utc)

                    resolved_farm_id = item.farm_id
                    resolved_zone_id = item.zone_id
                    if (
                        not resolved_farm_id
                        or resolved_farm_id.upper() == "UNASSIGNED"
                        or not resolved_zone_id
                        or resolved_zone_id.upper() == "UNASSIGNED"
                    ):
                        cur.execute(
                            "SELECT farm_id, zone_id FROM dim_devices WHERE device_id = %s;",
                            (item.camera_id,),
                        )
                        dim_row = cur.fetchone()
                        if dim_row:
                            if dim_row[0] and (not resolved_farm_id or resolved_farm_id.upper() == "UNASSIGNED"):
                                resolved_farm_id = str(dim_row[0])
                            if dim_row[1] and (not resolved_zone_id or resolved_zone_id.upper() == "UNASSIGNED"):
                                resolved_zone_id = str(dim_row[1])

                    if (
                        resolved_farm_id
                        and resolved_farm_id.upper() != "UNASSIGNED"
                        and (not resolved_zone_id or resolved_zone_id.upper() == "UNASSIGNED")
                    ):
                        # Farm-level camera (no assigned zone): use deterministic farm-scoped
                        # unassigned zone sentinel while preserving dim_farms FK validation.
                        resolved_zone_id = f"{resolved_farm_id}:UNASSIGNED"
                        cur.execute(
                            """
                            INSERT INTO dim_zones (zone_id, farm_id, name, description, synced_at)
                            VALUES (%s, %s, 'Unassigned', 'Farm-level unassigned zone sentinel', CURRENT_TIMESTAMP)
                            ON CONFLICT (zone_id) DO NOTHING;
                            """,
                            (resolved_zone_id, resolved_farm_id),
                        )
                    else:
                        # Enforce farm-zone ownership so cross-farm zones or sentinels are rejected atomically.
                        cur.execute(
                            "SELECT farm_id FROM dim_zones WHERE zone_id = %s;",
                            (resolved_zone_id,),
                        )
                        zone_row = cur.fetchone()
                        if zone_row is None:
                            raise HTTPException(
                                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail={
                                    "code": "DIMENSION_NOT_FOUND",
                                    "message": "Referenced farm/zone dimension missing. Sync /dimensions first.",
                                },
                            )
                        if str(zone_row[0]) != str(resolved_farm_id):
                            raise HTTPException(
                                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                                detail={
                                    "code": "CROSS_FARM_ZONE_MISMATCH",
                                    "message": "Referenced zone does not belong to the specified farm.",
                                },
                            )

                    cur.execute(
                        """
                        INSERT INTO stg_count_updates (
                            farm_id, zone_id, camera_id, frame_id, recorded_at,
                            delta_entry, delta_exit, is_coverage_healthy
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        ON CONFLICT (camera_id, frame_id, recorded_at) DO NOTHING
                        RETURNING staging_id;
                        """,
                        (
                            resolved_farm_id,
                            resolved_zone_id,
                            item.camera_id,
                            item.frame_id,
                            rec_utc,
                            item.delta_entry,
                            item.delta_exit,
                            item.is_coverage_healthy,
                        ),
                    )
                    if cur.fetchone() is None:
                        duplicates += 1
                        continue

                    net = item.delta_entry - item.delta_exit
                    cur.execute(
                        """
                        INSERT INTO fact_bird_activity_hourly (
                            farm_id, zone_id, camera_id, time_bucket,
                            entries, exits, net_change, sample_count,
                            is_coverage_healthy, updated_at
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, 1, %s, CURRENT_TIMESTAMP)
                        ON CONFLICT (farm_id, zone_id, camera_id, time_bucket) DO UPDATE SET
                            entries = fact_bird_activity_hourly.entries + EXCLUDED.entries,
                            exits = fact_bird_activity_hourly.exits + EXCLUDED.exits,
                            net_change = (fact_bird_activity_hourly.entries + EXCLUDED.entries)
                                         - (fact_bird_activity_hourly.exits + EXCLUDED.exits),
                            sample_count = fact_bird_activity_hourly.sample_count + 1,
                            is_coverage_healthy = fact_bird_activity_hourly.is_coverage_healthy AND EXCLUDED.is_coverage_healthy,
                            updated_at = CURRENT_TIMESTAMP;
                        """,
                        (
                            resolved_farm_id,
                            resolved_zone_id,
                            item.camera_id,
                            bucket,
                            item.delta_entry,
                            item.delta_exit,
                            net,
                            item.is_coverage_healthy,
                        ),
                    )
                    accepted += 1
            conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="counts", status="error").inc()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "DIMENSION_NOT_FOUND",
                "message": "Referenced farm/zone dimension missing. Sync /dimensions first.",
            },
        ) from exc

    if accepted:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="counts", status="accepted").inc(accepted)
    if duplicates:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="counts", status="duplicate").inc(duplicates)

    return BatchIngestResponse(accepted=accepted, duplicates=duplicates)


def _normalize_severity(raw: str) -> str:
    sev = (raw or "").strip().upper()
    if sev in {"CRITICAL", "EMERGENCY"}:
        return "critical"
    if sev in {"HIGH", "ERROR"}:
        return "high"
    if sev in {"MEDIUM", "WARNING", "WARN"}:
        return "medium"
    return "low"


def _alert_fingerprint(item: AlertIngestItem) -> str:
    if item.event_fingerprint:
        return item.event_fingerprint
    rec_utc = (
        item.recorded_at.astimezone(timezone.utc)
        if item.recorded_at.tzinfo
        else item.recorded_at.replace(tzinfo=timezone.utc)
    )
    raw = f"{item.farm_id}|{item.zone_id}|{item.severity.upper()}|{rec_utc.isoformat()}"
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


@router.post(
    "/alerts",
    response_model=BatchIngestResponse,
    dependencies=[Depends(verify_internal_service_key)],
)
def ingest_alerts(payload: AlertIngestRequest) -> BatchIngestResponse:
    """Idempotent operational alert rollup ingestion into fact_alerts_hourly."""
    accepted = 0
    duplicates = 0

    try:
        with _connect() as conn:
            with conn.cursor() as cur:
                for item in payload.items:
                    fp = _alert_fingerprint(item)
                    rec_utc = (
                        item.recorded_at.astimezone(timezone.utc)
                        if item.recorded_at.tzinfo
                        else item.recorded_at.replace(tzinfo=timezone.utc)
                    )
                    bucket = _truncate_hour_utc(rec_utc)

                    cur.execute(
                        """
                        INSERT INTO stg_event_dedup_ledger (source_subsystem, event_fingerprint, event_timestamp)
                        VALUES ('NOTIFICATION', %s, %s)
                        ON CONFLICT (source_subsystem, event_fingerprint) DO NOTHING
                        RETURNING event_fingerprint;
                        """,
                        (fp, rec_utc),
                    )
                    if cur.fetchone() is None:
                        duplicates += 1
                        continue

                    sev_key = _normalize_severity(item.severity)
                    c_cnt = 1 if sev_key == "critical" else 0
                    h_cnt = 1 if sev_key == "high" else 0
                    m_cnt = 1 if sev_key == "medium" else 0
                    l_cnt = 1 if sev_key == "low" else 0

                    cur.execute(
                        """
                        INSERT INTO fact_alerts_hourly (
                            farm_id, zone_id, time_bucket,
                            critical_count, high_count, medium_count, low_count, total_count,
                            updated_at
                        )
                        VALUES (%s, %s, %s, %s, %s, %s, %s, 1, CURRENT_TIMESTAMP)
                        ON CONFLICT (farm_id, zone_id, time_bucket) DO UPDATE SET
                            critical_count = fact_alerts_hourly.critical_count + EXCLUDED.critical_count,
                            high_count = fact_alerts_hourly.high_count + EXCLUDED.high_count,
                            medium_count = fact_alerts_hourly.medium_count + EXCLUDED.medium_count,
                            low_count = fact_alerts_hourly.low_count + EXCLUDED.low_count,
                            total_count = fact_alerts_hourly.total_count + 1,
                            updated_at = CURRENT_TIMESTAMP;
                        """,
                        (item.farm_id, item.zone_id, bucket, c_cnt, h_cnt, m_cnt, l_cnt),
                    )
                    accepted += 1
            conn.commit()
    except psycopg.errors.ForeignKeyViolation as exc:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="alerts", status="error").inc()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "DIMENSION_NOT_FOUND",
                "message": "Referenced farm dimension missing. Sync /dimensions first.",
            },
        ) from exc

    if accepted:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="alerts", status="accepted").inc(accepted)
    if duplicates:
        ANALYTICS_INGEST_REQUESTS_TOTAL.labels(stream="alerts", status="duplicate").inc(duplicates)

    return BatchIngestResponse(accepted=accepted, duplicates=duplicates)
