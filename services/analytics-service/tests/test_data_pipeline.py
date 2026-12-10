"""
Live PostgreSQL Integration Tests for Analytics Service ETL Ingestion & Least-Privilege Boundaries.

Aligned with the official Apache NiFi HTTP ETL architecture and PostgreSQL least-privilege roles:
- PG-00 Least Privilege: Verifies analytics_reader is denied direct cross-DB CONNECT on
  management_db, iot_db, ai_db, and notification_db (ETL must flow via internal HTTP ingest API).
- PG-01 Dimension Sync: Ingests farms, zones, and devices via /internal/v1/analytics/ingest/dimensions
  and verifies dim_farms, dim_zones, and dim_devices in live analytics_db.
- PG-02 IoT Telemetry Rollup: Ingests telemetry samples via /internal/v1/analytics/ingest/telemetry
  and verifies sample-weighted hourly rollups + idempotent replay in fact_telemetry_hourly.
- PG-03 AI Counts Atomic Ledger & Rollup: Ingests count updates via /internal/v1/analytics/ingest/counts
  and verifies atomic deduplication + exact net change in fact_bird_activity_hourly.
- PG-04 Alerts Rollup: Ingests alerts via /internal/v1/analytics/ingest/alerts and verifies
  hourly severity rollups + idempotent replay in fact_alerts_hourly.
- Repository End-to-End: Verifies PostgreSQLAnalyticsRepository reads synchronized dimensions.
"""
import os
from datetime import datetime, timedelta, timezone
from uuid import uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.conninfo import make_conninfo

from app.main import app
from app.repositories.postgresql_repository import PostgreSQLAnalyticsRepository

DEMO_FARM_ID = "a18d8eee-cb1a-4b00-b375-d505eb8128d7"
DEMO_FARM_2_ID = "b29e9fff-dc2b-4c11-b486-e616fc9239e8"
DEMO_ZONE_1_ID = "7122bcb8-9ce9-46bc-a640-a1060788b809"
DEMO_ZONE_2_ID = "8233cdc9-adfa-47cd-b751-b2171899c910"
DEMO_ZONE_3_ID = "9344deda-be0b-48de-c862-c32829a0da21"
DEMO_OWNER_ID = "d632d08d-2a47-46f0-8798-83fd733024c3"
DEMO_NODE_1 = "SWC-DEMO-NODE-001"
DEMO_NODE_2 = "SWC-DEMO-NODE-002"
TEST_INTERNAL_KEY = "analytics-live-pipeline-test-token"


@pytest.fixture(scope="session")
def analytics_db_url() -> str:
    url = (os.getenv("ANALYTICS_DATABASE_URL") or os.getenv("ANALYTICS_TEST_DATABASE_URL") or "").strip()
    if not url:
        raise ValueError("ANALYTICS_DATABASE_URL must be configured for PostgreSQL pipeline tests.")
    return url


@pytest.fixture(scope="session")
def ingest_client(analytics_db_url: str):
    prev_token = os.environ.get("INTERNAL_SERVICE_TOKEN")
    prev_db = os.environ.get("ANALYTICS_DATABASE_URL")
    os.environ["INTERNAL_SERVICE_TOKEN"] = TEST_INTERNAL_KEY
    os.environ["ANALYTICS_DATABASE_URL"] = analytics_db_url
    try:
        with TestClient(app) as client:
            yield client
    finally:
        if prev_token is None:
            os.environ.pop("INTERNAL_SERVICE_TOKEN", None)
        else:
            os.environ["INTERNAL_SERVICE_TOKEN"] = prev_token
        if prev_db is None:
            os.environ.pop("ANALYTICS_DATABASE_URL", None)
        else:
            os.environ["ANALYTICS_DATABASE_URL"] = prev_db


def _auth_headers() -> dict[str, str]:
    return {"X-Internal-Service-Key": TEST_INTERNAL_KEY}


@pytest.mark.parametrize("target_db", ["management_db", "iot_db", "ai_db", "notification_db"])
def test_pg00_least_privilege_denies_cross_db_connect(target_db: str):
    """
    Negative security test: analytics_reader MUST NOT hold direct CONNECT privilege
    on operational microservice databases (PR #50 least-privilege isolation).
    """
    reader_pw = os.getenv("ANALYTICS_READER_PASS", "")
    if not reader_pw:
        pytest.skip("ANALYTICS_READER_PASS not configured for cross-DB privilege check")
    host = os.getenv("PGHOST", "127.0.0.1")
    port = int(os.getenv("PGPORT", "5432"))
    reader_user = os.getenv("ANALYTICS_READER_USER", "analytics_reader")
    conninfo = make_conninfo(host=host, port=port, user=reader_user, password=reader_pw, dbname=target_db)

    with pytest.raises(psycopg.OperationalError) as exc:
        psycopg.connect(conninfo, connect_timeout=5.0)
    assert "permission denied" in str(exc.value).lower()


def test_pg01_dimension_synchronization(ingest_client: TestClient, analytics_db_url: str):
    """
    Validates HTTP ETL dimension synchronization (/internal/v1/analytics/ingest/dimensions)
    persisting farms, zones, and devices into live analytics_db.
    """
    payload = {
        "farms": [
            {"farm_id": DEMO_FARM_ID, "name": "Nhà yến Demo 01", "owner_id": DEMO_OWNER_ID, "address": "Cần Giờ"},
            {"farm_id": DEMO_FARM_2_ID, "name": "Nhà yến Demo 02", "owner_id": DEMO_OWNER_ID, "address": "Gò Công"},
        ],
        "zones": [
            {"zone_id": DEMO_ZONE_1_ID, "farm_id": DEMO_FARM_ID, "name": "Tầng 1", "description": "Z1"},
            {"zone_id": DEMO_ZONE_2_ID, "farm_id": DEMO_FARM_ID, "name": "Tầng 2", "description": "Z2"},
            {"zone_id": DEMO_ZONE_3_ID, "farm_id": DEMO_FARM_2_ID, "name": "Tầng 1", "description": "Z3"},
        ],
        "devices": [
            {"device_id": DEMO_NODE_1, "farm_id": DEMO_FARM_ID, "zone_id": DEMO_ZONE_1_ID, "status": "ACTIVE"},
            {"device_id": DEMO_NODE_2, "farm_id": DEMO_FARM_2_ID, "zone_id": DEMO_ZONE_3_ID, "status": "ACTIVE"},
        ],
    }
    resp = ingest_client.post("/internal/v1/analytics/ingest/dimensions", json=payload, headers=_auth_headers())
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["farms_upserted"] >= 2
    assert body["zones_upserted"] >= 3
    assert body["devices_upserted"] >= 2

    with psycopg.connect(analytics_db_url) as conn:
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM dim_farms WHERE farm_id IN (%s, %s);", (DEMO_FARM_ID, DEMO_FARM_2_ID))
            assert cur.fetchone()[0] == 2
            cur.execute("SELECT count(*) FROM dim_zones WHERE farm_id = %s AND zone_id NOT LIKE '%%:UNASSIGNED';", (DEMO_FARM_ID,))
            assert cur.fetchone()[0] >= 2
            cur.execute("SELECT count(*) FROM dim_devices WHERE device_id IN (%s, %s);", (DEMO_NODE_1, DEMO_NODE_2))
            assert cur.fetchone()[0] == 2


def test_pg03_ai_counts_atomic_ledger_and_rollup(ingest_client: TestClient, analytics_db_url: str):
    """
    Validates atomic deduplication ledger and deterministic hourly rollup via
    /internal/v1/analytics/ingest/counts backed by live analytics_db.
    """
    now = datetime.now(timezone.utc)
    test_cam = f"cam-pipeline-test-{uuid4().hex[:8]}"
    frame_id = 1001

    item = {
        "farm_id": DEMO_FARM_ID,
        "zone_id": DEMO_ZONE_1_ID,
        "camera_id": test_cam,
        "frame_id": frame_id,
        "recorded_at": now.isoformat(),
        "delta_entry": 10,
        "delta_exit": 4,
        "is_coverage_healthy": True,
    }
    try:
        r1 = ingest_client.post("/internal/v1/analytics/ingest/counts", json={"items": [item]}, headers=_auth_headers())
        assert r1.status_code == 200, r1.text
        assert r1.json()["accepted"] == 1
        assert r1.json()["duplicates"] == 0

        # Replay identical item — atomic deduplication must prevent double counting
        r2 = ingest_client.post("/internal/v1/analytics/ingest/counts", json={"items": [item]}, headers=_auth_headers())
        assert r2.status_code == 200, r2.text
        assert r2.json()["accepted"] == 0
        assert r2.json()["duplicates"] == 1

        with psycopg.connect(analytics_db_url) as ana_conn:
            with ana_conn.cursor() as cur:
                cur.execute(
                    "SELECT entries, exits, net_change FROM fact_bird_activity_hourly WHERE camera_id = %s;",
                    (test_cam,),
                )
                row = cur.fetchone()
                assert row is not None
                assert row[0] == 10
                assert row[1] == 4
                assert row[2] == 6
    finally:
        with psycopg.connect(analytics_db_url) as ana_conn:
            with ana_conn.cursor() as cur:
                cur.execute("DELETE FROM fact_bird_activity_hourly WHERE camera_id = %s;", (test_cam,))
                cur.execute("DELETE FROM stg_count_updates WHERE camera_id = %s;", (test_cam,))
            ana_conn.commit()


def test_pg02_iot_telemetry_rollup(ingest_client: TestClient, analytics_db_url: str):
    """
    Validates IoT telemetry hourly rollup with sample-weighted averaging and
    idempotent replay via /internal/v1/analytics/ingest/telemetry.
    """
    now = datetime.now(timezone.utc)
    t_bucket = now.replace(minute=0, second=0, microsecond=0)
    test_node = f"SWC-ACCEPT-{uuid4().hex[:6].upper()}"

    # Ensure device dimension exists for FK integrity
    dim_resp = ingest_client.post(
        "/internal/v1/analytics/ingest/dimensions",
        json={"devices": [{"device_id": test_node, "farm_id": DEMO_FARM_ID, "zone_id": DEMO_ZONE_1_ID, "status": "ACTIVE"}]},
        headers=_auth_headers(),
    )
    assert dim_resp.status_code == 200, dim_resp.text

    fp1 = f"fp-tel-{uuid4().hex}"
    fp2 = f"fp-tel-{uuid4().hex}"
    items = [
        {
            "event_fingerprint": fp1,
            "farm_id": DEMO_FARM_ID,
            "zone_id": DEMO_ZONE_1_ID,
            "device_id": test_node,
            "recorded_at": t_bucket.isoformat(),
            "temperature": 28.0,
            "humidity": 80.0,
            "lux": 10.0,
            "co2": 500.0,
            "audio_rms": 45.0,
        },
        {
            "event_fingerprint": fp2,
            "farm_id": DEMO_FARM_ID,
            "zone_id": DEMO_ZONE_1_ID,
            "device_id": test_node,
            "recorded_at": (t_bucket + timedelta(seconds=1)).isoformat(),
            "temperature": 30.0,
            "humidity": 84.0,
            "lux": 10.0,
            "co2": 520.0,
            "audio_rms": 45.0,
        },
    ]
    try:
        r1 = ingest_client.post("/internal/v1/analytics/ingest/telemetry", json={"items": items}, headers=_auth_headers())
        assert r1.status_code == 200, r1.text
        assert r1.json()["accepted"] == 2
        assert r1.json()["duplicates"] == 0

        # Replay identical batch — must be deduplicated with zero drift
        r2 = ingest_client.post("/internal/v1/analytics/ingest/telemetry", json={"items": items}, headers=_auth_headers())
        assert r2.status_code == 200, r2.text
        assert r2.json()["accepted"] == 0
        assert r2.json()["duplicates"] == 2

        with psycopg.connect(analytics_db_url) as ana_conn:
            with ana_conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT avg_temperature, min_temperature, max_temperature, avg_humidity, sample_count
                    FROM fact_telemetry_hourly
                    WHERE device_id = %s AND time_bucket = %s;
                    """,
                    (test_node, t_bucket),
                )
                row = cur.fetchone()
                assert row is not None
                assert float(row[0]) == pytest.approx(29.0)
                assert float(row[1]) == pytest.approx(28.0)
                assert float(row[2]) == pytest.approx(30.0)
                assert float(row[3]) == pytest.approx(82.0)
                assert row[4] == 2
    finally:
        with psycopg.connect(analytics_db_url) as ana_conn:
            with ana_conn.cursor() as cur:
                cur.execute("DELETE FROM fact_telemetry_hourly WHERE device_id = %s;", (test_node,))
                cur.execute("DELETE FROM stg_event_dedup_ledger WHERE event_fingerprint IN (%s, %s);", (fp1, fp2))
                cur.execute("DELETE FROM dim_devices WHERE device_id = %s;", (test_node,))
            ana_conn.commit()


def test_pg04_alerts_rollup(ingest_client: TestClient, analytics_db_url: str):
    """
    Validates operational alerts aggregation and idempotent replay into
    fact_alerts_hourly via /internal/v1/analytics/ingest/alerts.
    """
    now = datetime.now(timezone.utc)
    t_bucket = now.replace(minute=0, second=0, microsecond=0)
    fp = f"fp-alert-{uuid4().hex}"
    item = {
        "event_fingerprint": fp,
        "farm_id": DEMO_FARM_ID,
        "zone_id": DEMO_ZONE_1_ID,
        "severity": "CRITICAL",
        "recorded_at": now.isoformat(),
    }
    try:
        r1 = ingest_client.post("/internal/v1/analytics/ingest/alerts", json={"items": [item]}, headers=_auth_headers())
        assert r1.status_code == 200, r1.text
        assert r1.json()["accepted"] == 1
        assert r1.json()["duplicates"] == 0

        r2 = ingest_client.post("/internal/v1/analytics/ingest/alerts", json={"items": [item]}, headers=_auth_headers())
        assert r2.status_code == 200, r2.text
        assert r2.json()["accepted"] == 0
        assert r2.json()["duplicates"] == 1

        with psycopg.connect(analytics_db_url) as ana_conn:
            with ana_conn.cursor() as cur:
                cur.execute(
                    """
                    SELECT critical_count, total_count
                    FROM fact_alerts_hourly
                    WHERE farm_id = %s AND zone_id = %s AND time_bucket = %s;
                    """,
                    (DEMO_FARM_ID, DEMO_ZONE_1_ID, t_bucket),
                )
                row = cur.fetchone()
                assert row is not None
                assert row[0] >= 1
                assert row[1] >= 1
    finally:
        with psycopg.connect(analytics_db_url) as ana_conn:
            with ana_conn.cursor() as cur:
                cur.execute(
                    "DELETE FROM fact_alerts_hourly WHERE farm_id = %s AND zone_id = %s AND time_bucket = %s;",
                    (DEMO_FARM_ID, DEMO_ZONE_1_ID, t_bucket),
                )
                cur.execute("DELETE FROM stg_event_dedup_ledger WHERE event_fingerprint = %s;", (fp,))
            ana_conn.commit()


@pytest.mark.anyio
async def test_repository_e2e_reads_synced_dimensions(analytics_db_url: str):
    """
    Verifies that PostgreSQLAnalyticsRepository reads the synchronized dimensions from analytics_db.
    """
    repo = PostgreSQLAnalyticsRepository(database_url=analytics_db_url)
    meta = await repo.get_farm_metadata(DEMO_FARM_ID)
    assert meta is not None
    assert meta["id"] == DEMO_FARM_ID
    assert "Nhà yến Demo 01" in meta["name"]
    assert len(meta["zones"]) >= 2
