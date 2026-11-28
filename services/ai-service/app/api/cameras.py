"""Camera runtime status, latest detection, and latest count REST routes (CP5.3 Task 3, 4, 5, 6)."""
from __future__ import annotations

import asyncio
from pathlib import Path as FilePath
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, Path, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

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
    CountUpdate,
    DetectionResult,
)

router = APIRouter(prefix="/api/v1/ai/cameras", tags=["AI Cameras"])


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
    if not state_store.redis_enabled:
        for cam_id in runtime_manager.list_camera_ids():
            if cam_id not in statuses_by_id:
                pipeline = runtime_manager.get_pipeline(cam_id)
                if pipeline is not None:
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

    if not state_store.redis_enabled:
        pipeline = runtime_manager.get_pipeline(cameraId)
        if pipeline is not None:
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


class CameraStartRequest(BaseModel):
    source: str = Field(default="ai-pipeline/data/samples/10s.mp4", min_length=1)
    sourceType: str = Field(default="auto")
    modelPath: Optional[str] = Field(default="ai-pipeline/models/best.pt")
    repeat: int = Field(default=10, ge=1, le=500)
    fps: float = Field(default=15.0, ge=0.0, le=120.0)
    farmId: Optional[str] = Field(default=None)
    zoneId: Optional[str] = Field(default=None)
    strict: bool = Field(default=False)
    line: Optional[List[List[float]]] = Field(default=None)
    insideSide: Optional[str] = Field(default=None)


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
        # Pipeline is actively opening/inferring first frame; wait briefly before 503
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
            await asyncio.sleep(1.0 / 15.0)

    return StreamingResponse(
        _mjpeg_generator(),
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
            "Pragma": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/{cameraId}/start",
    summary="Start AI inference pipeline in background for a camera",
)
def start_camera_pipeline(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    payload: Optional[CameraStartRequest] = Body(default=None),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> Dict[str, Any]:
    req = payload or CameraStartRequest()
    resolved_farm, resolved_zone = default_camera_metadata_resolver.resolve(cameraId)
    farm_id = req.farmId or resolved_farm or "FARM-01"
    zone_id = req.zoneId or resolved_zone or "ZONE-A"

    resolved_source = _resolve_media_path(req.source)
    resolved_model = _resolve_media_path(req.modelPath) if req.modelPath else None
    is_live_stream = resolved_source.lower().startswith(("rtsp://", "http://", "https://"))
    is_video_file = FilePath(resolved_source).suffix.lower() in {
        ".mp4",
        ".avi",
        ".mov",
        ".mkv",
        ".webm",
    }
    effective_repeat = 1 if (is_live_stream or is_video_file) else req.repeat
    effective_fps = 0.0 if is_live_stream else req.fps

    effective_line: tuple[tuple[float, float], tuple[float, float]] = ((0.10, 0.55), (0.90, 0.55))
    effective_inside_side: str = "positive"
    src_name = FilePath(resolved_source).name.lower()
    if src_name == "fcount1.mp4":
        effective_line = ((0.52, 0.08), (0.52, 0.92))
        effective_inside_side = "negative"
    elif src_name == "15s.mp4":
        effective_line = ((0.45, 0.15), (0.45, 0.50))
        effective_inside_side = "positive"
    elif src_name in ("10s.mp4", "38s.mp4"):
        effective_line = ((0.10, 0.35), (0.90, 0.35))
        effective_inside_side = "positive"

    if req.line and len(req.line) == 2 and len(req.line[0]) == 2 and len(req.line[1]) == 2:
        effective_line = (
            (max(0.0, min(1.0, float(req.line[0][0]))), max(0.0, min(1.0, float(req.line[0][1])))),
            (max(0.0, min(1.0, float(req.line[1][0]))), max(0.0, min(1.0, float(req.line[1][1])))),
        )
    if req.insideSide in ("positive", "negative"):
        effective_inside_side = req.insideSide

    try:
        runtime_manager.start_source_in_background(
            camera_id=cameraId,
            source=resolved_source,
            source_type=req.sourceType,
            model_path=resolved_model,
            repeat=effective_repeat,
            fps=effective_fps,
            farm_id=farm_id,
            zone_id=zone_id,
            line=effective_line,
            inside_side=effective_inside_side,
            strict=req.strict,
        )
    except FileNotFoundError as exc:
        raise_ai_error(404, "SOURCE_NOT_FOUND", f"Video source not found: {exc}")
    except Exception as exc:
        raise_ai_error(400, "CAMERA_START_FAILED", f"Failed to start camera '{cameraId}': {exc}")

    return {
        "started": True,
        "cameraId": cameraId,
        "farmId": farm_id,
        "zoneId": zone_id,
        "status": "STARTING",
    }


@router.post(
    "/{cameraId}/stop",
    responses={404: {"model": ErrorResponse}},
    summary="Stop running AI inference pipeline for a camera",
)
def stop_camera_pipeline(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    runtime_manager: AIRuntimeManager = Depends(get_runtime_manager),
) -> Dict[str, Any]:
    status_obj = runtime_manager.stop_camera(cameraId)
    if status_obj is None:
        raise_ai_error(
            404,
            CAMERA_NOT_FOUND,
            f"Camera '{cameraId}' is not registered in AI runtime.",
        )

    return {
        "stopped": True,
        "cameraId": cameraId,
        "status": status_obj.status,
    }


class CameraFilterRequest(BaseModel):
    strict: bool = Field(default=False)


@router.post(
    "/{cameraId}/filter",
    summary="Toggle live strict anti-noise filter mode for an AI camera",
)
def set_camera_filter(
    cameraId: str = Path(..., description="Canonical camera identifier"),
    payload: CameraFilterRequest = Body(...),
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
