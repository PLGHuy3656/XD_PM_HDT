"""Camera runtime status, latest detection, and latest count REST routes (CP5.3 Task 3, 4, 5, 6)."""
from __future__ import annotations

import asyncio
from dataclasses import replace
import hmac
from pathlib import Path as FilePath
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Path, Query, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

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
    modelPath: Optional[str] = Field(default=None)
    countingLine: Optional[CountingLineSpec] = None
    insideSide: str = Field(default="positive")
    repeat: int = Field(default=1, ge=1, le=500)
    fps: float = Field(default=0.0, ge=0.0, le=120.0)
    maxFrames: int = Field(default=0, ge=0)
    farmId: Optional[str] = None
    zoneId: Optional[str] = None
    strict: bool = Field(default=False)


@router.get(
    "",
    response_model=List[CameraRuntimeStatus],
    summary="List registered AI cameras and their current runtime status",
)
def list_cameras(
    farm_id: Optional[str] = Query(default=None, description="Optional farm ID filter"),
    farmId: Optional[str] = Query(default=None, description="Optional camelCase alias for farm_id"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> List[CameraRuntimeStatus]:
    """Return runtime status for registered cameras, optionally filtered by farm_id."""
    statuses_by_id = {s.cameraId: s for s in state_store.list_camera_statuses()}
    for cam_id in runtime_manager.list_camera_ids():
        if cam_id not in statuses_by_id:
            pipeline = runtime_manager.get_pipeline(cam_id)
            if pipeline is not None:
                state_store.record_status(pipeline.status)
                statuses_by_id[cam_id] = pipeline.status

    effective_farm_id = (farm_id or farmId or "").strip() or None
    results: List[CameraRuntimeStatus] = []
    for k in sorted(statuses_by_id.keys()):
        st = statuses_by_id[k]
        if st.farmId is None or st.zoneId is None:
            resolved_farm, resolved_zone = default_camera_metadata_resolver.resolve(st.cameraId)
            if resolved_farm is not None or resolved_zone is not None:
                st = st.model_copy(
                    update={
                        "farmId": st.farmId or resolved_farm,
                        "zoneId": st.zoneId or resolved_zone,
                    }
                )
        if effective_farm_id is not None and st.farmId != effective_farm_id:
            continue
        results.append(st)
    return results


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
    status = state_store.get_camera_status(cameraId)
    if status is not None:
        return status

    pipeline = runtime_manager.get_pipeline(cameraId)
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


def _resolve_media_path(raw: str) -> str:
    clean = raw.strip()
    if clean.lower().startswith(("rtsp://", "http://", "https://")) or clean.isdigit():
        return clean
    from app.config import AI_PIPELINE_DIR, REPO_ROOT

    candidate = FilePath(clean)
    if candidate.is_absolute():
        return str(candidate)
    if (REPO_ROOT / clean).exists():
        return str((REPO_ROOT / clean).resolve())
    if clean.startswith("ai-pipeline/"):
        sub = clean.removeprefix("ai-pipeline/")
        if (AI_PIPELINE_DIR / sub).exists():
            return str((AI_PIPELINE_DIR / sub).resolve())
    if (AI_PIPELINE_DIR / clean).exists():
        return str((AI_PIPELINE_DIR / clean).resolve())
    return clean


@router.get(
    "/{cameraId}/stream",
    responses={
        404: {"model": ErrorResponse},
        503: {"model": ErrorResponse},
    },
    summary="Live MJPEG video stream for a registered AI camera",
)
async def stream_camera_mjpeg(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
    state_store: InMemoryAIRuntimeStateStore = Depends(get_state_store),
) -> StreamingResponse:
    pipeline = runtime_manager.get_pipeline(cameraId)
    if pipeline is None:
        if not is_camera_registered(cameraId, runtime_manager, state_store):
            raise_ai_error(
                404,
                CAMERA_NOT_FOUND,
                f"Camera '{cameraId}' is not registered in AI runtime.",
            )
        raise_ai_error(
            503,
            "FRAME_NOT_AVAILABLE",
            f"No live pipeline active for camera '{cameraId}'.",
        )

    initial_jpeg = pipeline.get_latest_jpeg()
    if initial_jpeg is None and pipeline._source is not None:
        for _ in range(30):
            await asyncio.sleep(0.1)
            initial_jpeg = pipeline.get_latest_jpeg()
            if initial_jpeg is not None or pipeline.status.status in ("OFFLINE", "ERROR"):
                break
    if initial_jpeg is None:
        raise_ai_error(
            503,
            "FRAME_NOT_AVAILABLE",
            f"No live frame available yet for camera '{cameraId}'.",
        )

    async def _mjpeg_generator():
        last_sent: Optional[bytes] = None
        while True:
            current_pipeline = runtime_manager.get_pipeline(cameraId)
            if current_pipeline is None:
                break
            jpeg = current_pipeline.get_latest_jpeg()
            if jpeg is None:
                if current_pipeline.status.status == "OFFLINE":
                    break
            elif jpeg is not last_sent:
                last_sent = jpeg
                yield (
                    b"--frame\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    b"Content-Length: "
                    + str(len(jpeg)).encode("ascii")
                    + b"\r\n\r\n"
                    + jpeg
                    + b"\r\n"
                )
            await asyncio.sleep(1.0 / 12.0)

    return StreamingResponse(
        _mjpeg_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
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
        resolved_source = _resolve_media_path(payload.source)
        resolved_model = _resolve_media_path(payload.modelPath) if payload.modelPath else None
        is_live_stream = resolved_source.lower().startswith(("rtsp://", "http://", "https://"))
        effective_repeat = 1 if is_live_stream else payload.repeat
        effective_fps = 0.0 if is_live_stream else payload.fps

        runtime_manager.prepare_camera_source(
            camera_id=cameraId,
            source=resolved_source,
            source_type=payload.sourceType,
            model_path=resolved_model,
            repeat=effective_repeat,
            fps=effective_fps,
            line=line,
            inside_side=payload.insideSide,
            farm_id=payload.farmId,
            zone_id=payload.zoneId,
            strict=payload.strict,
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


class CameraFilterRequest(BaseModel):
    strict: bool = Field(default=False)


@router.post(
    "/{cameraId}/filter",
    summary="Toggle live strict anti-noise filter mode for an AI camera",
)
def set_camera_filter(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    payload: CameraFilterRequest = Body(...),
    _: None = Depends(_require_camera_control_auth),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> Dict[str, Any]:
    applied = runtime_manager.set_camera_strict(cameraId, payload.strict)
    return {
        "cameraId": cameraId,
        "strict": payload.strict,
        "applied": applied,
    }


@router.post(
    "/{cameraId}/frame",
    response_model=DetectionResult,
    response_model_by_alias=True,
    summary="Push a single JPEG frame from browser webcam through the real AI CameraPipeline",
)
async def push_camera_frame(
    request: Request,
    cameraId: str = Path(..., description="Canonical camera identifier"),
    strict: bool = Query(default=False, description="Enable stricter anti-noise confidence thresholds"),
    _: None = Depends(_require_camera_control_auth),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> DetectionResult:
    import cv2
    import numpy as np

    content_type = (request.headers.get("content-type") or "").lower()
    raw_bytes: bytes = b""
    if "multipart/form-data" in content_type:
        form = await request.form()
        upload = form.get("file")
        if upload is not None and hasattr(upload, "read"):
            raw_bytes = await upload.read()
    else:
        raw_bytes = await request.body()

    if not raw_bytes:
        raise_ai_error(400, "EMPTY_FRAME", "No JPEG frame bytes received.")

    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    image = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if image is None or image.size == 0:
        raise_ai_error(400, "INVALID_FRAME", "Could not decode image frame.")

    resolved_farm, resolved_zone = default_camera_metadata_resolver.resolve(cameraId)
    model_path = _resolve_media_path("ai-pipeline/models/best.pt")

    result = await asyncio.to_thread(
        runtime_manager.push_frame,
        camera_id=cameraId,
        image=image,
        farm_id=resolved_farm or "FARM-01",
        zone_id=resolved_zone or "ZONE-A",
        model_path=model_path,
        strict=strict,
    )
    if result is None:
        raise_ai_error(503, "FRAME_DROPPED", "Camera pipeline is stopping or unavailable.")
    return result
