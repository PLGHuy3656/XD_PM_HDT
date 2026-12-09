"""Unit and concurrency tests for Management Service backend Node ID generation (INT06)."""
from __future__ import annotations

import concurrent.futures
import threading
import uuid
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException

from app.controllers.device_controller import DeviceController
from app.routes import device_routes
from app.schemas.device import DeviceCreateRequest
from app.services.device_service import (
    MAX_NODE_ID_ALLOCATION_ATTEMPTS,
    NODE_ID_PATTERN,
    DeviceService,
    NodeIdAllocationError,
)


class _InMemoryUniqueDeviceRepo:
    """Thread-safe fake repository enforcing the same UNIQUE(node_id) constraint as PostgreSQL."""

    def __init__(self, existing_node_ids: set[str] | None = None):
        self._lock = threading.Lock()
        self._by_node_id: dict[str, dict] = {}
        self._by_uuid: dict[str, dict] = {}
        for nid in existing_node_ids or set():
            rec = {
                "device_id": str(uuid.uuid4()),
                "node_id": nid,
                "farm_id": "farm-existing",
                "zone_id": None,
                "name": nid,
                "device_type": "ENVIRONMENT_MONITOR",
                "is_active": True,
                "status": "UNKNOWN",
            }
            self._by_node_id[nid] = rec
            self._by_uuid[rec["device_id"]] = rec

    def create_device(
        self,
        node_id: str,
        farm_uuid: str,
        zone_id: str | None = None,
        name: str | None = None,
        device_type: str = "ENVIRONMENT_MONITOR",
        firmware_version: str | None = None,
        ip_address: str | None = None,
    ) -> dict:
        clean = node_id.strip()
        with self._lock:
            if clean in self._by_node_id:
                raise ValueError(f"Device node_id '{clean}' already exists")
            dev_uuid = str(uuid.uuid4())
            rec = {
                "device_id": dev_uuid,
                "node_id": clean,
                "farm_id": farm_uuid,
                "zone_id": zone_id,
                "name": name,
                "device_type": device_type,
                "firmware_version": firmware_version,
                "ip_address": ip_address,
                "is_active": True,
                "status": "UNKNOWN",
            }
            self._by_node_id[clean] = rec
            self._by_uuid[dev_uuid] = rec
            return rec

    def update_device(self, device_id: str, **kwargs) -> dict | None:
        with self._lock:
            rec = self._by_uuid.get(device_id) or self._by_node_id.get(device_id)
            if not rec:
                return None
            for key, val in kwargs.items():
                if val is not None and key != "node_id":
                    rec[key] = val
            return rec


def test_create_device_without_node_id_generates_canonical_ids():
    repo = _InMemoryUniqueDeviceRepo(existing_node_ids={"SWC-DEMO-NODE-001", "CAM-01"})
    svc = DeviceService(repository=repo)

    env_dev = svc.create_device(
        node_id=None,
        farm_uuid="farm-1",
        zone_id="zone-2",
        name="ESP32 DHT22",
        device_type="ENVIRONMENT_MONITOR",
    )
    cam_dev = svc.create_device(
        node_id="",
        farm_uuid="farm-1",
        zone_id=None,
        name="Camera Entry",
        device_type="CAMERA",
    )

    assert env_dev["node_id"].startswith("SWC-NODE-")
    assert cam_dev["node_id"].startswith("CAM-")
    assert NODE_ID_PATTERN.match(env_dev["node_id"])
    assert NODE_ID_PATTERN.match(cam_dev["node_id"])
    assert env_dev["device_id"] != env_dev["node_id"]
    assert cam_dev["device_id"] != cam_dev["node_id"]
    # Existing identities remain preserved
    assert "SWC-DEMO-NODE-001" in repo._by_node_id
    assert "CAM-01" in repo._by_node_id


def test_concurrent_device_registration_allocates_unique_node_ids():
    repo = _InMemoryUniqueDeviceRepo()
    svc = DeviceService(repository=repo)

    def _register(i: int) -> str:
        created = svc.create_device(
            node_id=None,
            farm_uuid="farm-1",
            name=f"Node {i}",
            device_type="ENVIRONMENT_MONITOR",
        )
        return created["node_id"]

    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as pool:
        node_ids = list(pool.map(_register, range(30)))

    assert len(node_ids) == 30
    assert len(set(node_ids)) == 30


def test_collision_retries_then_succeeds():
    repo = _InMemoryUniqueDeviceRepo(existing_node_ids={"SWC-NODE-AAAAAA", "SWC-NODE-BBBBBB"})
    candidates = iter(["SWC-NODE-AAAAAA", "SWC-NODE-BBBBBB", "SWC-NODE-CCCCCC"])
    svc = DeviceService(repository=repo, node_id_generator=lambda _t: next(candidates))

    created = svc.create_device(
        node_id=None,
        farm_uuid="farm-1",
        name="Collision Recovery Node",
        device_type="ENVIRONMENT_MONITOR",
    )
    assert created["node_id"] == "SWC-NODE-CCCCCC"


def test_exhausted_collision_retries_returns_503():
    repo = _InMemoryUniqueDeviceRepo(existing_node_ids={"SWC-NODE-AAAAAA"})
    svc = DeviceService(repository=repo, node_id_generator=lambda _t: "SWC-NODE-AAAAAA")
    ctrl = DeviceController(service=svc)

    with pytest.raises(HTTPException) as exc_info:
        ctrl.create_device(
            node_id=None,
            farm_uuid="farm-1",
            name="Exhausted Node",
            device_type="ENVIRONMENT_MONITOR",
        )
    assert exc_info.value.status_code == 503
    assert str(MAX_NODE_ID_ALLOCATION_ATTEMPTS) in exc_info.value.detail


def test_explicit_node_id_backward_compatible_and_rejects_duplicate_409():
    repo = _InMemoryUniqueDeviceRepo(existing_node_ids={"SWC-DEMO-NODE-001"})
    svc = DeviceService(repository=repo)
    ctrl = DeviceController(service=svc)

    created = ctrl.create_device(
        node_id="SWC-EXPLICIT-01",
        farm_uuid="farm-1",
        name="Explicit Node",
        device_type="CONTROLLER",
    )
    assert created["node_id"] == "SWC-EXPLICIT-01"

    with pytest.raises(HTTPException) as dup_exc:
        ctrl.create_device(
            node_id="SWC-DEMO-NODE-001",
            farm_uuid="farm-1",
            name="Dup Node",
            device_type="ENVIRONMENT_MONITOR",
        )
    assert dup_exc.value.status_code == 409


def test_invalid_device_type_rejected_400():
    repo = _InMemoryUniqueDeviceRepo()
    ctrl = DeviceController(service=DeviceService(repository=repo))

    with pytest.raises(HTTPException) as exc_info:
        ctrl.create_device(
            node_id=None,
            farm_uuid="farm-1",
            name="Bad Type",
            device_type="UNKNOWN_GADGET",
        )
    assert exc_info.value.status_code == 400


def test_update_device_preserves_existing_node_id():
    repo = _InMemoryUniqueDeviceRepo(existing_node_ids={"SWC-DEMO-NODE-001"})
    svc = DeviceService(repository=repo)
    dev_uuid = repo._by_node_id["SWC-DEMO-NODE-001"]["device_id"]

    updated = svc.update_device(device_id=dev_uuid, name="Renamed Simulator")
    assert updated is not None
    assert updated["node_id"] == "SWC-DEMO-NODE-001"
    assert updated["name"] == "Renamed Simulator"


def test_create_device_route_emits_device_registered_event():
    payload = DeviceCreateRequest(
        farm_id="farm-1",
        zone_id="zone-1",
        name="Owner Physical ESP32",
        device_type="ENVIRONMENT_MONITOR",
    )
    assert payload.node_id is None

    fake_user = {"id": "owner-1", "roles": ["FARM_OWNER"]}
    fake_created = {
        "device_id": str(uuid.uuid4()),
        "node_id": "SWC-NODE-123ABC",
        "farm_id": "farm-1",
        "zone_id": "zone-1",
        "name": "Owner Physical ESP32",
        "device_type": "ENVIRONMENT_MONITOR",
        "status": "UNKNOWN",
    }

    with (
        patch.object(device_routes, "verify_farm_resource_access") as mock_rbac,
        patch.object(device_routes.user_repository, "resolve_farm_uuid", return_value="farm-1"),
        patch.object(device_routes.farm_repository, "get_farm_by_id", return_value={"id": "farm-1", "approval_status": "APPROVED"}),
        patch.object(device_routes.zone_repository, "get_zone_by_id", return_value={"id": "zone-1", "farm_id": "farm-1"}),
        patch.object(device_routes.device_controller, "create_device", return_value=fake_created) as mock_create,
        patch.object(device_routes.business_events, "device_registered") as mock_evt,
    ):
        res = device_routes.create_device(payload=payload, current_user=fake_user)

    assert res["node_id"] == "SWC-NODE-123ABC"
    mock_rbac.assert_called_once_with(fake_user, "farm-1")
    mock_create.assert_called_once()
    mock_evt.assert_called_once_with(fake_created, fake_user)
