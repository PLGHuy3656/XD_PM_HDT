from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.adapters.legacy_iot_adapter import legacy_iot_adapter
from app.core.dependencies import get_current_user
from app.repositories.technician_installation_repository import (
    DeviceAlreadyRegisteredError,
    InstallationStateError,
    compute_provisioning_revision,
    technician_installation_repository,
)
from app.repositories.user_repository import user_repository
from app.schemas.technician_installation import (
    TechnicianInstallationConfigurationRequest,
    TechnicianInstallationCreateRequest,
    TechnicianInstallationResponse,
    TechnicianInstallationValidationChecks,
    TechnicianInstallationValidationResponse,
)

router = APIRouter(
    prefix="/api/technicians/me/installations",
    tags=["Technician Installation"],
)


def _require_technician(current_user: dict) -> UUID:
    if "TECHNICIAN" not in (current_user.get("roles") or []):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Technician role required",
        )
    return UUID(str(current_user["id"]))


def _require_farm_assignment(technician_id: UUID, farm_id: UUID) -> None:
    if not user_repository.is_farm_assigned_to_technician(
        str(technician_id),
        str(farm_id),
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Farm is not actively assigned to this technician",
        )


def _get_installation_or_404(
    installation_id: UUID,
    technician_id: UUID,
) -> dict:
    installation = technician_installation_repository.get_installation(
        installation_id,
        technician_id,
    )
    if installation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installation not found in the technician's active farm scope",
        )
    return installation


def _translate_installation_error(exc: Exception) -> HTTPException:
    if isinstance(exc, DeviceAlreadyRegisteredError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        )
    if isinstance(exc, InstallationStateError):
        return HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=str(exc),
        )
    raise exc


@router.post(
    "",
    response_model=TechnicianInstallationResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Register an inactive device in an assigned farm and zone",
)
def register_installation(
    payload: TechnicianInstallationCreateRequest,
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    _require_farm_assignment(technician_id, payload.farm_id)

    if payload.zone_id is not None:
        zone_farm_id = user_repository.get_farm_id_for_zone(
            str(payload.zone_id),
        )
        if zone_farm_id is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Zone not found",
            )
        if zone_farm_id != str(payload.farm_id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Zone must belong to the selected farm",
            )

    try:
        if payload.existing_device_id is not None:
            installation = technician_installation_repository.attach_existing_installation(
                technician_id=technician_id,
                existing_device_id=payload.existing_device_id,
                farm_id=payload.farm_id,
                zone_id=payload.zone_id,
            )
        else:
            installation = technician_installation_repository.create_installation(
                technician_id=technician_id,
                node_id=str(payload.node_id),
                farm_id=payload.farm_id,
                zone_id=payload.zone_id,
                name=payload.name,
                device_type=payload.device_type,
                firmware_version=payload.firmware_version,
                ip_address=payload.ip_address,
            )
    except (DeviceAlreadyRegisteredError, InstallationStateError) as exc:
        raise _translate_installation_error(exc) from exc

    if installation is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Farm assignment changed, device not in farm scope, or requested location is invalid",
        )
    return installation


@router.get(
    "",
    response_model=list[TechnicianInstallationResponse],
    summary="List installations in the technician's active farm assignments",
)
def list_installations(
    farm_id: UUID | None = Query(default=None),
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    if farm_id is not None:
        _require_farm_assignment(technician_id, farm_id)
    return technician_installation_repository.list_installations(
        technician_id,
        farm_id,
    )


@router.get(
    "/{installation_id}",
    response_model=TechnicianInstallationResponse,
    summary="Get installation progress and device metadata",
)
def get_installation(
    installation_id: UUID,
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    return _get_installation_or_404(installation_id, technician_id)


@router.patch(
    "/{installation_id}/configuration",
    response_model=TechnicianInstallationResponse,
    summary="Save device configuration metadata before activation",
)
def save_installation_configuration(
    installation_id: UUID,
    payload: TechnicianInstallationConfigurationRequest,
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    try:
        installation = technician_installation_repository.save_configuration(
            installation_id,
            technician_id,
            payload.configuration,
        )
    except InstallationStateError as exc:
        raise _translate_installation_error(exc) from exc
    if installation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installation not found in the technician's active farm scope",
        )
    return installation


def _dispatch_provisioning_and_record(
    installation_id: UUID,
    technician_id: UUID,
    *,
    allow_retry: bool,
) -> dict:
    try:
        started = technician_installation_repository.begin_provisioning_dispatch(
            installation_id,
            technician_id,
            allow_retry=allow_retry,
        )
    except InstallationStateError as exc:
        raise _translate_installation_error(exc) from exc
    if started is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installation not found in the technician's active farm scope",
        )

    inst, revision = started
    # DB lock is released before HTTP/MQTT call; derive farmId, zoneId, serialNumber authoritatively.
    ok, resp, err = legacy_iot_adapter.dispatch_provision_command(
        inst["node_id"],
        farm_id=str(inst["farm_id"]),
        zone_id=str(inst["zone_id"]),
        serial_number=str(inst["node_id"]),
    )
    if ok and isinstance(resp, dict) and resp.get("commandId"):
        updated = technician_installation_repository.record_provisioning_dispatch_result(
            installation_id,
            technician_id,
            revision=revision,
            status=str(resp.get("status") or "PUBLISHED"),
            command_id=str(resp["commandId"]),
            expires_at=resp.get("expiresAt"),
            error=None,
        )
    else:
        updated = technician_installation_repository.record_provisioning_dispatch_result(
            installation_id,
            technician_id,
            revision=revision,
            status="DISPATCH_FAILED",
            command_id=None,
            expires_at=None,
            error=err or "Failed to dispatch PROVISION_DEVICE command to IoT Service",
        )
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installation not found in the technician's active farm scope",
        )
    return updated


@router.post(
    "/{installation_id}/activate",
    response_model=TechnicianInstallationResponse,
    summary="Activate a configured device and dispatch PROVISION_DEVICE over MQTT",
)
def activate_installation(
    installation_id: UUID,
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    return _dispatch_provisioning_and_record(
        installation_id,
        technician_id,
        allow_retry=False,
    )


@router.post(
    "/{installation_id}/provision",
    response_model=TechnicianInstallationResponse,
    summary="Retry PROVISION_DEVICE dispatch after FAILED, TIMEOUT, or DISPATCH_FAILED",
)
def retry_installation_provisioning(
    installation_id: UUID,
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    return _dispatch_provisioning_and_record(
        installation_id,
        technician_id,
        allow_retry=True,
    )


@router.post(
    "/{installation_id}/validate",
    response_model=TechnicianInstallationValidationResponse,
    summary="Verify activation, configuration, farm/zone link, connectivity, and correlated PROVISION_DEVICE ACK",
)
def validate_installation(
    installation_id: UUID,
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    installation = _get_installation_or_404(installation_id, technician_id)
    if installation["status"] != "ACTIVATED":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Only an activated installation can be validated",
        )

    lookup_identifiers = [str(installation["device_id"])]
    if installation.get("node_id"):
        node_key = str(installation["node_id"])
        if node_key not in lookup_identifiers:
            lookup_identifiers.append(node_key)
    runtime_states = legacy_iot_adapter.get_devices_runtime_state(
        lookup_identifiers,
    )

    current_revision = compute_provisioning_revision(
        farm_id=installation["farm_id"],
        zone_id=installation["zone_id"],
        node_id=installation["node_id"],
        configuration=installation["configuration"],
    )
    prev_report = dict(installation.get("validation_report") or {})
    prov = dict(prev_report.get("provisioning") or {})
    cmd_id = prov.get("command_id")
    provision_ack_ok = False
    provision_failure_reason: str | None = None

    if not cmd_id:
        provision_failure_reason = (
            "provision_dispatch_failed"
            if prov.get("status") == "DISPATCH_FAILED"
            else "provision_not_dispatched"
        )
    elif prov.get("revision") != current_revision:
        prov["status"] = "STALE_ACK"
        provision_failure_reason = "provision_stale_ack"
    else:
        ok, cmd_data, err = legacy_iot_adapter.get_command_status(str(cmd_id))
        if not ok or not isinstance(cmd_data, dict):
            prov["error"] = err or "Unable to query IoT command status"
            provision_failure_reason = "provision_iot_unavailable"
        else:
            cmd_status = str(cmd_data.get("status") or "").upper()
            ack_status = str(cmd_data.get("ackStatus") or "").upper()
            cmd_device = str(cmd_data.get("deviceId") or "")
            cmd_action = str(cmd_data.get("action") or "")
            cmd_corr_id = str(cmd_data.get("commandId") or "")
            prov["status"] = cmd_status or prov.get("status")
            prov["ack_status"] = cmd_data.get("ackStatus")
            prov["ack_message"] = cmd_data.get("ackMessage")
            prov["acknowledged_at"] = cmd_data.get("acknowledgedAt")

            if (
                cmd_corr_id == str(cmd_id)
                and cmd_device == str(installation["node_id"])
                and cmd_action == "PROVISION_DEVICE"
                and cmd_status == "SUCCESS"
                and ack_status == "SUCCESS"
            ):
                provision_ack_ok = True
            elif cmd_status in {"PENDING", "PUBLISHED"}:
                provision_failure_reason = "provision_ack_pending"
            elif cmd_status == "TIMEOUT":
                provision_failure_reason = "provision_ack_timeout"
            elif cmd_status in {"FAILED", "ERROR"} or ack_status in {"FAILED", "ERROR"}:
                provision_failure_reason = "provision_ack_failed"
            else:
                provision_failure_reason = "provision_ack_mismatch"

    checks = TechnicianInstallationValidationChecks(
        device_registered=True,
        device_activated=installation["is_active"],
        farm_zone_linked=installation["farm_zone_linked"],
        configuration_present=bool(installation["configuration"]),
        connectivity=any(key in runtime_states for key in lookup_identifiers),
        provision_ack=provision_ack_ok,
    )
    failure_reasons = [
        name
        for name, passed_flag in checks.model_dump().items()
        if not passed_flag
    ]
    if provision_failure_reason and provision_failure_reason not in failure_reasons:
        failure_reasons.append(provision_failure_reason)

    checked_at = datetime.now(timezone.utc).isoformat()
    report = {
        "checked_at": checked_at,
        "passed": not failure_reasons,
        "checks": checks.model_dump(),
        "failure_reasons": failure_reasons,
        "provisioning": prov,
    }

    try:
        updated_installation = (
            technician_installation_repository.save_validation_report(
                installation_id,
                technician_id,
                passed=not failure_reasons,
                report=report,
            )
        )
    except InstallationStateError as exc:
        raise _translate_installation_error(exc) from exc
    if updated_installation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installation not found in the technician's active farm scope",
        )

    return TechnicianInstallationValidationResponse(
        installation=updated_installation,
        passed=not failure_reasons,
        checked_at=checked_at,
        checks=checks,
        failure_reasons=failure_reasons,
    )


@router.post(
    "/{installation_id}/handover",
    response_model=TechnicianInstallationResponse,
    summary="Complete handover after installation validation passes",
)
def hand_over_installation(
    installation_id: UUID,
    current_user: dict = Depends(get_current_user),
):
    technician_id = _require_technician(current_user)
    try:
        installation = technician_installation_repository.hand_over_installation(
            installation_id,
            technician_id,
        )
    except InstallationStateError as exc:
        raise _translate_installation_error(exc) from exc
    if installation is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Installation not found in the technician's active farm scope",
        )
    return installation
