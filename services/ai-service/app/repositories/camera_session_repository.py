"""Repository abstractions and PostgreSQL implementation for durable AI camera session metadata."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
import threading
from typing import Any, List, Optional, Protocol
import uuid

from psycopg.rows import dict_row

from app.config import settings
from app.database import get_connection

DEMO_SOURCE_MODES = frozenset({"DEMO_VIDEO", "SAMPLE_15S"})
VALID_SOURCE_MODES = frozenset(
    {"CONFIGURED", "LAN_CAMERA", "LOCAL_CAMERA", "UPLOADED_VIDEO", "DEMO_VIDEO", "SAMPLE_15S"}
)
VALID_SESSION_STATUSES = frozenset(
    {"STARTING", "RUNNING", "COMPLETED", "STOPPED", "ERROR", "INTERRUPTED"}
)


def is_demo_source_mode(source_mode: Optional[str]) -> bool:
    return (source_mode or "").strip().upper() in DEMO_SOURCE_MODES


def normalize_source_mode(source_mode: Optional[str]) -> str:
    candidate = (source_mode or "CONFIGURED").strip().upper()
    return candidate if candidate in VALID_SOURCE_MODES else "CONFIGURED"


def _ensure_utc(value: Optional[datetime]) -> Optional[datetime]:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


@dataclass(frozen=True)
class CameraSessionRecord:
    session_id: str
    camera_id: str
    farm_id: Optional[str]
    zone_id: Optional[str]
    source_mode: str
    is_demo: bool
    model_version: str
    tracker_type: str
    status: str
    processed_frames: int
    started_at: datetime
    ended_at: Optional[datetime] = None
    last_error: Optional[str] = None


class CameraSessionRepository(Protocol):
    """Abstract protocol for durable AI camera session lifecycle metadata."""

    def create_session(
        self,
        camera_id: str,
        source_mode: str = "CONFIGURED",
        farm_id: Optional[str] = None,
        zone_id: Optional[str] = None,
        model_version: str = "yolo26n-best",
        tracker_type: str = "bytetrack",
        status: str = "STARTING",
        session_id: Optional[str] = None,
    ) -> CameraSessionRecord:
        ...

    def update_session(
        self,
        session_id: str,
        status: Optional[str] = None,
        processed_frames: Optional[int] = None,
        ended_at: Optional[datetime] = None,
        last_error: Optional[str] = None,
    ) -> Optional[CameraSessionRecord]:
        ...

    def end_session(
        self,
        session_id: str,
        status: str = "STOPPED",
        processed_frames: Optional[int] = None,
        last_error: Optional[str] = None,
        ended_at: Optional[datetime] = None,
    ) -> Optional[CameraSessionRecord]:
        ...

    def mark_interrupted_on_startup(self, reason: str = "Service restarted") -> int:
        ...

    def get(self, session_id: str) -> Optional[CameraSessionRecord]:
        ...

    def get_latest_by_camera(self, camera_id: str) -> Optional[CameraSessionRecord]:
        ...

    def list_by_camera(self, camera_id: str, limit: int = 50) -> List[CameraSessionRecord]:
        ...

    def clear(self) -> None:
        ...


class InMemoryCameraSessionRepository:
    """Thread-safe in-memory implementation of CameraSessionRepository for unit tests."""

    def __init__(self) -> None:
        self._sessions: dict[str, CameraSessionRecord] = {}
        self._lock = threading.RLock()

    def create_session(
        self,
        camera_id: str,
        source_mode: str = "CONFIGURED",
        farm_id: Optional[str] = None,
        zone_id: Optional[str] = None,
        model_version: str = "yolo26n-best",
        tracker_type: str = "bytetrack",
        status: str = "STARTING",
        session_id: Optional[str] = None,
    ) -> CameraSessionRecord:
        sid = session_id or str(uuid.uuid4())
        mode = normalize_source_mode(source_mode)
        st = status if status in VALID_SESSION_STATUSES else "STARTING"
        record = CameraSessionRecord(
            session_id=sid,
            camera_id=camera_id,
            farm_id=farm_id,
            zone_id=zone_id,
            source_mode=mode,
            is_demo=is_demo_source_mode(mode),
            model_version=model_version,
            tracker_type=tracker_type,
            status=st,
            processed_frames=0,
            started_at=datetime.now(timezone.utc),
        )
        with self._lock:
            self._sessions[sid] = record
        return record

    def update_session(
        self,
        session_id: str,
        status: Optional[str] = None,
        processed_frames: Optional[int] = None,
        ended_at: Optional[datetime] = None,
        last_error: Optional[str] = None,
    ) -> Optional[CameraSessionRecord]:
        with self._lock:
            cur = self._sessions.get(session_id)
            if cur is None:
                return None
            updated = CameraSessionRecord(
                session_id=cur.session_id,
                camera_id=cur.camera_id,
                farm_id=cur.farm_id,
                zone_id=cur.zone_id,
                source_mode=cur.source_mode,
                is_demo=cur.is_demo,
                model_version=cur.model_version,
                tracker_type=cur.tracker_type,
                status=status if (status and status in VALID_SESSION_STATUSES) else cur.status,
                processed_frames=(
                    max(0, int(processed_frames))
                    if processed_frames is not None
                    else cur.processed_frames
                ),
                started_at=cur.started_at,
                ended_at=_ensure_utc(ended_at) if ended_at is not None else cur.ended_at,
                last_error=last_error if last_error is not None else cur.last_error,
            )
            self._sessions[session_id] = updated
            return updated

    def end_session(
        self,
        session_id: str,
        status: str = "STOPPED",
        processed_frames: Optional[int] = None,
        last_error: Optional[str] = None,
        ended_at: Optional[datetime] = None,
    ) -> Optional[CameraSessionRecord]:
        return self.update_session(
            session_id=session_id,
            status=status,
            processed_frames=processed_frames,
            ended_at=ended_at or datetime.now(timezone.utc),
            last_error=last_error,
        )

    def mark_interrupted_on_startup(self, reason: str = "Service restarted") -> int:
        now = datetime.now(timezone.utc)
        count = 0
        with self._lock:
            for sid, rec in list(self._sessions.items()):
                if rec.status in ("STARTING", "RUNNING"):
                    self._sessions[sid] = CameraSessionRecord(
                        session_id=rec.session_id,
                        camera_id=rec.camera_id,
                        farm_id=rec.farm_id,
                        zone_id=rec.zone_id,
                        source_mode=rec.source_mode,
                        is_demo=rec.is_demo,
                        model_version=rec.model_version,
                        tracker_type=rec.tracker_type,
                        status="INTERRUPTED",
                        processed_frames=rec.processed_frames,
                        started_at=rec.started_at,
                        ended_at=now,
                        last_error=reason,
                    )
                    count += 1
        return count

    def get(self, session_id: str) -> Optional[CameraSessionRecord]:
        with self._lock:
            return self._sessions.get(session_id)

    def get_latest_by_camera(self, camera_id: str) -> Optional[CameraSessionRecord]:
        rows = self.list_by_camera(camera_id, limit=1)
        return rows[0] if rows else None

    def list_by_camera(self, camera_id: str, limit: int = 50) -> List[CameraSessionRecord]:
        with self._lock:
            items = [r for r in self._sessions.values() if r.camera_id == camera_id]
        items.sort(key=lambda r: r.started_at, reverse=True)
        return items[:limit]

    def clear(self) -> None:
        with self._lock:
            self._sessions.clear()


class PostgreSQLCameraSessionRepository:
    """Durable PostgreSQL repository for AI camera session metadata in `ai_db.ai_camera_sessions`."""

    def __init__(self, database_url: Optional[str] = None) -> None:
        self._database_url = database_url

    @staticmethod
    def _row_to_domain(row: dict[str, Any]) -> CameraSessionRecord:
        return CameraSessionRecord(
            session_id=str(row["session_id"]),
            camera_id=row["camera_id"],
            farm_id=row.get("farm_id"),
            zone_id=row.get("zone_id"),
            source_mode=row["source_mode"],
            is_demo=bool(row["is_demo"]),
            model_version=row["model_version"],
            tracker_type=row["tracker_type"],
            status=row["status"],
            processed_frames=int(row["processed_frames"]),
            started_at=_ensure_utc(row["started_at"]),  # type: ignore[arg-type]
            ended_at=_ensure_utc(row.get("ended_at")),
            last_error=row.get("last_error"),
        )

    def create_session(
        self,
        camera_id: str,
        source_mode: str = "CONFIGURED",
        farm_id: Optional[str] = None,
        zone_id: Optional[str] = None,
        model_version: str = "yolo26n-best",
        tracker_type: str = "bytetrack",
        status: str = "STARTING",
        session_id: Optional[str] = None,
    ) -> CameraSessionRecord:
        sid = session_id or str(uuid.uuid4())
        mode = normalize_source_mode(source_mode)
        st = status if status in VALID_SESSION_STATUSES else "STARTING"
        demo = is_demo_source_mode(mode)
        now = datetime.now(timezone.utc)

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    INSERT INTO ai_camera_sessions (
                        session_id, camera_id, farm_id, zone_id,
                        source_mode, is_demo, model_version, tracker_type,
                        status, processed_frames, started_at
                    ) VALUES (
                        %s, %s, %s, %s,
                        %s, %s, %s, %s,
                        %s, 0, %s
                    )
                    RETURNING
                        session_id, camera_id, farm_id, zone_id,
                        source_mode, is_demo, model_version, tracker_type,
                        status, processed_frames, started_at, ended_at, last_error
                    """,
                    (
                        sid,
                        camera_id,
                        farm_id,
                        zone_id,
                        mode,
                        demo,
                        model_version,
                        tracker_type,
                        st,
                        now,
                    ),
                )
                row = cur.fetchone()
            conn.commit()
        return self._row_to_domain(row)

    def update_session(
        self,
        session_id: str,
        status: Optional[str] = None,
        processed_frames: Optional[int] = None,
        ended_at: Optional[datetime] = None,
        last_error: Optional[str] = None,
    ) -> Optional[CameraSessionRecord]:
        clauses: list[str] = ["updated_at = NOW()"]
        params: list[Any] = []
        if status is not None and status in VALID_SESSION_STATUSES:
            clauses.append("status = %s")
            params.append(status)
        if processed_frames is not None:
            clauses.append("processed_frames = %s")
            params.append(max(0, int(processed_frames)))
        if ended_at is not None:
            clauses.append("ended_at = %s")
            params.append(_ensure_utc(ended_at))
        if last_error is not None:
            clauses.append("last_error = %s")
            params.append(last_error)
        params.append(session_id)

        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    f"""
                    UPDATE ai_camera_sessions
                    SET {", ".join(clauses)}
                    WHERE session_id = %s
                    RETURNING
                        session_id, camera_id, farm_id, zone_id,
                        source_mode, is_demo, model_version, tracker_type,
                        status, processed_frames, started_at, ended_at, last_error
                    """,
                    tuple(params),
                )
                row = cur.fetchone()
            conn.commit()
        return self._row_to_domain(row) if row is not None else None

    def end_session(
        self,
        session_id: str,
        status: str = "STOPPED",
        processed_frames: Optional[int] = None,
        last_error: Optional[str] = None,
        ended_at: Optional[datetime] = None,
    ) -> Optional[CameraSessionRecord]:
        return self.update_session(
            session_id=session_id,
            status=status,
            processed_frames=processed_frames,
            ended_at=ended_at or datetime.now(timezone.utc),
            last_error=last_error,
        )

    def mark_interrupted_on_startup(self, reason: str = "Service restarted") -> int:
        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    UPDATE ai_camera_sessions
                    SET status = 'INTERRUPTED',
                        ended_at = COALESCE(ended_at, NOW()),
                        last_error = COALESCE(last_error, %s),
                        updated_at = NOW()
                    WHERE status IN ('STARTING', 'RUNNING')
                    """,
                    (reason,),
                )
                updated_count = cur.rowcount or 0
            conn.commit()
        return int(updated_count)

    def get(self, session_id: str) -> Optional[CameraSessionRecord]:
        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        session_id, camera_id, farm_id, zone_id,
                        source_mode, is_demo, model_version, tracker_type,
                        status, processed_frames, started_at, ended_at, last_error
                    FROM ai_camera_sessions
                    WHERE session_id = %s
                    """,
                    (session_id,),
                )
                row = cur.fetchone()
        return self._row_to_domain(row) if row is not None else None

    def get_latest_by_camera(self, camera_id: str) -> Optional[CameraSessionRecord]:
        rows = self.list_by_camera(camera_id, limit=1)
        return rows[0] if rows else None

    def list_by_camera(self, camera_id: str, limit: int = 50) -> List[CameraSessionRecord]:
        with get_connection(self._database_url) as conn:
            with conn.cursor(row_factory=dict_row) as cur:
                cur.execute(
                    """
                    SELECT
                        session_id, camera_id, farm_id, zone_id,
                        source_mode, is_demo, model_version, tracker_type,
                        status, processed_frames, started_at, ended_at, last_error
                    FROM ai_camera_sessions
                    WHERE camera_id = %s
                    ORDER BY started_at DESC
                    LIMIT %s
                    """,
                    (camera_id, limit),
                )
                rows = cur.fetchall()
        return [self._row_to_domain(r) for r in rows]

    def clear(self) -> None:
        with get_connection(self._database_url) as conn:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM ai_camera_sessions")
            conn.commit()


default_camera_session_repository: CameraSessionRepository = (
    PostgreSQLCameraSessionRepository()
    if settings.ai_database_url
    else InMemoryCameraSessionRepository()
)

__all__ = [
    "CameraSessionRecord",
    "CameraSessionRepository",
    "DEMO_SOURCE_MODES",
    "InMemoryCameraSessionRepository",
    "PostgreSQLCameraSessionRepository",
    "default_camera_session_repository",
    "is_demo_source_mode",
    "normalize_source_mode",
]
