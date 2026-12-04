from collections import deque
from datetime import datetime, timedelta, timezone
from typing import Protocol

from app.config import settings
from app.schemas.telemetry import AcceptedTelemetry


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
    """Bounded in-memory TelemetryRepository with per-device Ring Buffer (maxlen) and TTL eviction."""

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


default_telemetry_repository = InMemoryTelemetryRepository(
    max_records_per_device=settings.telemetry_max_records_per_device,
    retention_seconds=settings.telemetry_retention_seconds,
)
