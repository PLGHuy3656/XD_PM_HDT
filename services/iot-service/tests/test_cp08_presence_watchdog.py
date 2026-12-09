import asyncio
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest

from app.domain_events.evaluator import IoTConditionEvaluator
from app.domain_events.metadata_resolver import DeviceLocation
from app.main import presence_stale_sweeper
from app.repositories.presence_repository import InMemoryDevicePresenceRepository
from app.schemas.presence import HeartbeatPayload
from app.services.presence_service import DevicePresenceService


class _FakePublisher:
    def __init__(self):
        self.events = []

    def publish(self, event) -> bool:
        self.events.append(event)
        return True


class _FakeResolver:
    def resolve(self, device_id: str):
        return DeviceLocation(
            farm_id="a18d8eee-cb1a-4b00-b375-d505eb8128d7",
            zone_id="11d1ea50-ed24-45b8-9eb7-d538a214fe72",
        )


def _make_service(timeout_seconds: int = 90):
    repo = InMemoryDevicePresenceRepository()
    pub = _FakePublisher()
    evaluator = IoTConditionEvaluator(publisher=pub, resolver=_FakeResolver())
    realtime = MagicMock()
    svc = DevicePresenceService(
        repository=repo,
        stale_timeout_seconds=timeout_seconds,
        realtime_publisher=realtime,
        condition_evaluator=evaluator,
    )
    return svc, repo, pub


def test_timeout_boundary_and_single_offline_event():
    svc, _, pub = _make_service(timeout_seconds=90)
    t0 = datetime(2026, 12, 8, 12, 0, 0, tzinfo=timezone.utc)
    hb = HeartbeatPayload(deviceId="SWC-TEST-01", uptime=60, ip="10.0.0.5", freeHeap=160000, mockMode=False)
    svc.record_heartbeat("SWC-TEST-01", hb, timestamp=t0)
    assert [e.eventType for e in pub.events] == ["iot.device.online"]

    # Exactly 90s -> still ONLINE (strict > timeout boundary)
    stale_at_90 = svc.evaluate_stale_devices(now=t0 + timedelta(seconds=90))
    assert stale_at_90 == []
    assert svc.get_presence("SWC-TEST-01").status == "ONLINE"

    # 91s -> transitions ONLINE -> STALE and emits iot.device.offline ONCE
    stale_at_91 = svc.evaluate_stale_devices(now=t0 + timedelta(seconds=91))
    assert len(stale_at_91) == 1
    assert stale_at_91[0].status == "STALE"
    assert [e.eventType for e in pub.events] == ["iot.device.online", "iot.device.offline"]

    # Repeated sweeps while offline must NOT emit duplicate offline events
    assert svc.evaluate_stale_devices(now=t0 + timedelta(seconds=120)) == []
    assert [e.eventType for e in pub.events] == ["iot.device.online", "iot.device.offline"]


def test_lwt_and_stale_sweeper_overlap_no_duplicate_offline():
    svc, _, pub = _make_service(timeout_seconds=90)
    t0 = datetime(2026, 12, 8, 12, 0, 0, tzinfo=timezone.utc)
    hb = HeartbeatPayload(deviceId="SWC-TEST-02", uptime=60, ip="10.0.0.6", freeHeap=160000, mockMode=False)
    svc.record_heartbeat("SWC-TEST-02", hb, timestamp=t0)

    # LWT arrives at +45s -> OFFLINE + single iot.device.offline
    svc.record_offline_status("SWC-TEST-02", timestamp=t0 + timedelta(seconds=45))
    assert svc.get_presence("SWC-TEST-02").status == "OFFLINE"
    assert [e.eventType for e in pub.events] == ["iot.device.online", "iot.device.offline"]

    # Stale sweep at +120s must preserve OFFLINE and emit NO duplicate event
    assert svc.evaluate_stale_devices(now=t0 + timedelta(seconds=120)) == []
    assert svc.get_presence("SWC-TEST-02").status == "OFFLINE"
    assert [e.eventType for e in pub.events] == ["iot.device.online", "iot.device.offline"]


def test_concurrent_heartbeat_prevents_stale_overwrite_and_recovers_cleanly():
    svc, repo, pub = _make_service(timeout_seconds=90)
    t0 = datetime(2026, 12, 8, 12, 0, 0, tzinfo=timezone.utc)
    hb1 = HeartbeatPayload(deviceId="SWC-TEST-03", uptime=60, ip="10.0.0.7", freeHeap=160000, mockMode=False)
    svc.record_heartbeat("SWC-TEST-03", hb1, timestamp=t0)

    # Simulate race: heartbeat updates last_heartbeat_at BEFORE atomic stale transition runs
    hb2 = HeartbeatPayload(deviceId="SWC-TEST-03", uptime=150, ip="10.0.0.7", freeHeap=160000, mockMode=False)
    t_new = t0 + timedelta(seconds=89)
    svc.record_heartbeat("SWC-TEST-03", hb2, timestamp=t_new)

    # Stale transition with old ref_time t0 MUST be rejected atomically
    assert repo.transition_to_stale_if_unchanged("SWC-TEST-03", t0) is None
    assert svc.get_presence("SWC-TEST-03").status == "ONLINE"

    # Now let it go genuinely stale, then recover -> exactly 1 offline + 1 online recovery
    assert len(svc.evaluate_stale_devices(now=t_new + timedelta(seconds=95))) == 1
    assert svc.get_presence("SWC-TEST-03").status == "STALE"
    hb3 = HeartbeatPayload(deviceId="SWC-TEST-03", uptime=10, ip="10.0.0.7", freeHeap=160000, mockMode=False)
    svc.record_heartbeat("SWC-TEST-03", hb3, timestamp=t_new + timedelta(seconds=110))
    assert svc.get_presence("SWC-TEST-03").status == "ONLINE"
    assert [e.eventType for e in pub.events] == [
        "iot.device.online",
        "iot.device.offline",
        "iot.device.online",
    ]


def test_watchdog_startup_db_failure_recovery_and_graceful_cancellation(monkeypatch):
    calls = {"count": 0}

    def fake_eval():
        calls["count"] += 1
        if calls["count"] == 1:
            raise RuntimeError("temporary DB outage")
        return []

    from app.services.presence_service import presence_service as live_presence_svc
    monkeypatch.setattr(live_presence_svc, "evaluate_stale_devices", fake_eval)

    async def _run():
        task = asyncio.create_task(presence_stale_sweeper(0.02))
        await asyncio.sleep(0.09)
        assert not task.done(), "Watchdog must survive temporary DB failure"
        assert calls["count"] >= 2
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task

    asyncio.run(_run())
