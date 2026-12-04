from datetime import datetime, timezone
from typing import Any, Protocol

from app.config import settings
from app.schemas.presence import DevicePresence


class DevicePresenceRepository(Protocol):
    """Abstract protocol for runtime device presence storage."""

    def get(self, device_id: str) -> DevicePresence | None:
        """Retrieves presence record for a device by its ID."""
        ...

    def save(self, presence: DevicePresence) -> None:
        """Saves or updates a device presence record."""
        ...

    def list_all(self) -> list[DevicePresence]:
        """Lists all tracked device presence records."""
        ...

    def clear(self) -> None:
        """Clears all presence records (useful for test isolation)."""
        ...


class InMemoryDevicePresenceRepository:
    """In-memory implementation of DevicePresenceRepository for CP4 prototype and tests."""

    def __init__(self):
        self._devices: dict[str, DevicePresence] = {}

    def get(self, device_id: str) -> DevicePresence | None:
        return self._devices.get(device_id)

    def save(self, presence: DevicePresence) -> None:
        self._devices[presence.device_id] = presence

    def list_all(self) -> list[DevicePresence]:
        return list(self._devices.values())

    def clear(self) -> None:
        self._devices.clear()


def _ensure_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class PostgreSQLDevicePresenceRepository:
    """Durable PostgreSQL implementation of DevicePresenceRepository backed by `iot_db`."""

    def __init__(self, database_url: str | None = None) -> None:
        self._database_url = database_url

    @staticmethod
    def _row_to_domain(row: dict[str, Any]) -> DevicePresence:
        return DevicePresence(
            device_id=row["device_id"],
            status=row["status"],
            last_seen=_ensure_utc(row.get("last_seen")),
            last_heartbeat_at=_ensure_utc(row.get("last_heartbeat_at")),
            last_status_at=_ensure_utc(row.get("last_status_at")),
            uptime=int(row["uptime_seconds"]) if row.get("uptime_seconds") is not None else None,
            ip=row.get("ip_address"),
            free_heap=int(row["free_heap"]) if row.get("free_heap") is not None else None,
            mock_mode=row.get("mock_mode"),
        )

    def get(self, device_id: str) -> DevicePresence | None:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        device_id, status, last_seen, last_heartbeat_at,
                        last_status_at, uptime_seconds, ip_address, free_heap, mock_mode
                    FROM iot_device_presence
                    WHERE device_id = %s
                    """,
                    (device_id,),
                )
                row = cur.fetchone()
        return self._row_to_domain(row) if row is not None else None

    def save(self, presence: DevicePresence) -> None:
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO iot_device_presence (
                        device_id, status, last_seen, last_heartbeat_at,
                        last_status_at, uptime_seconds, ip_address, free_heap, mock_mode,
                        updated_at
                    ) VALUES (
                        %s, %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        NOW()
                    )
                    ON CONFLICT (device_id) DO UPDATE SET
                        status = EXCLUDED.status,
                        last_seen = EXCLUDED.last_seen,
                        last_heartbeat_at = EXCLUDED.last_heartbeat_at,
                        last_status_at = EXCLUDED.last_status_at,
                        uptime_seconds = EXCLUDED.uptime_seconds,
                        ip_address = EXCLUDED.ip_address,
                        free_heap = EXCLUDED.free_heap,
                        mock_mode = EXCLUDED.mock_mode,
                        updated_at = NOW()
                    """,
                    (
                        presence.device_id,
                        presence.status,
                        _ensure_utc(presence.last_seen),
                        _ensure_utc(presence.last_heartbeat_at),
                        _ensure_utc(presence.last_status_at),
                        presence.uptime,
                        presence.ip,
                        presence.free_heap,
                        presence.mock_mode,
                    ),
                )
            conn.commit()

    def list_all(self) -> list[DevicePresence]:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        device_id, status, last_seen, last_heartbeat_at,
                        last_status_at, uptime_seconds, ip_address, free_heap, mock_mode
                    FROM iot_device_presence
                    ORDER BY device_id ASC
                    """
                )
                rows = cur.fetchall()
        return [self._row_to_domain(r) for r in rows]

    def clear(self) -> None:
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM iot_device_presence")
            conn.commit()


default_presence_repository: DevicePresenceRepository = (
    PostgreSQLDevicePresenceRepository()
    if settings.iot_database_url
    else InMemoryDevicePresenceRepository()
)
