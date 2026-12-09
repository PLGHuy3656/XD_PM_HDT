from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.security import require_internal_service

from app.mqtt.topics import TopicParseError
from app.routes.dependencies import (
    get_command_service,
    get_presence_service,
    get_telemetry_service,
)
from app.schemas.api import (
    CommandResponse,
    ConfigCommandRequest,
    PresenceResponse,
    ProvisionCommandRequest,
    RelayCommandRequest,
    TelemetryResponse,
)
from app.schemas.diagnostics import (
    AdminDeviceRegistryItem,
    DeviceDiagnosticDetail,
    DiagnosticSummary,
    InstallationChecklistResponse,
    ProvisionDeviceRequest,
)
from app.services.command_service import DeviceCommandService
from app.services.diagnostics_service import (
    DiagnosticsService,
    default_diagnostics_service,
)
from app.services.presence_service import DevicePresenceService
from app.services.telemetry_service import TelemetryService

# INT01-R1: every IoT API route requires the internal service key (Gateway/Management only).
router = APIRouter(
    prefix="/api/iot",
    tags=["IoT"],
    dependencies=[Depends(require_internal_service)],
)


@router.get(
    "/devices/{device_id}/telemetry/latest",
    response_model=TelemetryResponse,
    summary="Get latest normalized telemetry for a device",
)
def get_latest_telemetry(
    device_id: str,
    svc: TelemetryService = Depends(get_telemetry_service),
) -> TelemetryResponse:
    telemetry = svc.get_latest(device_id)
    if telemetry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No telemetry found for device '{device_id}'",
        )
    return TelemetryResponse.from_domain(telemetry)


@router.get(
    "/devices/{device_id}/telemetry",
    response_model=list[TelemetryResponse],
    summary="List recent telemetry history for a device (prototype in-memory store)",
)
def list_telemetry_history(
    device_id: str,
    limit: int = Query(default=50, ge=1, le=500, description="Maximum records to return (1..500)"),
    svc: TelemetryService = Depends(get_telemetry_service),
) -> list[TelemetryResponse]:
    records = svc.list_by_device(device_id, limit=limit)
    return [TelemetryResponse.from_domain(rec) for rec in records]


@router.get(
    "/farms/{farm_id}/telemetry/latest",
    response_model=TelemetryResponse,
    summary="Get latest normalized telemetry for a farm",
)
def get_latest_farm_telemetry(
    farm_id: str,
    svc: TelemetryService = Depends(get_telemetry_service),
) -> TelemetryResponse:
    if not farm_id or not farm_id.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid farm_id parameter",
        )
    telemetry = svc.get_latest_by_farm(farm_id.strip())
    if telemetry is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No telemetry found for farm '{farm_id}'",
        )
    return TelemetryResponse.from_domain(telemetry)


@router.get(
    "/farms/{farm_id}/telemetry",
    response_model=list[TelemetryResponse],
    summary="List recent telemetry history for a farm",
)
def list_farm_telemetry_history(
    farm_id: str,
    limit: int = Query(default=50, ge=1, le=500, description="Maximum records to return (1..500)"),
    svc: TelemetryService = Depends(get_telemetry_service),
) -> list[TelemetryResponse]:
    if not farm_id or not farm_id.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid farm_id parameter",
        )
    records = svc.list_by_farm(farm_id.strip(), limit=limit)
    return [TelemetryResponse.from_domain(rec) for rec in records]


@router.get(
    "/devices/presence",
    response_model=list[PresenceResponse],
    summary="List runtime presence states for all tracked devices",
)
def list_device_presence(
    svc: DevicePresenceService = Depends(get_presence_service),
) -> list[PresenceResponse]:
    records = svc.list_all()
    return [PresenceResponse.from_domain(rec) for rec in records]


@router.get(
    "/analytics/telemetry-snapshot",
    summary="INT04: export latest telemetry snapshot across active devices for NiFi Analytics ETL",
)
def get_analytics_telemetry_snapshot(
    presence_svc: DevicePresenceService = Depends(get_presence_service),
    telemetry_svc: TelemetryService = Depends(get_telemetry_service),
):
    from app.domain_events.metadata_resolver import default_metadata_resolver

    items = []
    for p in presence_svc.list_all():
        rec = telemetry_svc.get_latest(p.device_id)
        if rec is None:
            continue
        meta = default_metadata_resolver.resolve(p.device_id)
        farm_id = rec.farm_id or (meta.farm_id if meta else None)
        zone_id = meta.zone_id if meta else None
        if not farm_id or not zone_id:
            continue
        items.append(
            {
                "farm_id": str(farm_id),
                "zone_id": str(zone_id),
                "device_id": str(rec.device_id),
                "recorded_at": rec.received_at.isoformat(),
                "temperature": rec.metrics.temperature,
                "humidity": rec.metrics.humidity,
                "co2": rec.metrics.co2,
                "lux": rec.metrics.lux,
                "audio_rms": rec.metrics.audioRms,
                "has_data_gaps": False,
            }
        )
    return {"items": items}


@router.get(
    "/devices/{device_id}/presence",
    response_model=PresenceResponse,
    summary="Get current runtime presence state for a specific device",
)
def get_device_presence(
    device_id: str,
    svc: DevicePresenceService = Depends(get_presence_service),
) -> PresenceResponse:
    presence = svc.get_presence(device_id)
    if presence is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Presence not found for device '{device_id}'",
        )
    return PresenceResponse.from_domain(presence)


def _ensure_registered_command_target(device_id: str) -> None:
    """INT01-R1 defense in depth: never publish a command to a node_id Management does not know.

    Enforced whenever the authoritative Management lookup is configured (INT01/production).
    Fail-closed: unregistered/inactive device or unreachable Management -> no MQTT publish.
    """
    from app.config import settings as _settings
    from app.domain_events.metadata_resolver import default_metadata_resolver

    if not (_settings.management_service_url or "").strip():
        return  # offline unit-test mode (no authoritative registry configured)
    if default_metadata_resolver.resolve(device_id) is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Device '{device_id}' is not a registered active device",
        )


@router.post(
    "/devices/{device_id}/commands/relay",
    response_model=CommandResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Issue manual SET_RELAY actuator command to a device",
)
def create_relay_command(
    device_id: str,
    body: RelayCommandRequest,
    svc: DeviceCommandService = Depends(get_command_service),
) -> CommandResponse:
    _ensure_registered_command_target(device_id)
    try:
        cmd = svc.send_set_relay_command(
            device_id=device_id,
            target=body.target,
            state=body.state,
        )
    except (TopicParseError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return CommandResponse.from_domain(cmd)


@router.post(
    "/devices/{device_id}/commands/config",
    response_model=CommandResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Issue UPDATE_THRESHOLDS environmental configuration command to a device",
)
def create_config_command(
    device_id: str,
    body: ConfigCommandRequest,
    svc: DeviceCommandService = Depends(get_command_service),
) -> CommandResponse:
    _ensure_registered_command_target(device_id)
    try:
        cmd = svc.send_update_thresholds_command(
            device_id=device_id,
            target_temp=body.targetTemp,
            target_hum=body.targetHum,
            is_auto_mode=body.isAutoMode,
        )
    except (TopicParseError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return CommandResponse.from_domain(cmd)


@router.post(
    "/devices/{device_id}/commands/provision",
    response_model=CommandResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Issue PROVISION_DEVICE command to a device (internal authenticated Management->IoT)",
)
def create_provision_command(
    device_id: str,
    body: ProvisionCommandRequest,
    svc: DeviceCommandService = Depends(get_command_service),
) -> CommandResponse:
    _ensure_registered_command_target(device_id)
    try:
        cmd = svc.send_provision_device_command(
            device_id=device_id,
            farm_id=body.farmId,
            zone_id=body.zoneId,
            serial_number=body.serialNumber,
        )
    except (TopicParseError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc
    return CommandResponse.from_domain(cmd)


@router.get(
    "/commands/{command_id}",
    response_model=CommandResponse,
    summary="Query the lifecycle state of a specific command",
)
def get_command_state(
    command_id: str,
    svc: DeviceCommandService = Depends(get_command_service),
) -> CommandResponse:
    cmd = svc.get_command(command_id)
    if cmd is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Command '{command_id}' not found",
        )
    return CommandResponse.from_domain(cmd)


# --- Provisioning, Installation & Diagnostics Routes ---

@router.get(
    "/devices/registry-summary",
    response_model=list[AdminDeviceRegistryItem],
    summary="Get overview of all registered devices with provisioning status for Administrator",
)
def get_registry_summary() -> list[AdminDeviceRegistryItem]:
    return default_diagnostics_service.get_admin_registry_summary()


@router.get(
    "/diagnostics/summary",
    response_model=DiagnosticSummary,
    summary="Get aggregate health and diagnostic counts for Technician Dashboard",
)
def get_diagnostics_summary() -> DiagnosticSummary:
    return default_diagnostics_service.get_diagnostic_summary()


@router.get(
    "/devices/{device_id}/diagnostics",
    response_model=DeviceDiagnosticDetail,
    summary="Get detailed technical diagnostic signals for a device (Technician)",
)
def get_device_diagnostics(device_id: str) -> DeviceDiagnosticDetail:
    diag = default_diagnostics_service.get_device_diagnostics(device_id)
    if diag is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Device '{device_id}' not found",
        )
    return diag


@router.get(
    "/devices/{device_id}/installation-checklist",
    response_model=InstallationChecklistResponse,
    summary="Check installation and readiness checklist for a device (Technician)",
)
def get_installation_checklist(device_id: str) -> InstallationChecklistResponse:
    return default_diagnostics_service.get_installation_checklist(device_id)


@router.post(
    "/devices/{device_id}/provision",
    status_code=status.HTTP_200_OK,
    summary="Provision and assign a device to a farm and zone (Technician)",
)
def provision_device(device_id: str, body: ProvisionDeviceRequest):
    return default_diagnostics_service.provision_device(device_id, body)




# =============================================================================
# INT05-R3 FR-ALT-07: predator alarm automation (service/admin only: internal key enforced by this router)
# =============================================================================
from pydantic import BaseModel, ConfigDict, Field  # noqa: E402


class PredatorAlarmPolicyRequest(BaseModel):
    """Every operating value is mandatory: the SRS defines none, so nothing is defaulted."""
    model_config = ConfigDict(extra="forbid")
    enabled: bool
    maxActivationSeconds: int = Field(..., ge=1, le=3600)
    cooldownSeconds: int = Field(..., ge=0)
    manualOverrideSeconds: int = Field(..., ge=0)
    minConfidence: float = Field(..., ge=0, le=1)
    updatedBy: str | None = Field(default=None, max_length=100)


class PredatorAlarmStopRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    farmId: str | None = Field(default=None, max_length=64)
    requestedBy: str | None = Field(default=None, max_length=100)


@router.put("/predator-alarm/policies/{farm_id}/{device_id}", summary="Opt a device in/out of predator alarm automation")
def put_predator_alarm_policy(farm_id: str, device_id: str, body: PredatorAlarmPolicyRequest):
    from app.services.predator_alarm_service import Policy, get_predator_alarm_service

    try:
        get_predator_alarm_service().upsert_policy(
            Policy(farm_id, device_id, body.enabled, body.maxActivationSeconds, body.cooldownSeconds,
                   body.manualOverrideSeconds, body.minConfidence), body.updatedBy)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))
    return {"farmId": farm_id, "deviceId": device_id, **body.model_dump()}


@router.get("/predator-alarm/policies", summary="List predator alarm policies")
def list_predator_alarm_policies(farm_id: str | None = Query(default=None, alias="farmId", max_length=64)):
    from app.services.predator_alarm_service import get_predator_alarm_service

    return get_predator_alarm_service().list_policies(farm_id)


@router.post("/predator-alarm/emergency-stop", summary="Disable automation and switch active alarms OFF now")
def predator_alarm_emergency_stop(body: PredatorAlarmStopRequest):
    from app.services.predator_alarm_service import get_predator_alarm_service

    return get_predator_alarm_service().emergency_stop(body.farmId, body.requestedBy)


@router.get("/predator-alarm/audit", summary="Predator alarm decision audit with command ACK status")
def list_predator_alarm_audit(farm_id: str | None = Query(default=None, alias="farmId", max_length=64),
                              limit: int = Query(default=50, ge=1, le=500)):
    from app.services.predator_alarm_service import get_predator_alarm_service

    return get_predator_alarm_service().list_audit(farm_id, limit)
