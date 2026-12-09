import re
import secrets
from typing import Callable

from app.repositories.device_repository import DeviceRepository, device_repository

NODE_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$")

ALLOWED_DEVICE_TYPES = frozenset({
    "ENVIRONMENT_MONITOR",
    "ENVIRONMENTAL",
    "CONTROLLER",
    "CAMERA",
    "ACTUATOR",
    "AUDIO_MONITOR",
})

MAX_NODE_ID_ALLOCATION_ATTEMPTS = 8


class NodeIdAllocationError(RuntimeError):
    """Raised when unique node_id allocation fails after exhausting retries."""


def generate_candidate_node_id(device_type: str) -> str:
    """Generate a canonical, MQTT-safe, firmware-compatible node_id candidate."""
    normalized_type = str(device_type or "").strip().upper()
    suffix = secrets.token_hex(3).upper()
    if normalized_type == "CAMERA":
        return f"CAM-{suffix}"
    return f"SWC-NODE-{suffix}"


class DeviceService:
    def __init__(
        self,
        repository: DeviceRepository | None = None,
        node_id_generator: Callable[[str], str] | None = None,
    ):
        self.repository = repository or device_repository
        self._node_id_generator = node_id_generator or generate_candidate_node_id

    def list_devices(self, farm_id: str | None = None, zone_id: str | None = None):
        return self.repository.list_devices(farm_id=farm_id, zone_id=zone_id)

    def get_device(self, device_id: str):
        if not device_id:
            raise ValueError("device_id is required")
        return self.repository.get_device_by_id(device_id)

    def get_internal_metadata(self, identifier: str) -> dict | None:
        if not identifier or not str(identifier).strip():
            raise ValueError("Device identifier cannot be empty")
        return self.repository.get_internal_device_metadata(identifier)

    def create_device(
        self,
        node_id: str | None,
        farm_uuid: str,
        zone_id: str | None = None,
        name: str | None = None,
        device_type: str = "ENVIRONMENT_MONITOR",
        firmware_version: str | None = None,
        ip_address: str | None = None,
    ):
        if not farm_uuid:
            raise ValueError("farm_id is required")

        normalized_type = str(device_type or "").strip().upper()
        if normalized_type not in ALLOWED_DEVICE_TYPES:
            raise ValueError(
                f"Unsupported device_type '{device_type}'. Allowed: {', '.join(sorted(ALLOWED_DEVICE_TYPES))}"
            )

        explicit_node_id = node_id.strip() if isinstance(node_id, str) and node_id.strip() else None
        if explicit_node_id is not None:
            if not NODE_ID_PATTERN.match(explicit_node_id):
                raise ValueError(
                    "Invalid node_id format: must be 3-64 chars (letters, digits, '.', '_', '-') starting with alphanumeric"
                )
            return self.repository.create_device(
                node_id=explicit_node_id,
                farm_uuid=farm_uuid,
                zone_id=zone_id,
                name=name,
                device_type=normalized_type,
                firmware_version=firmware_version,
                ip_address=ip_address,
            )

        # Concurrency-safe server-side allocation backed by DB UNIQUE constraint on devices.node_id
        for _ in range(MAX_NODE_ID_ALLOCATION_ATTEMPTS):
            candidate = self._node_id_generator(normalized_type)
            try:
                return self.repository.create_device(
                    node_id=candidate,
                    farm_uuid=farm_uuid,
                    zone_id=zone_id,
                    name=name,
                    device_type=normalized_type,
                    firmware_version=firmware_version,
                    ip_address=ip_address,
                )
            except ValueError as exc:
                if "already exists" in str(exc):
                    continue
                raise

        raise NodeIdAllocationError(
            f"Unable to allocate unique node_id after {MAX_NODE_ID_ALLOCATION_ATTEMPTS} attempts"
        )

    def update_device(
        self,
        device_id: str,
        name: str | None = None,
        device_type: str | None = None,
        zone_id: str | None = None,
        firmware_version: str | None = None,
        ip_address: str | None = None,
        is_active: bool | None = None,
    ):
        if not device_id:
            raise ValueError("device_id is required")
        return self.repository.update_device(
            device_id=device_id,
            name=name,
            device_type=device_type,
            zone_id=zone_id,
            firmware_version=firmware_version,
            ip_address=ip_address,
            is_active=is_active,
        )

    def delete_device(self, device_id: str) -> bool:
        if not device_id:
            raise ValueError("device_id is required")
        return self.repository.delete_device(device_id)


device_service = DeviceService()
