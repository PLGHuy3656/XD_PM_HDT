"""PostgreSQL persistence, idempotency, restart recovery, and NiFi Flow 2 tests for IoT Service (`iot_db`).

Requires `IOT_DATABASE_URL` pointing to an isolated test `iot_db` PostgreSQL database.
Skipped automatically when `IOT_DATABASE_URL` is not set (preserving fast offline unit tests).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import json
import os
import uuid

import pytest

from app.database import close_pool, get_connection, init_pool, run_migrations
from app.repositories.command_repository import PostgreSQLCommandRepository
from app.repositories.presence_repository import PostgreSQLDevicePresenceRepository
from app.repositories.telemetry_repository import PostgreSQLTelemetryRepository
from app.schemas.command import DeviceCommand
from app.schemas.presence import DevicePresence, HeartbeatPayload
from app.schemas.telemetry import (
    AcceptedTelemetry,
    ActuatorState,
    DeviceRuntimeState,
    TelemetryMetrics,
    TelemetryProvenance,
)
from app.services.ack_service import AckService
from app.services.command_service import DeviceCommandService
from app.services.presence_service import DevicePresenceService
from app.services.telemetry_service import TelemetryService

IOT_TEST_DB_URL = os.getenv("IOT_DATABASE_URL", "").strip()
pytestmark = pytest.mark.skipif(
    not IOT_TEST_DB_URL,
    reason="IOT_DATABASE_URL not set; skipping isolated PostgreSQL persistence tests",
)


class _NoopPublisher:
    def publish(self, *args, **kwargs) -> bool:
        return True


class _NoopEvaluator:
    def evaluate_telemetry(self, *args, **kwargs):
        return []

    def evaluate_presence_transition(self, *args, **kwargs):
        return None

    def evaluate_command_failure(self, *args, **kwargs):
        return None


@pytest.fixture(scope="module", autouse=True)
def _setup_schema():
    init_pool(IOT_TEST_DB_URL)
    run_migrations(IOT_TEST_DB_URL)
    yield
    close_pool(IOT_TEST_DB_URL)


@pytest.fixture(autouse=True)
def _clean_tables():
    PostgreSQLTelemetryRepository(IOT_TEST_DB_URL).clear()
    PostgreSQLCommandRepository(IOT_TEST_DB_URL).clear()
    PostgreSQLDevicePresenceRepository(IOT_TEST_DB_URL).clear()
    yield


def test_01_migrations_are_idempotent_and_tracked():
    second_run = run_migrations(IOT_TEST_DB_URL)
    assert second_run == []
    with get_connection(IOT_TEST_DB_URL) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT version FROM schema_migrations")
            versions = {row[0] for row in cur.fetchall()}
    assert "001_initial_iot_persistence" in versions


def test_02_mqtt_telemetry_persistence_and_idempotency():
    repo = PostgreSQLTelemetryRepository(IOT_TEST_DB_URL)
    repo.register_device_farm("SWC-TEST-01", "farm-alpha")
    svc = TelemetryService(
        repository=repo,
        realtime_publisher=_NoopPublisher(),
        condition_evaluator=_NoopEvaluator(),
    )

    payload = json.dumps(
        {
            "deviceId": "SWC-TEST-01",
            "metrics": {"temperature": 28.5, "humidity": 82.0, "co2": 540.0, "lux": 12.0},
            "actuators": {"misting": True, "fan": False, "heater": False, "alarm": False},
            "state": {"mode": "AUTO", "networkRssi": -58, "freeHeap": 140000},
            "provenance": {"source": "PHYSICAL", "sensors": {"temperature": "PHYSICAL"}},
        }
    )
    res = svc.process_message("SWC-TEST-01", payload)
    assert res.success and res.telemetry is not None

    # Replay exact same (device_id, received_at) -> idempotent ON CONFLICT DO NOTHING
    repo.save(res.telemetry)
    rows = repo.list_by_device("SWC-TEST-01", limit=10)
    assert len(rows) == 1
    assert rows[0].metrics.temperature == pytest.approx(28.5)
    assert rows[0].provenance is not None
    assert rows[0].provenance.source == "PHYSICAL"

    farm_latest = repo.get_latest_by_farm("farm-alpha")
    assert farm_latest is not None
    assert farm_latest.device_id == "SWC-TEST-01"


def test_03_command_ack_idempotency_and_atomic_timeout_race():
    repo = PostgreSQLCommandRepository(IOT_TEST_DB_URL)
    cmd_svc = DeviceCommandService(
        repository=repo,
        publisher=_NoopPublisher(),
        condition_evaluator=_NoopEvaluator(),
    )
    ack_svc = AckService(
        repository=repo,
        realtime_publisher=_NoopPublisher(),
        condition_evaluator=_NoopEvaluator(),
    )

    cmd = cmd_svc.send_set_relay_command("SWC-TEST-01", "misting", 1)
    assert cmd.status == "PUBLISHED"

    ack_payload = json.dumps(
        {
            "commandId": cmd.command_id,
            "deviceId": "SWC-TEST-01",
            "status": "SUCCESS",
            "mode": "MANUAL",
            "message": "Relay ON",
        }
    )
    first_ack = ack_svc.process_message("SWC-TEST-01", ack_payload)
    assert first_ack.success and first_ack.command.status == "SUCCESS"

    # Duplicate ACK must remain idempotent
    dup_ack = ack_svc.process_message("SWC-TEST-01", ack_payload)
    assert dup_ack.success and dup_ack.command.status == "SUCCESS"

    # Atomic race: already-timed-out command rejects late ACK and records late_ack_status
    expired_cmd = DeviceCommand(
        command_id=str(uuid.uuid4()),
        device_id="SWC-TEST-01",
        action="SET_RELAY",
        payload={"target": "fan", "state": 1},
        status="PUBLISHED",
        created_at=datetime.now(timezone.utc) - timedelta(seconds=60),
        published_at=datetime.now(timezone.utc) - timedelta(seconds=60),
        expires_at=datetime.now(timezone.utc) - timedelta(seconds=30),
    )
    repo.save(expired_cmd)
    timed = cmd_svc.expire_if_due(expired_cmd)
    assert timed is not None and timed.status == "TIMEOUT"

    late_ack = ack_svc.process_message(
        "SWC-TEST-01",
        json.dumps(
            {
                "commandId": expired_cmd.command_id,
                "deviceId": "SWC-TEST-01",
                "status": "SUCCESS",
                "mode": "MANUAL",
                "message": "Arrived late",
            }
        ),
    )
    assert not late_ack.success
    stored = repo.get(expired_cmd.command_id)
    assert stored is not None
    assert stored.status == "TIMEOUT"
    assert stored.late_ack_status == "SUCCESS"


def test_04_restart_recovery_presence_and_pending_commands():
    presence_repo = PostgreSQLDevicePresenceRepository(IOT_TEST_DB_URL)
    cmd_repo = PostgreSQLCommandRepository(IOT_TEST_DB_URL)
    telemetry_repo = PostgreSQLTelemetryRepository(IOT_TEST_DB_URL)

    # Seed pre-restart data: 1 stale ONLINE device, 1 explicit OFFLINE device, 1 expired PENDING command
    old_ts = datetime.now(timezone.utc) - timedelta(seconds=300)
    presence_repo.save(
        DevicePresence(
            device_id="SWC-STALE-01",
            status="ONLINE",
            last_seen=old_ts,
            last_heartbeat_at=old_ts,
            uptime=120,
            ip="192.168.1.50",
            free_heap=120000,
            mock_mode=False,
        )
    )
    presence_repo.save(
        DevicePresence(
            device_id="SWC-OFF-01",
            status="OFFLINE",
            last_seen=old_ts,
            last_status_at=old_ts,
        )
    )
    pending_cmd_id = str(uuid.uuid4())
    cmd_repo.save(
        DeviceCommand(
            command_id=pending_cmd_id,
            device_id="SWC-STALE-01",
            action="SET_RELAY",
            payload={"target": "heater", "state": 1},
            status="PENDING",
            created_at=old_ts,
            expires_at=old_ts + timedelta(seconds=15),
        )
    )
    telemetry_repo.save(
        AcceptedTelemetry(
            device_id="SWC-STALE-01",
            farm_id="farm-restart",
            received_at=old_ts,
            metrics=TelemetryMetrics(temperature=29.0, humidity=80.0),
            actuators=ActuatorState(misting=False, fan=True, heater=False, alarm=False),
            state=DeviceRuntimeState(mode="AUTO"),
        )
    )

    # Simulate process restart: close pool and construct fresh repositories & services
    close_pool(IOT_TEST_DB_URL)
    init_pool(IOT_TEST_DB_URL)

    new_presence_svc = DevicePresenceService(
        repository=PostgreSQLDevicePresenceRepository(IOT_TEST_DB_URL),
        stale_timeout_seconds=90,
        realtime_publisher=_NoopPublisher(),
        condition_evaluator=_NoopEvaluator(),
    )
    new_cmd_svc = DeviceCommandService(
        repository=PostgreSQLCommandRepository(IOT_TEST_DB_URL),
        publisher=_NoopPublisher(),
        condition_evaluator=_NoopEvaluator(),
    )
    new_telemetry_repo = PostgreSQLTelemetryRepository(IOT_TEST_DB_URL)

    stale_recovered = new_presence_svc.recover_presence_on_startup()
    assert len(stale_recovered) == 1
    assert new_presence_svc.get_presence("SWC-STALE-01").status == "STALE"
    assert new_presence_svc.get_presence("SWC-OFF-01").status == "OFFLINE"

    cmd_recovery = new_cmd_svc.recover_pending_commands_on_startup()
    assert cmd_recovery["timedOut"] == 1
    assert cmd_recovery["remainingActive"] == 0
    assert new_cmd_svc.get_command(pending_cmd_id).status == "TIMEOUT"

    # Telemetry survives restart intact
    latest = new_telemetry_repo.get_latest("SWC-STALE-01")
    assert latest is not None
    assert latest.farm_id == "farm-restart"
    assert latest.metrics.temperature == pytest.approx(29.0)


def test_pr42_ram_retention_never_replaces_postgresql_repository():
    """Regression guard (PR #42): iot_database_url MUST always select PostgreSQLTelemetryRepository."""
    from app.repositories.telemetry_repository import (
        InMemoryTelemetryRepository,
        PostgreSQLTelemetryRepository,
        create_telemetry_repository,
    )

    pg_repo = create_telemetry_repository(
        database_url="postgresql://iot_user:secret@localhost:5432/iot_db"
    )
    assert isinstance(pg_repo, PostgreSQLTelemetryRepository)

    mem_repo = create_telemetry_repository(database_url="")
    assert isinstance(mem_repo, InMemoryTelemetryRepository)


def test_in_memory_telemetry_repository_enforces_maxlen_and_ttl():
    """Verify bounded Ring Buffer (maxlen) and TTL eviction on InMemoryTelemetryRepository."""
    from datetime import datetime, timedelta, timezone
    from app.repositories.telemetry_repository import InMemoryTelemetryRepository
    from app.schemas.telemetry import (
        AcceptedTelemetry,
        ActuatorState,
        DeviceRuntimeState,
        TelemetryMetrics,
    )

    repo = InMemoryTelemetryRepository(max_records_per_device=3, retention_seconds=60)
    now = datetime.now(timezone.utc)

    # Save 5 records within TTL -> only 3 newest retained (maxlen=3)
    for i in range(5):
        repo.save(
            AcceptedTelemetry(
                device_id="DEV-RING-1",
                farm_id="FARM-1",
                metrics=TelemetryMetrics(temperature=28.0 + i, humidity=80.0),
                actuators=ActuatorState(),
                state=DeviceRuntimeState(),
                received_at=now - timedelta(seconds=10 - i),
            )
        )
    retained = repo.list_by_device("DEV-RING-1", limit=10)
    assert len(retained) == 3
    assert [r.metrics.temperature for r in retained] == [32.0, 31.0, 30.0]

    # Expired record (> 60s old) is evicted
    repo_ttl = InMemoryTelemetryRepository(max_records_per_device=10, retention_seconds=30)
    repo_ttl.save(
        AcceptedTelemetry(
            device_id="DEV-TTL-1",
            farm_id="FARM-1",
            metrics=TelemetryMetrics(temperature=27.0, humidity=75.0),
            actuators=ActuatorState(),
            state=DeviceRuntimeState(),
            received_at=now - timedelta(seconds=120),
        )
    )
    assert repo_ttl.get_latest("DEV-TTL-1") is None
