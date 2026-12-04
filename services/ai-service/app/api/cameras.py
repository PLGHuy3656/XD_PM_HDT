"""Camera runtime status, latest detection, and latest count REST routes (CP5.3 Task 3, 4, 5, 6)."""
from __future__ import annotations

from dataclasses import replace
import hmac
from typing import List, Optional

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Path, Query, Response, status
from pydantic import Field

from app.config import is_internal_key_acceptable, settings
from app.dependencies import (
    get_runtime_manager,
    get_state_store,
    is_camera_registered,
)
from app.errors import (
    CAMERA_NOT_FOUND,
    COUNT_NOT_AVAILABLE,
    DETECTION_NOT_AVAILABLE,
    ErrorResponse,
    raise_ai_error,
)
from app.ports.metadata_resolver import default_camera_metadata_resolver
from app.runtime.manager import AIRuntimeManager
from app.runtime.state_store import InMemoryAIRuntimeStateStore
from app.schemas.canonical import (
    CameraRuntimeStatus,
    CanonicalModel,
    CountUpdate,
    DetectionResult,
)

router = APIRouter(prefix="/api/v1/ai/cameras", tags=["AI Cameras"])


class CountingLineSpec(CanonicalModel):
    start: tuple[float, float] = (0.10, 0.55)
    end: tuple[float, float] = (0.90, 0.55)


class CameraStartRequest(CanonicalModel):
    source: Optional[str] = Field(default=None, min_length=1)
    sourceType: str = Field(default="auto")
    countingLine: Optional[CountingLineSpec] = None
    insideSide: str = Field(default="positive")
    fps: float = Field(default=0.0, ge=0.0, le=120.0)
    maxFrames: int = Field(default=0, ge=0)
    farmId: Optional[str] = None
    zoneId: Optional[str] = None


@router.get(
    "",
    response_model=List[CameraRuntimeStatus],
    summary="List registered AI cameras and their current runtime status",
)
def list_cameras(
    farm_id: Optional[str] = Query(
        default=None,
        description="Optional farm identifier filter (matches camera metadata farmId)",
    ),
    farmId: Optional[str] = Query(
        default=None,
        description="Optional camelCase alias for farm_id filter",
    ),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> List[CameraRuntimeStatus]:
    """Return runtime status for registered cameras, optionally filtered by farmId.

    Note: This endpoint performs query filtering based on camera metadata (pipeline config
    and CameraMetadataResolver). Tenant authorization / RBAC is enforced at the API Gateway.
    """
    norm_snake = (farm_id or "").strip() or None
    norm_camel = (farmId or "").strip() or None
    if norm_snake and norm_camel and norm_snake != norm_camel:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Ambiguous or conflicting farm_id and farmId query parameters",
        )
    target_farm_id = norm_snake or norm_camel

    statuses_by_id = {s.cameraId: s for s in state_store.list_camera_statuses()}
    for cam_id in runtime_manager.list_camera_ids():
        if cam_id not in statuses_by_id:
            pipeline = runtime_manager.get_pipeline(cam_id)
            if pipeline is not None:
                state_store.record_status(pipeline.status)
                statuses_by_id[cam_id] = pipeline.status

    results: List[CameraRuntimeStatus] = []
    for cam_id in sorted(statuses_by_id.keys()):
        cam_status = statuses_by_id[cam_id]
        eff_farm_id = cam_status.farmId
        eff_zone_id = cam_status.zoneId

        if not eff_farm_id or not eff_zone_id:
            pipeline = runtime_manager.get_pipeline(cam_id)
            if pipeline is not None and getattr(pipeline, "camera_config", None) is not None:
                eff_farm_id = eff_farm_id or pipeline.camera_config.farm_id
                eff_zone_id = eff_zone_id or pipeline.camera_config.zone_id

        if not eff_farm_id or not eff_zone_id:
            resolved_farm, resolved_zone = default_camera_metadata_resolver.resolve(cam_id)
            eff_farm_id = eff_farm_id or resolved_farm
            eff_zone_id = eff_zone_id or resolved_zone

        if eff_farm_id != cam_status.farmId or eff_zone_id != cam_status.zoneId:
            cam_status = cam_status.model_copy(
                update={"farmId": eff_farm_id, "zoneId": eff_zone_id}
            )

        if target_farm_id is not None and eff_farm_id != target_farm_id:
            continue

        results.append(cam_status)

    return results


@router.get(
    "/analytics/counts-snapshot",
    summary="INT04-E1: Export recent canonical line-crossing CountUpdate records across active cameras for NiFi ETL",
)
def get_analytics_counts_snapshot(
    limit: int = Query(200, ge=1, le=500, description="Max count updates per camera to export"),
    includeDemo: bool = Query(False, description="Include DEMO_VIDEO / SAMPLE_15S counts if true"),
    x_internal_service_key: Optional[str] = Header(default=None, alias="X-Internal-Service-Key"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
):
    """Strictly exports canonical line-crossing CountUpdate deltas (never detection bounding-box counts).

    INT05-B Safety Gate: Demo video sessions (DEMO_VIDEO / SAMPLE_15S) are excluded from production
    NiFi ETL analytics snapshots by default unless includeDemo=True or AI_ANALYTICS_INCLUDE_DEMO_COUNTS=true.
    """
    _require_camera_control_auth(x_internal_service_key=x_internal_service_key)

    from app.repositories.camera_session_repository import is_demo_source_mode

    statuses_by_id = {s.cameraId: s for s in state_store.list_camera_statuses()}
    allow_demo = bool(includeDemo or settings.ai_analytics_include_demo_counts)
    persisted_cam_ids: list[str] = []
    count_repo = getattr(state_store, "_count_repository", None)
    if count_repo is not None and hasattr(count_repo, "list_camera_ids"):
        try:
            persisted_cam_ids = count_repo.list_camera_ids(include_demo=allow_demo)
        except Exception:
            persisted_cam_ids = []
    all_camera_ids = sorted(
        set(statuses_by_id.keys())
        | set(runtime_manager.list_camera_ids())
        | set(persisted_cam_ids)
    )

    items = []
    for cam_id in all_camera_ids:
        cam_status = statuses_by_id.get(cam_id)
        pipeline = runtime_manager.get_pipeline(cam_id)
        source_mode = (
            getattr(pipeline.camera_config, "source_mode", None)
            if pipeline is not None
            else (cam_status.sourceMode if cam_status is not None else None)
        )
        if not allow_demo and is_demo_source_mode(source_mode):
            continue

        is_healthy = True
        if cam_status is not None and cam_status.status in ("ERROR", "DEGRADED"):
            is_healthy = False
        elif (
            cam_status is not None
            and cam_status.status == "OFFLINE"
            and not is_demo_source_mode(source_mode)
            and source_mode != "UPLOADED_VIDEO"
        ):
            is_healthy = False

        fallback_farm = cam_status.farmId if cam_status else None
        fallback_zone = cam_status.zoneId if cam_status else None
        if not fallback_farm or not fallback_zone:
            meta_farm, meta_zone = default_camera_metadata_resolver.resolve(cam_id)
            fallback_farm = fallback_farm or meta_farm
            fallback_zone = fallback_zone or meta_zone

        history = state_store.get_count_history(cam_id, limit=limit, include_demo=allow_demo)
        for cu in history:
            if cu.deltaEntry == 0 and cu.deltaExit == 0:
                continue
            farm_id = cu.farmId or fallback_farm or "UNASSIGNED"
            zone_id = cu.zoneId or fallback_zone or "UNASSIGNED"
            items.append(
                {
                    "farm_id": str(farm_id),
                    "zone_id": str(zone_id),
                    "camera_id": str(cu.cameraId),
                    "frame_id": int(cu.frameId),
                    "recorded_at": cu.recordedAt,
                    "delta_entry": int(cu.deltaEntry),
                    "delta_exit": int(cu.deltaExit),
                    "is_coverage_healthy": is_healthy,
                }
            )
    return {"items": items}


@router.get(
    "/{cameraId}",
    response_model=CameraRuntimeStatus,
    responses={404: {"model": ErrorResponse}},
    summary="Get runtime status for a registered AI camera (Frontend alias)",
)
@router.get(
    "/{cameraId}/status",
    response_model=CameraRuntimeStatus,
    responses={404: {"model": ErrorResponse}},
    summary="Get technical runtime status for a registered AI camera",
)
def get_camera_status(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> CameraRuntimeStatus:
    # INT02: a pipeline owned by this process is the live source of truth (processedFrames/fps/lastFrameAt);
    # the state-store snapshot is only written on transitions and stays the fallback for other replicas.
    pipeline = runtime_manager.get_pipeline(cameraId)
    if pipeline is not None:
        live = pipeline.status
        if live.status in ("STARTING", "ONLINE", "DEGRADED"):
            return live

    status = state_store.get_camera_status(cameraId)
    if status is not None:
        return status

    if pipeline is not None:
        state_store.record_status(pipeline.status)
        return pipeline.status

    raise_ai_error(
        404,
        CAMERA_NOT_FOUND,
        f"Camera '{cameraId}' is not registered in AI runtime.",
    )


@router.get(
    "/{cameraId}/detections/latest",
    response_model=DetectionResult,
    response_model_by_alias=True,
    responses={404: {"model": ErrorResponse}},
    summary="Get latest canonical DetectionResult for a camera",
)
def get_latest_detection(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> DetectionResult:
    if not is_camera_registered(cameraId, runtime_manager, state_store):
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )

    latest = state_store.get_latest_detection(cameraId)
    if latest is None:
        raise_ai_error(
            404,
            DETECTION_NOT_AVAILABLE,
            f"No detection result has been produced yet for camera '{cameraId}'.",
        )
    return latest


@router.get(
    "/{cameraId}/counts/latest",
    response_model=CountUpdate,
    responses={404: {"model": ErrorResponse}},
    summary="Get latest canonical CountUpdate for a camera",
)
def get_latest_count(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> CountUpdate:
    latest = state_store.get_latest_count(cameraId)
    if latest is not None:
        return latest

    if not is_camera_registered(cameraId, runtime_manager, state_store):
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )

    raise_ai_error(
        404,
        COUNT_NOT_AVAILABLE,
        f"No count update has been produced yet for camera '{cameraId}'.",
    )


@router.get(
    "/{cameraId}/counts",
    response_model=List[CountUpdate],
    responses={404: {"model": ErrorResponse}},
    summary="List recent durable CountUpdate history for a camera (CP8.2)",
)
def list_camera_counts(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    limit: int = Query(
        default=100,
        ge=1,
        le=500,
        description="Maximum number of count records to return",
    ),
    startTime: Optional[str] = Query(
        default=None,
        description="Optional ISO-8601 UTC start time filter",
    ),
    endTime: Optional[str] = Query(
        default=None,
        description="Optional ISO-8601 UTC end time filter",
    ),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> List[CountUpdate]:
    if not is_camera_registered(cameraId, runtime_manager, state_store):
        # Also allow querying historical counts if durable records exist for cameraId
        history = state_store.list_count_updates(
            camera_id=cameraId,
            limit=limit,
            start_time=startTime,
            end_time=endTime,
        )
        if not history:
            raise_ai_error(
                404,
                CAMERA_NOT_FOUND,
                f"Camera '{cameraId}' is not registered in AI runtime.",
            )
        return history

    return state_store.list_count_updates(
        camera_id=cameraId,
        limit=limit,
        start_time=startTime,
        end_time=endTime,
    )


def _require_camera_control_auth(
    x_internal_service_key: Optional[str] = Header(default=None, alias="X-Internal-Service-Key"),
) -> None:
    """Enforce internal service-key auth on camera write operations when enabled."""
    if not settings.ai_camera_control_require_auth:
        return
    configured_key = (settings.ai_internal_service_key or "").strip()
    if not is_internal_key_acceptable(configured_key):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="AI camera control auth is enabled but AI_INTERNAL_SERVICE_KEY is not properly provisioned",
        )
    if not x_internal_service_key or not hmac.compare_digest(
        x_internal_service_key.strip(), configured_key
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid or missing X-Internal-Service-Key for camera control operation",
        )


@router.post(
    "/{cameraId}/start",
    response_model=CameraRuntimeStatus,
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    summary="Start processing loop for a registered or dynamically provisioned AI camera",
)
def start_camera(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    payload: Optional[CameraStartRequest] = Body(default=None),
    _: None = Depends(_require_camera_control_auth),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> CameraRuntimeStatus:
    if payload is not None and payload.source is not None:
        line = (
            (payload.countingLine.start, payload.countingLine.end)
            if payload.countingLine is not None
            else ((0.10, 0.55), (0.90, 0.55))
        )
        runtime_manager.prepare_camera_source(
            camera_id=cameraId,
            source=payload.source,
            source_type=payload.sourceType,
            line=line,
            inside_side=payload.insideSide,
            fps=payload.fps,
            farm_id=payload.farmId,
            zone_id=payload.zoneId,
        )
        return runtime_manager.start_camera(cameraId, max_frames=payload.maxFrames)

    try:
        if payload is not None and (payload.farmId is not None or payload.zoneId is not None):
            pipeline = runtime_manager.get_pipeline(cameraId)
            if pipeline is not None:
                eff_farm = payload.farmId if payload.farmId is not None else pipeline.camera_config.farm_id
                eff_zone = payload.zoneId if payload.zoneId is not None else pipeline.camera_config.zone_id
                pipeline.camera_config = replace(
                    pipeline.camera_config,
                    farm_id=eff_farm,
                    zone_id=eff_zone,
                )
                if eff_farm and eff_zone:
                    default_camera_metadata_resolver.set_camera_metadata(cameraId, eff_farm, eff_zone)
        max_frames = payload.maxFrames if payload is not None else 0
        return runtime_manager.start_camera(cameraId, max_frames=max_frames)
    except KeyError:
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )


@router.post(
    "/{cameraId}/stop",
    response_model=CameraRuntimeStatus,
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    summary="Stop processing loop for a registered AI camera",
)
def stop_camera(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    _: None = Depends(_require_camera_control_auth),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> CameraRuntimeStatus:
    try:
        return runtime_manager.stop_camera(cameraId)
    except KeyError:
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )


@router.post(
    "/{cameraId}/counts/reset",
    response_model=CountUpdate,
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    summary="Reset counting window and counts to 0 for a camera",
)
def reset_camera_counts(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    _: None = Depends(_require_camera_control_auth),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> CountUpdate:
    try:
        return runtime_manager.reset_camera_counts(cameraId)
    except KeyError:
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )


@router.get(
    "/{cameraId}/counts/history",
    response_model=List[CountUpdate],
    responses={404: {"model": ErrorResponse}},
    summary="Get count updates history for a camera (newest first)",
)
def get_count_history(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    limit: int = Query(20, ge=1, le=100, description="Max count history records to return"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> List[CountUpdate]:
    if not is_camera_registered(cameraId, runtime_manager, state_store):
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )
    return state_store.get_count_history(cameraId, limit=limit)


class CameraFilterRequest(CanonicalModel):
    strict: bool = Field(default=False)


@router.get(
    "/{cameraId}/frame.jpg",
    responses={404: {"model": ErrorResponse}},
    summary="INT05-B: Get latest JPEG frame from an active camera pipeline (header-authenticated, no query JWT)",
)
def get_latest_camera_frame_jpeg(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> Response:
    pipeline = runtime_manager.get_pipeline(cameraId)
    if pipeline is None:
        if not is_camera_registered(cameraId, runtime_manager, state_store):
            raise_ai_error(
                404,
                CAMERA_NOT_FOUND,
                f"Camera '{cameraId}' is not registered in AI runtime.",
            )
        raise_ai_error(
            404,
            DETECTION_NOT_AVAILABLE,
            f"No active frame pipeline for camera '{cameraId}'.",
        )
    jpeg = pipeline.get_latest_jpeg()
    if not jpeg:
        raise_ai_error(
            404,
            DETECTION_NOT_AVAILABLE,
            f"No JPEG frame available yet for camera '{cameraId}'.",
        )
    return Response(
        content=jpeg,
        media_type="image/jpeg",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0"},
    )


@router.post(
    "/{cameraId}/filter",
    responses={403: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    summary="INT05-A: Toggle live strict anti-noise filter mode for an active camera pipeline",
)
def set_camera_filter_mode(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    payload: CameraFilterRequest = Body(...),
    _: None = Depends(_require_camera_control_auth),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> dict:
    pipeline = runtime_manager.get_pipeline(cameraId)
    if pipeline is None:
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )
    runtime_manager.set_camera_strict(cameraId, payload.strict)
    return {"cameraId": cameraId, "strict": bool(payload.strict)}

