from collections import deque
from datetime import datetime, timedelta, timezone
import json
from typing import Any, Protocol

from app.config import settings
from app.schemas.telemetry import (
    AcceptedTelemetry,
    ActuatorState,
    DeviceRuntimeState,
    TelemetryMetrics,
    TelemetryProvenance,
)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


class TelemetryRepository(Protocol):
    """Abstract protocol for telemetry storage."""

    def save(self, telemetry: AcceptedTelemetry) -> None:
        """Persists an accepted telemetry record."""
        ...

    def get_latest(self, device_id: str) -> AcceptedTelemetry | None:
        """Retrieves the most recent telemetry record for a given device."""
        ...

    def list_by_device(
        self, device_id: str, limit: int = 100
    ) -> list[AcceptedTelemetry]:
        """Lists recent telemetry records for a given device."""
        ...

    def get_latest_by_farm(self, farm_id: str) -> AcceptedTelemetry | None:
        """Retrieves the most recent telemetry record for a given farm."""
        ...

    def list_by_farm(
        self, farm_id: str, limit: int = 100
    ) -> list[AcceptedTelemetry]:
        """Lists recent telemetry records for a given farm."""
        ...


class InMemoryTelemetryRepository:
    """Bounded in-memory TelemetryRepository (Ring Buffer maxlen + TTL) for fallback and tests.

    NOTE: Does NOT replace PostgreSQLTelemetryRepository when `iot_database_url` is configured.
    """

    def __init__(
        self,
        max_records_per_device: int = 2000,
        retention_seconds: int = 86400,
    ):
        self._max_records_per_device = max(1, int(max_records_per_device))
        self._retention_seconds = max(0, int(retention_seconds))
        self._records: dict[str, deque[AcceptedTelemetry]] = {}
        self._device_farms: dict[str, str] = {}

    def _evict_expired(
        self,
        records: deque[AcceptedTelemetry],
        now: datetime | None = None,
    ) -> None:
        if self._retention_seconds <= 0 or not records:
            return
        ref_now = _as_utc(now or datetime.now(timezone.utc))
        cutoff = ref_now - timedelta(seconds=self._retention_seconds)
        while records and _as_utc(records[0].received_at) < cutoff:
            records.popleft()

    def register_device_farm(self, device_id: str, farm_id: str) -> None:
        """Associates a device with a farm for farm-level telemetry queries."""
        self._device_farms[device_id] = farm_id

    def save(self, telemetry: AcceptedTelemetry) -> None:
        device_id = telemetry.device_id
        # Strictly map only explicitly registered devices; never fall back to a hardcoded farm UUID.
        if telemetry.farm_id is None:
            mapped_farm = self._device_farms.get(device_id)
            if mapped_farm is not None:
                object.__setattr__(telemetry, "farm_id", mapped_farm)
        if device_id not in self._records:
            self._records[device_id] = deque(maxlen=self._max_records_per_device)
        records = self._records[device_id]
        records.append(telemetry)
        self._evict_expired(records, now=telemetry.received_at)

    def get_latest(self, device_id: str) -> AcceptedTelemetry | None:
        records = self._records.get(device_id)
        if not records:
            return None
        self._evict_expired(records)
        if not records:
            return None
        return records[-1]

    def list_by_device(
        self, device_id: str, limit: int = 100
    ) -> list[AcceptedTelemetry]:
        records = self._records.get(device_id)
        if not records:
            return []
        self._evict_expired(records)
        return list(reversed(records))[:limit]

    def get_latest_by_farm(self, farm_id: str) -> AcceptedTelemetry | None:
        farm_records = self.list_by_farm(farm_id, limit=1)
        return farm_records[0] if farm_records else None

    def list_by_farm(
        self, farm_id: str, limit: int = 100
    ) -> list[AcceptedTelemetry]:
        matching: list[AcceptedTelemetry] = []
        now = datetime.now(timezone.utc)
        for recs in self._records.values():
            self._evict_expired(recs, now=now)
            for rec in recs:
                effective_farm = rec.farm_id or self._device_farms.get(rec.device_id)
                if effective_farm == farm_id:
                    matching.append(rec)
        matching.sort(key=lambda r: r.received_at, reverse=True)
        return matching[:limit]

    def clear(self) -> None:
        """Clears all in-memory records (useful for test resets)."""
        self._records.clear()
        self._device_farms.clear()


class PostgreSQLTelemetryRepository:
    """Durable PostgreSQL implementation of TelemetryRepository backed by `iot_db`."""

    def __init__(self, database_url: str | None = None) -> None:
        self._database_url = database_url
        self._device_farms: dict[str, str] = {}

    def register_device_farm(self, device_id: str, farm_id: str) -> None:
        """In-process hint only; Management Service remains the authoritative registry."""
        self._device_farms[device_id] = farm_id

    @staticmethod
    def _row_to_domain(row: dict[str, Any]) -> AcceptedTelemetry:
        received_at = row["received_at"]
        if received_at.tzinfo is None:
            received_at = received_at.replace(tzinfo=timezone.utc)
        else:
            received_at = received_at.astimezone(timezone.utc)

        raw_prov = row.get("provenance")
        if isinstance(raw_prov, str):
            raw_prov = json.loads(raw_prov)
        provenance = TelemetryProvenance.model_validate(raw_prov) if raw_prov else None

        return AcceptedTelemetry(
            device_id=row["device_id"],
            farm_id=row.get("farm_id"),
            received_at=received_at,
            metrics=TelemetryMetrics(
                temperature=float(row["temperature"]),
                humidity=float(row["humidity"]),
                co2=float(row["co2"]) if row.get("co2") is not None else None,
                lux=float(row["lux"]) if row.get("lux") is not None else None,
                audioRms=float(row["audio_rms"]) if row.get("audio_rms") is not None else None,
                audioHealthy=row.get("audio_healthy"),
            ),
            actuators=ActuatorState(
                misting=bool(row["actuator_misting"]),
                fan=bool(row["actuator_fan"]),
                heater=bool(row["actuator_heater"]),
                alarm=bool(row["actuator_alarm"]),
            ),
            state=DeviceRuntimeState(
                mode=row["control_mode"],
                networkRssi=int(row["network_rssi"]) if row.get("network_rssi") is not None else None,
                freeHeap=int(row["free_heap"]) if row.get("free_heap") is not None else None,
            ),
            provenance=provenance,
        )

    def save(self, telemetry: AcceptedTelemetry) -> None:
        from psycopg.types.json import Jsonb
        from app.database import get_connection

        effective_farm = telemetry.farm_id or self._device_farms.get(telemetry.device_id)
        if telemetry.farm_id is None and effective_farm is not None:
            object.__setattr__(telemetry, "farm_id", effective_farm)

        received_at = telemetry.received_at
        if received_at.tzinfo is None:
            received_at = received_at.replace(tzinfo=timezone.utc)
        else:
            received_at = received_at.astimezone(timezone.utc)

        prov_json = (
            Jsonb(telemetry.provenance.model_dump(mode="json"))
            if telemetry.provenance is not None
            else None
        )

        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO iot_telemetry_readings (
                        device_id, farm_id,
                        temperature, humidity, co2, lux, audio_rms, audio_healthy,
                        actuator_misting, actuator_fan, actuator_heater, actuator_alarm,
                        control_mode, network_rssi, free_heap, provenance, received_at
                    ) VALUES (
                        %s, %s,
                        %s, %s, %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s, %s, %s
                    )
                    ON CONFLICT (device_id, received_at) DO NOTHING
                    """,
                    (
                        telemetry.device_id,
                        effective_farm,
                        telemetry.metrics.temperature,
                        telemetry.metrics.humidity,
                        telemetry.metrics.co2,
                        telemetry.metrics.lux,
                        telemetry.metrics.audioRms,
                        telemetry.metrics.audioHealthy,
                        telemetry.actuators.misting,
                        telemetry.actuators.fan,
                        telemetry.actuators.heater,
                        telemetry.actuators.alarm,
                        telemetry.state.mode,
                        telemetry.state.networkRssi,
                        telemetry.state.freeHeap,
                        prov_json,
                        received_at,
                    ),
                )
            conn.commit()

    def get_latest(self, device_id: str) -> AcceptedTelemetry | None:
        rows = self.list_by_device(device_id, limit=1)
        return rows[0] if rows else None

    def list_by_device(
        self, device_id: str, limit: int = 100
    ) -> list[AcceptedTelemetry]:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        device_id, farm_id,
                        temperature, humidity, co2, lux, audio_rms, audio_healthy,
                        actuator_misting, actuator_fan, actuator_heater, actuator_alarm,
                        control_mode, network_rssi, free_heap, provenance, received_at
                    FROM iot_telemetry_readings
                    WHERE device_id = %s
                    ORDER BY received_at DESC, created_at DESC
                    LIMIT %s
                    """,
                    (device_id, limit),
                )
                rows = cur.fetchall()
        return [self._row_to_domain(r) for r in rows]

    def get_latest_by_farm(self, farm_id: str) -> AcceptedTelemetry | None:
        rows = self.list_by_farm(farm_id, limit=1)
        return rows[0] if rows else None

    def list_by_farm(
        self, farm_id: str, limit: int = 100
    ) -> list[AcceptedTelemetry]:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        device_id, farm_id,
                        temperature, humidity, co2, lux, audio_rms, audio_healthy,
                        actuator_misting, actuator_fan, actuator_heater, actuator_alarm,
                        control_mode, network_rssi, free_heap, provenance, received_at
                    FROM iot_telemetry_readings
                    WHERE farm_id = %s
                    ORDER BY received_at DESC, created_at DESC
                    LIMIT %s
                    """,
                    (farm_id, limit),
                )
                rows = cur.fetchall()
        return [self._row_to_domain(r) for r in rows]

    def clear(self) -> None:
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM iot_telemetry_readings")
            conn.commit()
        self._device_farms.clear()


def create_telemetry_repository(
    database_url: str | None = None,
) -> TelemetryRepository:
    """Select PostgreSQLTelemetryRepository whenever iot_database_url is configured."""
    effective_url = settings.iot_database_url if database_url is None else database_url
    if effective_url:
        return PostgreSQLTelemetryRepository(database_url=effective_url)
    return InMemoryTelemetryRepository(
        max_records_per_device=settings.telemetry_max_records_per_device,
        retention_seconds=settings.telemetry_retention_seconds,
    )


default_telemetry_repository: TelemetryRepository = create_telemetry_repository()
