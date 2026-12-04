"""INT05-R3 alert lifecycle tests against a REAL PostgreSQL test database (no repository mocks).

Run with NOTIFICATION_ALERTS_TEST_DATABASE_URL pointing to an isolated DB that has database/schema.sql
applied (INT05 stack: notification_r3_test_db). Skipped otherwise. Only the Management /api/auth/me call
is stubbed: farm-level authorization is the Gateway's job and is verified live in the Gateway E2E.
"""
import os
import uuid

import psycopg
import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

TEST_DB = os.getenv("NOTIFICATION_ALERTS_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not TEST_DB, reason="NOTIFICATION_ALERTS_TEST_DATABASE_URL not set")

FARM_A, FARM_B = "farm-a-r3-test", "farm-b-r3-test"
USERS = {"tok-owner-a": {"id": "11111111-1111-4111-8111-111111111111"}}


@pytest.fixture
def env(monkeypatch):
    from app import alerts
    from app.config import settings

    monkeypatch.setattr(settings, "database_url", TEST_DB)

    async def fake_user(authorization):
        token = (authorization or "").removeprefix("Bearer ").strip()
        if token not in USERS:
            raise HTTPException(status_code=401, detail="Invalid access token")
        return USERS[token]

    monkeypatch.setattr(alerts, "get_user_from_authorization", fake_user)
    with psycopg.connect(TEST_DB) as c, c.cursor() as cur:
        cur.execute("DELETE FROM alerts WHERE farm_id LIKE '%%-r3-test'")
    from app.main import app

    yield alerts, TestClient(app)


def _event(etype, farm=FARM_A, device="SWC-DEMO-NODE-001", **data):
    return {"event_id": str(uuid.uuid4()), "event_type": etype,
            "data": {"farmId": farm, "deviceId": device, **data}}


H = {"Authorization": "Bearer tok-owner-a"}


def test_event_creates_one_alert_and_replay_is_idempotent(env):
    alerts, _ = env
    ev = _event("ai.predator.detected", cameraId="CAM-01")
    first = alerts.upsert_alert_from_event(ev, "Predator", "Owl detected")
    assert first["status"] == "OPEN" and first["severity"] == "CRITICAL" and first["source"] == "AI"
    assert alerts.upsert_alert_from_event(ev, "Predator", "Owl detected") is None  # replay
    assert alerts.upsert_alert_from_event(_event("management.user.created"), "x", "y") is None
    with psycopg.connect(TEST_DB) as c, c.cursor() as cur:
        cur.execute("SELECT count(*) FROM alerts WHERE source_event_id=%s", (ev["event_id"],))
        assert cur.fetchone()[0] == 1


def test_recovery_auto_resolves_matching_device_only_and_predator_never(env):
    alerts, _ = env
    hot1 = alerts.upsert_alert_from_event(_event("iot.environment.high_temperature.started"), "Hot", "36C")
    hot2 = alerts.upsert_alert_from_event(_event("iot.environment.high_temperature.started", device="NODE-X"), "Hot", "36C")
    pred = alerts.upsert_alert_from_event(_event("ai.predator.detected"), "Predator", "rat")
    resolved = alerts.upsert_alert_from_event(_event("iot.environment.high_temperature.recovered"), "ok", "ok")
    assert resolved["id"] == hot1["id"] and resolved["status"] == "RESOLVED" and resolved["resolvedBy"] == "system"
    _, client = env
    assert client.get(f"/api/v1/alerts/{hot2['id']}", headers=H).json()["status"] == "OPEN"
    assert client.get(f"/api/v1/alerts/{pred['id']}", headers=H).json()["status"] == "OPEN"


def test_api_list_is_farm_filtered_paginated_and_requires_auth(env):
    alerts, client = env
    a = alerts.upsert_alert_from_event(_event("iot.device.offline"), "Offline", "node offline")
    alerts.upsert_alert_from_event(_event("iot.device.offline", farm=FARM_B), "Offline", "node offline")
    body = client.get("/api/v1/alerts", params={"farmId": FARM_A}, headers=H).json()
    assert [i["id"] for i in body["items"]] == [a["id"]] and body["total"] == 1
    assert {"id", "severity", "status", "title", "description", "farmId", "timestamp"} <= set(body["items"][0])
    assert client.get("/api/v1/alerts", params={"farmId": FARM_A, "status": "RESOLVED"}, headers=H).json()["items"] == []
    assert client.get("/api/v1/alerts", params={"farmId": FARM_A}).status_code == 401
    meta = client.get(f"/api/v1/alerts/{a['id']}/metadata", headers=H).json()
    assert meta == {"alertId": a["id"], "farmId": FARM_A, "status": "OPEN", "severity": "HIGH",
                    "eventType": "iot.device.offline", "deviceId": "SWC-DEMO-NODE-001", "cameraId": None}
    assert client.get(f"/api/v1/alerts/{uuid.uuid4()}", headers=H).status_code == 404
    assert client.get("/api/v1/alerts/not-a-uuid/metadata", headers=H).status_code == 404


def test_lifecycle_transitions_actor_from_token_and_duplicates(env):
    alerts, client = env
    a = alerts.upsert_alert_from_event(_event("iot.command.failed"), "Cmd failed", "relay")
    url = f"/api/v1/alerts/{a['id']}"
    ack = client.post(f"{url}/acknowledge", json={"note": "seen", "actorId": "spoofed"}, headers=H)
    assert ack.status_code == 200 and ack.json()["status"] == "ACKNOWLEDGED"
    assert ack.json()["acknowledgedBy"] == USERS["tok-owner-a"]["id"]  # body actorId ignored
    assert client.post(f"{url}/acknowledge", json={}, headers=H).json()["status"] == "ACKNOWLEDGED"  # duplicate
    res = client.post(f"{url}/resolve", json={"note": "fixed relay"}, headers=H).json()
    assert res["status"] == "RESOLVED" and res["resolutionNote"] == "fixed relay"
    assert client.post(f"{url}/resolve", json={}, headers=H).status_code == 200  # duplicate resolve
    bad = client.post(f"{url}/acknowledge", json={}, headers=H)
    assert bad.status_code == 409  # RESOLVED -> ACKNOWLEDGED is invalid
    assert client.post(f"{url}/resolve", json={}).status_code == 401


def test_open_can_resolve_directly(env):
    alerts, client = env
    a = alerts.upsert_alert_from_event(_event("device.sensor.timeout"), "Sensor", "timeout")
    assert client.post(f"/api/v1/alerts/{a['id']}/resolve", json={}, headers=H).json()["status"] == "RESOLVED"


def test_severity_scale_matches_analytics_and_web_filters(env):
    alerts, _ = env
    sev = alerts.alert_severity
    assert sev("ai.predator.detected", {}) == "CRITICAL"
    assert sev("iot.command.failed", {}) == "HIGH" and sev("iot.device.offline", {}) == "HIGH"
    assert sev("iot.environment.high_temperature.started", {}) == "MEDIUM"
    assert sev("x", {"severity": "WARNING"}) == "MEDIUM" and sev("x", {"severity": "INFO"}) == "LOW"
    a = alerts.upsert_alert_from_event(_event("ai.predator.detected", confidence=0.873, value=1), "P", "owl")
    assert a["confidence"] == 87.3 and a["deviceName"] == "SWC-DEMO-NODE-001"
