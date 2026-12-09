"""HW01-CP3: Unit tests for Technician Installation existing-device attachment & PROVISION_DEVICE ACK."""
from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import HTTPException
import pytest

from app.repositories.technician_installation_repository import (
    InstallationStateError,
    compute_provisioning_revision,
)
from app.routes import technician_installation_routes as routes
from app.schemas.technician_installation import (
    TechnicianInstallationCreateRequest,
)


def _make_inst(
    *,
    tech_id,
    farm_id,
    zone_id,
    device_id=None,
    node_id="SWC-NODE-36C98D",
    status="REGISTERED",
    is_active=True,
    configuration=None,
    validation_report=None,
):
    now = datetime.now(timezone.utc).isoformat()
    return {
        "installation_id": uuid4(),
        "device_id": device_id or uuid4(),
        "node_id": node_id,
        "technician_id": tech_id,
        "farm_id": farm_id,
        "zone_id": zone_id,
        "name": "ESP32 Vật lý DHT22",
        "device_type": "ENVIRONMENT_MONITOR",
        "firmware_version": "v1.0.0",
        "ip_address": None,
        "is_active": is_active,
        "status": status,
        "configuration": configuration or {},
        "validation_report": validation_report or {},
        "farm_zone_linked": True,
        "created_at": now,
        "updated_at": now,
        "activated_at": now if status in {"ACTIVATED", "VALIDATED", "HANDED_OVER"} else None,
        "validated_at": now if status in {"VALIDATED", "HANDED_OVER"} else None,
        "handed_over_at": now if status == "HANDED_OVER" else None,
    }


def test_create_request_validation_requires_existing_or_node_id():
    with pytest.raises(Exception):
        TechnicianInstallationCreateRequest(farm_id=uuid4())

    req_existing = TechnicianInstallationCreateRequest(
        existing_device_id=uuid4(),
        farm_id=uuid4(),
    )
    assert req_existing.existing_device_id is not None
    assert req_existing.node_id is None


def test_attach_existing_device_and_cross_farm_denial(monkeypatch):
    tech_id = uuid4()
    farm_a = uuid4()
    farm_b = uuid4()
    zone_a = uuid4()
    owner_device_id = uuid4()
    user = {"id": str(tech_id), "roles": ["TECHNICIAN"]}

    monkeypatch.setattr(
        routes.user_repository,
        "is_farm_assigned_to_technician",
        lambda tid, fid: fid == str(farm_a),
    )
    monkeypatch.setattr(
        routes.user_repository,
        "get_farm_id_for_zone",
        lambda zid: str(farm_a) if zid == str(zone_a) else None,
    )

    attached = _make_inst(
        tech_id=tech_id,
        farm_id=farm_a,
        zone_id=zone_a,
        device_id=owner_device_id,
        is_active=True,
    )
    monkeypatch.setattr(
        routes.technician_installation_repository,
        "attach_existing_installation",
        lambda **kw: attached if kw["existing_device_id"] == owner_device_id and kw["farm_id"] == farm_a else None,
    )

    # Authorized existing-device attachment preserves UUID, node_id, and is_active=True
    res = routes.register_installation(
        TechnicianInstallationCreateRequest(
            existing_device_id=owner_device_id,
            farm_id=farm_a,
            zone_id=zone_a,
        ),
        current_user=user,
    )
    assert res["device_id"] == owner_device_id
    assert res["node_id"] == "SWC-NODE-36C98D"
    assert res["is_active"] is True

    # Unassigned / cross-farm technician denied with 403
    with pytest.raises(HTTPException) as exc_info:
        routes.register_installation(
            TechnicianInstallationCreateRequest(
                existing_device_id=owner_device_id,
                farm_id=farm_b,
            ),
            current_user=user,
        )
    assert exc_info.value.status_code == 403

    # Duplicate installation raises 409
    def _raise_dup(**_kw):
        raise InstallationStateError("An installation record already exists for this device")

    monkeypatch.setattr(
        routes.technician_installation_repository,
        "attach_existing_installation",
        _raise_dup,
    )
    with pytest.raises(HTTPException) as dup_exc:
        routes.register_installation(
            TechnicianInstallationCreateRequest(
                existing_device_id=owner_device_id,
                farm_id=farm_a,
            ),
            current_user=user,
        )
    assert dup_exc.value.status_code == 409


def test_activate_dispatches_provision_and_handles_partial_failure(monkeypatch):
    tech_id = uuid4()
    farm_id = uuid4()
    zone_id = uuid4()
    user = {"id": str(tech_id), "roles": ["TECHNICIAN"]}
    cfg = {"sampling_interval_sec": 5}
    inst = _make_inst(
        tech_id=tech_id,
        farm_id=farm_id,
        zone_id=zone_id,
        status="ACTIVATED",
        configuration=cfg,
    )
    rev = compute_provisioning_revision(
        farm_id=farm_id, zone_id=zone_id, node_id=inst["node_id"], configuration=cfg
    )

    recorded = {}
    monkeypatch.setattr(
        routes.technician_installation_repository,
        "begin_provisioning_dispatch",
        lambda iid, tid, allow_retry=False: (inst, rev),
    )

    def _record(iid, tid, **kw):
        recorded.clear()
        recorded.update(kw)
        out = dict(inst)
        out["validation_report"] = {"provisioning": kw}
        return out

    monkeypatch.setattr(
        routes.technician_installation_repository,
        "record_provisioning_dispatch_result",
        _record,
    )

    # Case 1: IoT dispatch succeeds -> PUBLISHED (NOT SUCCESS!)
    cmd_id = str(uuid4())
    dispatched_args = {}

    def _ok_dispatch(dev_id, **kw):
        dispatched_args["dev_id"] = dev_id
        dispatched_args.update(kw)
        return True, {"commandId": cmd_id, "status": "PUBLISHED", "expiresAt": "2026-12-08T15:00:00Z"}, None

    monkeypatch.setattr(routes.legacy_iot_adapter, "dispatch_provision_command", _ok_dispatch)
    out = routes.activate_installation(inst["installation_id"], current_user=user)
    assert dispatched_args["dev_id"] == "SWC-NODE-36C98D"
    assert dispatched_args["farm_id"] == str(farm_id)
    assert dispatched_args["zone_id"] == str(zone_id)
    assert recorded["status"] == "PUBLISHED"
    assert recorded["command_id"] == cmd_id
    assert out["status"] == "ACTIVATED"

    # Case 2: IoT dispatch fails (partial outage) -> DISPATCH_FAILED (safe recovery via retry)
    monkeypatch.setattr(
        routes.legacy_iot_adapter,
        "dispatch_provision_command",
        lambda *_a, **_kw: (False, None, "IoT Service unreachable"),
    )
    out_fail = routes.retry_installation_provisioning(inst["installation_id"], current_user=user)
    assert recorded["status"] == "DISPATCH_FAILED"
    assert recorded["command_id"] is None
    assert out_fail["status"] == "ACTIVATED"


@pytest.mark.parametrize(
    "case,cmd_resp,expected_passed,expected_reason",
    [
        ("pending", (True, {"commandId": "CID", "deviceId": "SWC-NODE-36C98D", "action": "PROVISION_DEVICE", "status": "PUBLISHED", "ackStatus": None}, None), False, "provision_ack_pending"),
        ("failed", (True, {"commandId": "CID", "deviceId": "SWC-NODE-36C98D", "action": "PROVISION_DEVICE", "status": "FAILED", "ackStatus": "FAILED"}, None), False, "provision_ack_failed"),
        ("timeout", (True, {"commandId": "CID", "deviceId": "SWC-NODE-36C98D", "action": "PROVISION_DEVICE", "status": "TIMEOUT", "ackStatus": None}, None), False, "provision_ack_timeout"),
        ("wrong_device", (True, {"commandId": "CID", "deviceId": "SWC-OTHER", "action": "PROVISION_DEVICE", "status": "SUCCESS", "ackStatus": "SUCCESS"}, None), False, "provision_ack_mismatch"),
        ("iot_down", (False, None, "IoT Service unreachable"), False, "provision_iot_unavailable"),
        ("success", (True, {"commandId": "CID", "deviceId": "SWC-NODE-36C98D", "action": "PROVISION_DEVICE", "status": "SUCCESS", "ackStatus": "SUCCESS", "ackMessage": "ok"}, None), True, None),
    ],
)
def test_validate_blocks_until_correlated_ack_success(monkeypatch, case, cmd_resp, expected_passed, expected_reason):
    tech_id = uuid4()
    farm_id = uuid4()
    zone_id = uuid4()
    user = {"id": str(tech_id), "roles": ["TECHNICIAN"]}
    cfg = {"sampling_interval_sec": 5}
    rev = compute_provisioning_revision(
        farm_id=farm_id, zone_id=zone_id, node_id="SWC-NODE-36C98D", configuration=cfg
    )
    inst = _make_inst(
        tech_id=tech_id,
        farm_id=farm_id,
        zone_id=zone_id,
        status="ACTIVATED",
        configuration=cfg,
        validation_report={"provisioning": {"status": "PUBLISHED", "command_id": "CID", "revision": rev}},
    )

    monkeypatch.setattr(routes.technician_installation_repository, "get_installation", lambda iid, tid: inst)
    monkeypatch.setattr(routes.legacy_iot_adapter, "get_devices_runtime_state", lambda ids: {"SWC-NODE-36C98D": {"status": "ONLINE"}})
    monkeypatch.setattr(routes.legacy_iot_adapter, "get_command_status", lambda cid: cmd_resp)
    monkeypatch.setattr(
        routes.technician_installation_repository,
        "save_validation_report",
        lambda iid, tid, passed, report: {**inst, "status": "VALIDATED" if passed else "ACTIVATED", "validation_report": report},
    )

    res = routes.validate_installation(inst["installation_id"], current_user=user)
    assert res.passed is expected_passed
    assert res.checks.provision_ack is expected_passed
    if expected_reason:
        assert expected_reason in res.failure_reasons
    else:
        assert res.failure_reasons == []
        assert res.installation.status == "VALIDATED"


def test_validate_rejects_stale_ack_after_config_change(monkeypatch):
    tech_id = uuid4()
    farm_id = uuid4()
    zone_id = uuid4()
    user = {"id": str(tech_id), "roles": ["TECHNICIAN"]}
    inst = _make_inst(
        tech_id=tech_id,
        farm_id=farm_id,
        zone_id=zone_id,
        status="ACTIVATED",
        configuration={"sampling_interval_sec": 15},  # changed config!
        validation_report={"provisioning": {"status": "SUCCESS", "command_id": "CID", "revision": "old-stale-rev"}},
    )
    monkeypatch.setattr(routes.technician_installation_repository, "get_installation", lambda iid, tid: inst)
    monkeypatch.setattr(routes.legacy_iot_adapter, "get_devices_runtime_state", lambda ids: {"SWC-NODE-36C98D": {"status": "ONLINE"}})
    monkeypatch.setattr(
        routes.technician_installation_repository,
        "save_validation_report",
        lambda iid, tid, passed, report: {**inst, "status": "VALIDATED" if passed else "ACTIVATED", "validation_report": report},
    )

    res = routes.validate_installation(inst["installation_id"], current_user=user)
    assert res.passed is False
    assert res.checks.provision_ack is False
    assert "provision_stale_ack" in res.failure_reasons
