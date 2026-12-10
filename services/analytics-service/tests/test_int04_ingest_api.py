"""Unit tests for INT04 Internal ETL Ingestion API on Analytics Service."""
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

from fastapi.testclient import TestClient
import psycopg
import pytest

from app.api import ingest as ingest_module
from app.main import app


client = TestClient(app)


class _FakeCursor:
    def __init__(self, fetchone_results=None, raise_on_execute=None):
        self.executed = []
        self._fetchone_results = list(fetchone_results or [])
        self._raise_on_execute = raise_on_execute

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def execute(self, sql, params=None):
        if self._raise_on_execute is not None:
            raise self._raise_on_execute
        self.executed.append((sql, params))

    def fetchone(self):
        if self._fetchone_results:
            return self._fetchone_results.pop(0)
        return ("ok",)


class _FakeConnection:
    def __init__(self, cursor: _FakeCursor):
        self._cursor = cursor
        self.committed = False

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False

    def cursor(self):
        return self._cursor

    def commit(self):
        self.committed = True


def test_ingest_fail_closed_when_token_unconfigured(monkeypatch):
    monkeypatch.delenv("INTERNAL_SERVICE_TOKEN", raising=False)
    monkeypatch.delenv("ANALYTICS_INTERNAL_SERVICE_KEY", raising=False)
    resp = client.post("/internal/v1/analytics/ingest/dimensions", json={})
    assert resp.status_code == 503
    assert resp.json()["detail"]["code"] == "INTERNAL_AUTH_NOT_CONFIGURED"


def test_ingest_rejects_missing_or_wrong_key(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")
    resp_missing = client.post("/internal/v1/analytics/ingest/dimensions", json={})
    assert resp_missing.status_code == 401

    resp_wrong = client.post(
        "/internal/v1/analytics/ingest/dimensions",
        headers={"X-Internal-Service-Key": "wrong-token"},
        json={},
    )
    assert resp_wrong.status_code == 401


def test_ingest_dimensions_upserts_all_entities(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")
    cur = _FakeCursor()
    conn = _FakeConnection(cur)

    with patch.object(ingest_module, "_connect", return_value=conn):
        resp = client.post(
            "/internal/v1/analytics/ingest/dimensions",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json={
                "farms": [{"farm_id": "farm-1", "name": "Farm A", "owner_id": "owner-1"}],
                "zones": [{"zone_id": "zone-1", "farm_id": "farm-1", "name": "Zone 1"}],
                "devices": [{"device_id": "dev-1", "farm_id": "farm-1", "zone_id": "zone-1"}],
            },
        )

    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "farms_upserted": 1,
        "zones_upserted": 1,
        "devices_upserted": 1,
    }
    assert conn.committed is True
    assert len(cur.executed) == 3


def test_ingest_telemetry_deduplicates_duplicate_item(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")
    # First item accepted (dedup returns row), second item duplicate (dedup returns None)
    cur = _FakeCursor(fetchone_results=[("fp-1",), None])
    conn = _FakeConnection(cur)

    payload = {
        "items": [
            {
                "event_fingerprint": "fp-1",
                "farm_id": "farm-1",
                "zone_id": "zone-1",
                "device_id": "dev-1",
                "recorded_at": "2026-11-21T10:15:00Z",
                "temperature": 28.5,
                "humidity": 82.0,
            },
            {
                "event_fingerprint": "fp-1",
                "farm_id": "farm-1",
                "zone_id": "zone-1",
                "device_id": "dev-1",
                "recorded_at": "2026-11-21T10:15:00Z",
                "temperature": 28.5,
                "humidity": 82.0,
            },
        ]
    }

    with patch.object(ingest_module, "_connect", return_value=conn):
        resp = client.post(
            "/internal/v1/analytics/ingest/telemetry",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json=payload,
        )

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "accepted": 1, "duplicates": 1}
    # 2 dedup inserts + 1 fact rollup insert (second skipped)
    assert len(cur.executed) == 3
    assert conn.committed is True


def test_ingest_counts_deduplicates_and_rolls_up(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")
    # For each item: dim_zones ownership check returns ('farm-1',), then stg_count_updates RETURNING returns (101,) / None
    cur = _FakeCursor(fetchone_results=[("farm-1",), (101,), ("farm-1",), None])
    conn = _FakeConnection(cur)

    payload = {
        "items": [
            {
                "farm_id": "farm-1",
                "zone_id": "zone-1",
                "camera_id": "cam-1",
                "frame_id": 42,
                "recorded_at": "2026-11-21T10:20:00Z",
                "delta_entry": 5,
                "delta_exit": 2,
            },
            {
                "farm_id": "farm-1",
                "zone_id": "zone-1",
                "camera_id": "cam-1",
                "frame_id": 42,
                "recorded_at": "2026-11-21T10:20:00Z",
                "delta_entry": 5,
                "delta_exit": 2,
            },
        ]
    }

    with patch.object(ingest_module, "_connect", return_value=conn):
        resp = client.post(
            "/internal/v1/analytics/ingest/counts",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json=payload,
        )

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "accepted": 1, "duplicates": 1}
    assert len(cur.executed) == 5


def test_ingest_alerts_maps_severity_and_handles_fk_violation(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")
    assert ingest_module._normalize_severity("CRITICAL") == "critical"
    assert ingest_module._normalize_severity("WARNING") == "medium"
    assert ingest_module._normalize_severity("INFO") == "low"

    cur = _FakeCursor(raise_on_execute=psycopg.errors.ForeignKeyViolation("missing dim_farms"))
    conn = _FakeConnection(cur)

    with patch.object(ingest_module, "_connect", return_value=conn):
        resp = client.post(
            "/internal/v1/analytics/ingest/alerts",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json={
                "items": [
                    {
                        "event_fingerprint": "alert-1",
                        "farm_id": "missing-farm",
                        "severity": "HIGH",
                        "recorded_at": datetime.now(timezone.utc).isoformat(),
                    }
                ]
            },
        )

    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "DIMENSION_NOT_FOUND"


def test_ingest_counts_resolves_farm_level_unassigned_zone_sentinel(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")
    # 1. dim_devices lookup returns (farm_id, None) for farm-level entrance camera
    # 2. stg_count_updates RETURNING staging_id returns (201,)
    cur = _FakeCursor(fetchone_results=[("farm-1", None), (201,)])
    conn = _FakeConnection(cur)

    payload = {
        "items": [
            {
                "farm_id": "farm-1",
                "zone_id": "UNASSIGNED",
                "camera_id": "CAM-01",
                "frame_id": 55,
                "recorded_at": "2026-12-06T09:17:12.826Z",
                "delta_entry": 1,
                "delta_exit": 0,
                "is_coverage_healthy": True,
            }
        ]
    }

    with patch.object(ingest_module, "_connect", return_value=conn):
        resp = client.post(
            "/internal/v1/analytics/ingest/counts",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json=payload,
        )

    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "accepted": 1, "duplicates": 0}
    # dim_devices lookup + dim_zones sentinel upsert + stg_count_updates + fact_bird_activity_hourly
    assert len(cur.executed) == 4
    sentinel_sql, sentinel_params = cur.executed[1]
    assert "INSERT INTO dim_zones" in sentinel_sql
    assert sentinel_params == ("farm-1:UNASSIGNED", "farm-1")


def test_ingest_counts_rejects_unmapped_farm_with_422(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")
    cur = _FakeCursor(raise_on_execute=psycopg.errors.ForeignKeyViolation("missing dim_farms"))
    conn = _FakeConnection(cur)

    payload = {
        "items": [
            {
                "farm_id": "missing-farm",
                "zone_id": "UNASSIGNED",
                "camera_id": "CAM-99",
                "frame_id": 1,
                "recorded_at": "2026-12-06T09:17:12.826Z",
                "delta_entry": 1,
                "delta_exit": 0,
            }
        ]
    }

    with patch.object(ingest_module, "_connect", return_value=conn):
        resp = client.post(
            "/internal/v1/analytics/ingest/counts",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json=payload,
        )

    assert resp.status_code == 422
    assert resp.json()["detail"]["code"] == "DIMENSION_NOT_FOUND"


def test_ingest_counts_rejects_cross_farm_zone_and_sentinel_with_422(monkeypatch):
    monkeypatch.setenv("INTERNAL_SERVICE_TOKEN", "int04-secret-token")

    # 1. Farm A with Farm B real zone
    cur1 = _FakeCursor(fetchone_results=[("farm-b",)])
    conn1 = _FakeConnection(cur1)
    with patch.object(ingest_module, "_connect", return_value=conn1):
        r1 = client.post(
            "/internal/v1/analytics/ingest/counts",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json={
                "items": [
                    {
                        "farm_id": "farm-a",
                        "zone_id": "zone-of-farm-b",
                        "camera_id": "CAM-01",
                        "frame_id": 10,
                        "recorded_at": "2026-12-06T09:17:12Z",
                        "delta_entry": 1,
                        "delta_exit": 0,
                    }
                ]
            },
        )
    assert r1.status_code == 422
    assert r1.json()["detail"]["code"] == "CROSS_FARM_ZONE_MISMATCH"
    assert conn1.committed is False

    # 2. Farm A with Farm B UNASSIGNED sentinel
    cur2 = _FakeCursor(fetchone_results=[("farm-b",)])
    conn2 = _FakeConnection(cur2)
    with patch.object(ingest_module, "_connect", return_value=conn2):
        r2 = client.post(
            "/internal/v1/analytics/ingest/counts",
            headers={"X-Internal-Service-Key": "int04-secret-token"},
            json={
                "items": [
                    {
                        "farm_id": "farm-a",
                        "zone_id": "farm-b:UNASSIGNED",
                        "camera_id": "CAM-01",
                        "frame_id": 11,
                        "recorded_at": "2026-12-06T09:17:13Z",
                        "delta_entry": 1,
                        "delta_exit": 0,
                    }
                ]
            },
        )
    assert r2.status_code == 422
    assert r2.json()["detail"]["code"] == "CROSS_FARM_ZONE_MISMATCH"
    assert conn2.committed is False


