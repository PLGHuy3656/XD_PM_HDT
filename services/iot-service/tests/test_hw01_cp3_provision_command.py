"""HW01-CP3: Unit tests for PROVISION_DEVICE command dispatch, ACK correlation, timeout & regression."""
from datetime import datetime, timedelta, timezone
import json

from app.repositories.command_repository import InMemoryCommandRepository
from app.services.ack_service import AckService
from app.services.command_service import DeviceCommandService


class _FakePublisher:
    def __init__(self, should_succeed: bool = True):
        self.should_succeed = should_succeed
        self.published: list[tuple[str, str]] = []

    def publish(self, topic: str, payload: str, qos: int = 1, retain: bool = False) -> bool:
        self.published.append((topic, payload))
        return self.should_succeed


def test_provision_device_publish_and_correlated_ack_success():
    repo = InMemoryCommandRepository()
    pub = _FakePublisher()
    svc = DeviceCommandService(repository=repo, publisher=pub)

    cmd = svc.send_provision_device_command(
        device_id="SWC-TEST-01",
        farm_id="a18d8eee-cb1a-4b00-b375-d505eb8128d7",
        zone_id="11d1ea50-ed24-45b8-9eb7-d538a214fe72",
        serial_number="SWC-TEST-01",
    )
    assert cmd.action == "PROVISION_DEVICE"
    assert cmd.status == "PUBLISHED"
    assert len(pub.published) == 1
    topic, raw_payload = pub.published[0]
    assert topic == "swiftlet/command/SWC-TEST-01"
    parsed = json.loads(raw_payload)
    assert parsed["commandId"] == cmd.command_id
    assert parsed["action"] == "PROVISION_DEVICE"
    assert parsed["farmId"] == "a18d8eee-cb1a-4b00-b375-d505eb8128d7"
    assert parsed["zoneId"] == "11d1ea50-ed24-45b8-9eb7-d538a214fe72"
    assert parsed["serialNumber"] == "SWC-TEST-01"
    assert parsed["expiresAt"]

    ack_raw = json.dumps({
        "commandId": cmd.command_id,
        "deviceId": "SWC-TEST-01",
        "status": "SUCCESS",
        "mode": "AUTO",
        "message": "Device provisioned in NVS; activation ready",
    })
    ack_svc = AckService(repository=repo)
    res = ack_svc.process_message("SWC-TEST-01", ack_raw)
    assert res.success is True
    assert res.command is not None
    assert res.command.status == "SUCCESS"
    assert res.command.ack_status == "SUCCESS"
    assert res.command.ack_message == "Device provisioned in NVS; activation ready"


def test_provision_device_ack_failed_and_device_mismatch_rejected():
    repo = InMemoryCommandRepository()
    pub = _FakePublisher()
    svc = DeviceCommandService(repository=repo, publisher=pub)

    cmd = svc.send_provision_device_command(
        device_id="SWC-TEST-02",
        farm_id="farm-1",
        zone_id="zone-1",
        serial_number="SWC-TEST-02",
    )

    # Wrong device ACK must not complete command
    wrong_dev_ack = json.dumps({
        "commandId": cmd.command_id,
        "deviceId": "SWC-OTHER",
        "status": "SUCCESS",
        "mode": "AUTO",
        "message": "spoofed",
    })
    ack_svc = AckService(repository=repo)
    wrong_res = ack_svc.process_message("SWC-OTHER", wrong_dev_ack)
    assert wrong_res.success is False
    assert svc.get_command(cmd.command_id).status == "PUBLISHED"

    # Matching device FAILED ACK transitions cleanly to FAILED
    fail_ack = json.dumps({
        "commandId": cmd.command_id,
        "deviceId": "SWC-TEST-02",
        "status": "FAILED",
        "mode": "AUTO",
        "message": "NVS write error",
    })
    fail_res = ack_svc.process_message("SWC-TEST-02", fail_ack)
    assert fail_res.success is True
    assert fail_res.command is not None
    assert fail_res.command.status == "FAILED"
    assert fail_res.command.ack_status == "FAILED"


def test_provision_device_timeout_transition():
    repo = InMemoryCommandRepository()
    pub = _FakePublisher()
    svc = DeviceCommandService(repository=repo, publisher=pub)

    cmd = svc.send_provision_device_command(
        device_id="SWC-TEST-03",
        farm_id="farm-1",
        zone_id="zone-1",
        serial_number="SWC-TEST-03",
    )
    future = datetime.now(timezone.utc) + timedelta(seconds=60)
    timed_out = svc.evaluate_command_timeouts(now=future)
    assert len(timed_out) == 1
    assert timed_out[0].command_id == cmd.command_id
    assert timed_out[0].status == "TIMEOUT"


def test_existing_relay_and_thresholds_regression():
    repo = InMemoryCommandRepository()
    pub = _FakePublisher()
    svc = DeviceCommandService(repository=repo, publisher=pub)

    c1 = svc.send_set_relay_command("SWC-TEST-04", "misting", 1)
    c2 = svc.send_update_thresholds_command("SWC-TEST-04", 29.0, 80.0, True)
    assert c1.action == "SET_RELAY" and c1.status == "PUBLISHED"
    assert c2.action == "UPDATE_THRESHOLDS" and c2.status == "PUBLISHED"
