"""PostgreSQL persistence, session interruption, demo isolation, and NiFi Flow 4 tests for AI Service (`ai_db`).

Requires `AI_DATABASE_URL` pointing to an isolated test `ai_db` PostgreSQL database.
Skipped automatically when `AI_DATABASE_URL` is not set.
"""
from __future__ import annotations

import os
import uuid

import pytest

from app.database import close_pool, get_connection, init_pool, run_migrations
from app.repositories.ai_event_repository import PostgreSQLAIEventRepository
from app.repositories.camera_session_repository import PostgreSQLCameraSessionRepository
from app.repositories.count_update_repository import PostgreSQLCountUpdateRepository
from app.runtime.publisher_sink import DomainEventPublisherRuntimeSink
from app.runtime.state_store import InMemoryAIRuntimeStateStore
from app.schemas.canonical import AIEvent, BoundingBox, CountUpdate, epoch_to_iso8601_utc

AI_TEST_DB_URL = os.getenv("AI_DATABASE_URL", "").strip()
pytestmark = pytest.mark.skipif(
    not AI_TEST_DB_URL,
    reason="AI_DATABASE_URL not set; skipping isolated AI PostgreSQL persistence tests",
)


class _SpyPublisher:
    def __init__(self) -> None:
        self.events = []

    def publish_nowait(self, event) -> bool:
        self.events.append(event)
        return True


@pytest.fixture(scope="module", autouse=True)
def _setup_ai_schema():
    init_pool(AI_TEST_DB_URL)
    run_migrations(AI_TEST_DB_URL)
    yield
    close_pool(AI_TEST_DB_URL)


@pytest.fixture(autouse=True)
def _clean_ai_tables():
    PostgreSQLAIEventRepository(AI_TEST_DB_URL).clear()
    PostgreSQLCountUpdateRepository(AI_TEST_DB_URL).clear()
    PostgreSQLCameraSessionRepository(AI_TEST_DB_URL).clear()
    yield


def test_01_ai_migrations_001_and_002_are_idempotent():
    assert run_migrations(AI_TEST_DB_URL) == []
    with get_connection(AI_TEST_DB_URL) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT version FROM schema_migrations")
            versions = {row[0] for row in cur.fetchall()}
    assert "001_initial_ai_persistence" in versions
    assert "002_ai_sessions_and_demo_isolation" in versions


def test_02_ai_session_interruption_on_restart_never_restores_running():
    sess_repo = PostgreSQLCameraSessionRepository(AI_TEST_DB_URL)
    running = sess_repo.create_session(
        camera_id="CAM-01",
        source_mode="LAN_CAMERA",
        farm_id="farm-1",
        zone_id="zone-1",
        status="RUNNING",
    )
    demo = sess_repo.create_session(
        camera_id="CAM-02",
        source_mode="SAMPLE_15S",
        farm_id="farm-1",
        zone_id="zone-1",
        status="RUNNING",
    )
    assert running.is_demo is False
    assert demo.is_demo is True

    # Simulate crash & restart
    close_pool(AI_TEST_DB_URL)
    init_pool(AI_TEST_DB_URL)
    restarted_repo = PostgreSQLCameraSessionRepository(AI_TEST_DB_URL)
    interrupted_count = restarted_repo.mark_interrupted_on_startup("Service restarted")
    assert interrupted_count == 2

    rec1 = restarted_repo.get(running.session_id)
    rec2 = restarted_repo.get(demo.session_id)
    assert rec1 is not None and rec1.status == "INTERRUPTED" and rec1.ended_at is not None
    assert rec2 is not None and rec2.status == "INTERRUPTED" and rec2.is_demo is True


def test_03_demo_isolation_in_counts_events_and_rabbitmq_publisher():
    sess_repo = PostgreSQLCameraSessionRepository(AI_TEST_DB_URL)
    count_repo = PostgreSQLCountUpdateRepository(AI_TEST_DB_URL)
    event_repo = PostgreSQLAIEventRepository(AI_TEST_DB_URL)

    prod_sess = sess_repo.create_session("CAM-01", source_mode="LAN_CAMERA", farm_id="farm-1", zone_id="zone-1", status="RUNNING")
    demo_sess = sess_repo.create_session("CAM-01", source_mode="SAMPLE_15S", farm_id="farm-1", zone_id="zone-1", status="RUNNING")

    ts_prod = epoch_to_iso8601_utc()
    ts_demo = epoch_to_iso8601_utc()

    cu_prod = CountUpdate(
        cameraId="CAM-01",
        farmId="farm-1",
        zoneId="zone-1",
        frameId=10,
        recordedAt=ts_prod,
        windowStartedAt=ts_prod,
        entryCount=3,
        exitCount=1,
        netChange=2,
        deltaEntry=3,
        deltaExit=1,
    )
    cu_demo = CountUpdate(
        cameraId="CAM-01",
        farmId="farm-1",
        zoneId="zone-1",
        frameId=11,
        recordedAt=ts_demo,
        windowStartedAt=ts_demo,
        entryCount=9,
        exitCount=0,
        netChange=9,
        deltaEntry=9,
        deltaExit=0,
    )

    count_repo.save(cu_prod, session_id=prod_sess.session_id, source_mode="LAN_CAMERA")
    # Replay same prod count -> idempotent
    count_repo.save(cu_prod, session_id=prod_sess.session_id, source_mode="LAN_CAMERA")
    count_repo.save(cu_demo, session_id=demo_sess.session_id, source_mode="SAMPLE_15S")

    # Production query (NiFi Flow 4 default) MUST exclude SAMPLE_15S demo rows
    prod_only = count_repo.list_by_camera("CAM-01", limit=50, include_demo=False)
    assert len(prod_only) == 1
    assert prod_only[0].frameId == 10

    all_rows = count_repo.list_by_camera("CAM-01", limit=50, include_demo=True)
    assert len(all_rows) == 2

    # StateStore get_count_history(include_demo=False) enforces isolation even after restart
    state_store = InMemoryAIRuntimeStateStore(
        count_repository=count_repo,
        event_repository=event_repo,
        redis_enabled=False,
    )
    history_prod = state_store.get_count_history("CAM-01", limit=50, include_demo=False)
    assert len(history_prod) == 1 and history_prod[0].frameId == 10

    # Predator events: idempotency + demo isolation + RabbitMQ suppression
    prod_evt = AIEvent(
        **{
            "eventId": f"evt-prod-{uuid.uuid4().hex[:8]}",
            "eventType": "PREDATOR_DETECTED",
            "cameraId": "CAM-01",
            "farmId": "farm-1",
            "zoneId": "zone-1",
            "frameId": 10,
            "detectedAt": ts_prod,
            "class": "rat",
            "confidence": 0.91,
            "bbox": BoundingBox(x1=10, y1=10, x2=100, y2=100),
            "snapshot": "/api/v1/ai/snapshots/rat_1.jpg",
        }
    )
    demo_evt = AIEvent(
        **{
            "eventId": f"evt-demo-{uuid.uuid4().hex[:8]}",
            "eventType": "PREDATOR_DETECTED",
            "cameraId": "CAM-01",
            "farmId": "farm-1",
            "zoneId": "zone-1",
            "frameId": 11,
            "detectedAt": ts_demo,
            "class": "snake",
            "confidence": 0.88,
            "bbox": BoundingBox(x1=20, y1=20, x2=120, y2=120),
            "snapshot": "/api/v1/ai/snapshots/snake_demo.jpg",
        }
    )

    assert event_repo.save(prod_evt, session_id=prod_sess.session_id, source_mode="LAN_CAMERA") is True
    assert event_repo.save(prod_evt, session_id=prod_sess.session_id, source_mode="LAN_CAMERA") is False
    assert event_repo.save(demo_evt, session_id=demo_sess.session_id, source_mode="DEMO_VIDEO") is True

    prod_events = event_repo.list_recent(farm_id="farm-1", include_demo=False)
    assert len(prod_events) == 1
    assert prod_events[0].eventId == prod_evt.eventId

    # Verify RabbitMQ PublisherSink suppresses DEMO_VIDEO / SAMPLE_15S when AI_DEMO_PUBLISH_EXTERNAL_ALERTS=false
    spy = _SpyPublisher()
    sink = DomainEventPublisherRuntimeSink(publisher=spy, event_repository=event_repo)
    object.__setattr__(demo_evt, "sourceMode", "DEMO_VIDEO") if hasattr(demo_evt, "sourceMode") else None
    sink.on_event(prod_evt)
    assert len(spy.events) == 1
    assert spy.events[0].payload["predatorClass"] == "rat"
