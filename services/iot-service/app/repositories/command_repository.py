from datetime import datetime, timezone
import json
import threading
from typing import Any, Iterable, Protocol

from app.config import settings
from app.schemas.command import ACTIVE_COMMAND_STATUSES, DeviceCommand


class CommandRepository(Protocol):
    """Abstract protocol for runtime command tracking."""

    def save(self, command: DeviceCommand) -> None:
        """Persists a new command record."""
        ...

    def get(self, command_id: str) -> DeviceCommand | None:
        """Retrieves a command record by its commandId."""
        ...

    def update(self, command: DeviceCommand) -> None:
        """Updates an existing command record."""
        ...

    def list_by_device(
        self, device_id: str, limit: int = 100
    ) -> list[DeviceCommand]:
        """Lists recent command records for a device, newest first."""
        ...

    def list_all(self) -> list[DeviceCommand]:
        """Lists all tracked command records."""
        ...

    def clear(self) -> None:
        """Clears all command records (useful for test isolation)."""
        ...


class InMemoryCommandRepository:
    """In-memory implementation of CommandRepository for CP4 prototyping and tests.

    INT01-R1: all mutations are serialized by a re-entrant lock and expose an atomic
    ``compare_and_update`` so the MQTT ACK thread and the asyncio TIMEOUT sweeper can
    never overwrite each other's terminal transition (e.g. TIMEOUT -> SUCCESS).

    LIMITATION (documented): records live in process memory only. Restarting the IoT
    Service drops every tracked command; a later ACK for a dropped command is rejected
    as "Unknown commandId" and never becomes SUCCESS.
    """

    def __init__(self):
        self._commands: dict[str, DeviceCommand] = {}
        self._lock = threading.RLock()

    def save(self, command: DeviceCommand) -> None:
        with self._lock:
            self._commands[command.command_id] = command

    def get(self, command_id: str) -> DeviceCommand | None:
        with self._lock:
            return self._commands.get(command_id)

    def update(self, command: DeviceCommand) -> None:
        with self._lock:
            self._commands[command.command_id] = command

    def compare_and_update(
        self,
        command_id: str,
        expected_statuses: Iterable[str],
        updates: dict[str, Any],
    ) -> DeviceCommand | None:
        """Atomically applies ``updates`` only if the current status is in ``expected_statuses``.

        Returns the updated record, or None when the record is missing or its status changed.
        """
        expected = tuple(expected_statuses)
        with self._lock:
            current = self._commands.get(command_id)
            if current is None or current.status not in expected:
                return None
            updated = current.model_copy(update=updates)
            self._commands[command_id] = updated
            return updated

    def list_by_device(
        self, device_id: str, limit: int = 100
    ) -> list[DeviceCommand]:
        with self._lock:
            cmds = [
                cmd for cmd in self._commands.values() if cmd.device_id == device_id
            ]
        cmds.sort(key=lambda c: c.created_at, reverse=True)
        return cmds[:limit]

    def list_all(self) -> list[DeviceCommand]:
        with self._lock:
            return list(self._commands.values())

    def clear(self) -> None:
        with self._lock:
            self._commands.clear()

    def list_active_commands(self) -> list[DeviceCommand]:
        with self._lock:
            return [
                cmd for cmd in self._commands.values()
                if cmd.status in ACTIVE_COMMAND_STATUSES
            ]


_ALLOWED_COMMAND_UPDATE_COLUMNS = frozenset(
    {
        "status",
        "published_at",
        "expires_at",
        "acknowledged_at",
        "ack_status",
        "ack_message",
        "ack_mode",
        "late_ack_status",
        "late_ack_at",
        "late_ack_message",
    }
)


def _ensure_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class PostgreSQLCommandRepository:
    """Durable PostgreSQL implementation of CommandRepository backed by `iot_db`.

    Uses a single atomic `UPDATE ... WHERE command_id = %s AND status = ANY(%s) RETURNING *`
    so the MQTT ACK thread and asyncio TIMEOUT sweeper can never overwrite each other's
    terminal state transition.
    """

    def __init__(self, database_url: str | None = None) -> None:
        self._database_url = database_url

    @staticmethod
    def _row_to_domain(row: dict[str, Any]) -> DeviceCommand:
        raw_payload = row.get("payload")
        if isinstance(raw_payload, str):
            raw_payload = json.loads(raw_payload)
        return DeviceCommand(
            command_id=str(row["command_id"]),
            device_id=row["device_id"],
            action=row["action"],
            payload=raw_payload if isinstance(raw_payload, dict) else {},
            status=row["status"],
            created_at=_ensure_utc(row["created_at"]),
            published_at=_ensure_utc(row.get("published_at")),
            expires_at=_ensure_utc(row.get("expires_at")),
            acknowledged_at=_ensure_utc(row.get("acknowledged_at")),
            ack_status=row.get("ack_status"),
            ack_message=row.get("ack_message"),
            ack_mode=row.get("ack_mode"),
            late_ack_status=row.get("late_ack_status"),
            late_ack_at=_ensure_utc(row.get("late_ack_at")),
            late_ack_message=row.get("late_ack_message"),
        )

    def save(self, command: DeviceCommand) -> None:
        from psycopg.types.json import Jsonb
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO iot_device_commands (
                        command_id, device_id, action, payload, status,
                        created_at, published_at, expires_at,
                        acknowledged_at, ack_status, ack_message, ack_mode,
                        late_ack_status, late_ack_at, late_ack_message
                    ) VALUES (
                        %s, %s, %s, %s, %s,
                        %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, %s, %s
                    )
                    ON CONFLICT (command_id) DO NOTHING
                    """,
                    (
                        command.command_id,
                        command.device_id,
                        command.action,
                        Jsonb(command.payload),
                        command.status,
                        _ensure_utc(command.created_at),
                        _ensure_utc(command.published_at),
                        _ensure_utc(command.expires_at),
                        _ensure_utc(command.acknowledged_at),
                        command.ack_status,
                        command.ack_message,
                        command.ack_mode,
                        command.late_ack_status,
                        _ensure_utc(command.late_ack_at),
                        command.late_ack_message,
                    ),
                )
            conn.commit()

    def get(self, command_id: str) -> DeviceCommand | None:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        command_id, device_id, action, payload, status,
                        created_at, published_at, expires_at,
                        acknowledged_at, ack_status, ack_message, ack_mode,
                        late_ack_status, late_ack_at, late_ack_message
                    FROM iot_device_commands
                    WHERE command_id = %s
                    """,
                    (command_id,),
                )
                row = cur.fetchone()
        return self._row_to_domain(row) if row is not None else None

    def update(self, command: DeviceCommand) -> None:
        from psycopg.types.json import Jsonb
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE iot_device_commands
                    SET payload = %s,
                        status = %s,
                        published_at = %s,
                        expires_at = %s,
                        acknowledged_at = %s,
                        ack_status = %s,
                        ack_message = %s,
                        ack_mode = %s,
                        late_ack_status = %s,
                        late_ack_at = %s,
                        late_ack_message = %s,
                        updated_at = NOW()
                    WHERE command_id = %s
                    """,
                    (
                        Jsonb(command.payload),
                        command.status,
                        _ensure_utc(command.published_at),
                        _ensure_utc(command.expires_at),
                        _ensure_utc(command.acknowledged_at),
                        command.ack_status,
                        command.ack_message,
                        command.ack_mode,
                        command.late_ack_status,
                        _ensure_utc(command.late_ack_at),
                        command.late_ack_message,
                        command.command_id,
                    ),
                )
            conn.commit()

    def compare_and_update(
        self,
        command_id: str,
        expected_statuses: Iterable[str],
        updates: dict[str, Any],
    ) -> DeviceCommand | None:
        from psycopg.rows import dict_row
        from app.database import get_connection

        expected = list(expected_statuses)
        if not expected or not updates:
            return None

        set_clauses: list[str] = []
        params: list[Any] = []
        for col, val in updates.items():
            if col not in _ALLOWED_COMMAND_UPDATE_COLUMNS:
                raise ValueError(f"Unsupported command update column: {col}")
            set_clauses.append(f"{col} = %s")
            params.append(_ensure_utc(val) if isinstance(val, datetime) else val)
        set_clauses.append("updated_at = NOW()")
        params.extend([command_id, expected])

        sql = f"""
            UPDATE iot_device_commands
            SET {", ".join(set_clauses)}
            WHERE command_id = %s
              AND status = ANY(%s)
            RETURNING
                command_id, device_id, action, payload, status,
                created_at, published_at, expires_at,
                acknowledged_at, ack_status, ack_message, ack_mode,
                late_ack_status, late_ack_at, late_ack_message
        """
        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(sql, tuple(params))
                row = cur.fetchone()
            conn.commit()
        return self._row_to_domain(row) if row is not None else None

    def list_by_device(
        self, device_id: str, limit: int = 100
    ) -> list[DeviceCommand]:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        command_id, device_id, action, payload, status,
                        created_at, published_at, expires_at,
                        acknowledged_at, ack_status, ack_message, ack_mode,
                        late_ack_status, late_ack_at, late_ack_message
                    FROM iot_device_commands
                    WHERE device_id = %s
                    ORDER BY created_at DESC
                    LIMIT %s
                    """,
                    (device_id, limit),
                )
                rows = cur.fetchall()
        return [self._row_to_domain(r) for r in rows]

    def list_active_commands(self) -> list[DeviceCommand]:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        command_id, device_id, action, payload, status,
                        created_at, published_at, expires_at,
                        acknowledged_at, ack_status, ack_message, ack_mode,
                        late_ack_status, late_ack_at, late_ack_message
                    FROM iot_device_commands
                    WHERE status IN ('PENDING', 'PUBLISHED')
                    ORDER BY created_at ASC
                    """
                )
                rows = cur.fetchall()
        return [self._row_to_domain(r) for r in rows]

    def list_all(self) -> list[DeviceCommand]:
        from psycopg.rows import dict_row
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        command_id, device_id, action, payload, status,
                        created_at, published_at, expires_at,
                        acknowledged_at, ack_status, ack_message, ack_mode,
                        late_ack_status, late_ack_at, late_ack_message
                    FROM iot_device_commands
                    ORDER BY created_at DESC
                    """
                )
                rows = cur.fetchall()
        return [self._row_to_domain(r) for r in rows]

    def clear(self) -> None:
        from app.database import get_connection

        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM iot_device_commands")
            conn.commit()


def compare_and_update(
    repository: Any,
    command_id: str,
    expected_statuses: Iterable[str],
    updates: dict[str, Any],
) -> DeviceCommand | None:
    """Repository-agnostic compare-and-update (falls back to read-check-write for custom repos)."""
    if hasattr(repository, "compare_and_update"):
        return repository.compare_and_update(command_id, expected_statuses, updates)
    current = repository.get(command_id)
    if current is None or current.status not in tuple(expected_statuses):
        return None
    updated = current.model_copy(update=updates)
    repository.update(updated)
    return updated


default_command_repository: CommandRepository = (
    PostgreSQLCommandRepository()
    if settings.iot_database_url
    else InMemoryCommandRepository()
)
