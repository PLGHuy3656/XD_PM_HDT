"""Configuration and path bootstrap for the AI Service reference prototype."""
from __future__ import annotations

import hashlib
import os
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from pydantic import AliasChoices, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

SERVICE_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = SERVICE_DIR.parent.parent
AI_PIPELINE_DIR = Path(os.getenv("AI_PIPELINE_DIR", str(REPO_ROOT / "ai-pipeline"))).resolve()
AI_PIPELINE_SRC = AI_PIPELINE_DIR / "src"

if str(AI_PIPELINE_SRC) not in sys.path:
    sys.path.insert(0, str(AI_PIPELINE_SRC))

from swiftletcare_ai.config import (  # noqa: E402
    CameraConfig,
    Cfg,
    load_pipeline_config,
    load_yaml,
    resolve_path,
)


@dataclass(frozen=True)
class RuntimeCameraConfig:
    """Camera configuration consumed by CameraPipeline.

    Note: Management Service remains the authoritative source of truth for
    camera registration, name, farmId, and zoneId. AI Service only consumes
    configured identifiers and owns runtime/inference state.
    """

    camera_id: str
    source: Any
    source_type: str = "auto"
    line: Tuple[Tuple[float, float], Tuple[float, float]] = ((0.1, 0.55), (0.9, 0.55))
    inside_side: str = "positive"
    farm_id: Optional[str] = None
    zone_id: Optional[str] = None
    autostart: bool = False
    # INT02: provenance of the frames (CONFIGURED | DEMO_VIDEO | LOCAL_CAMERA | LAN_CAMERA)
    source_mode: str = "CONFIGURED"

    @classmethod
    def from_tv2_camera_config(
        cls,
        cam: CameraConfig,
        farm_id: Optional[str] = None,
        zone_id: Optional[str] = None,
        autostart: bool = False,
    ) -> "RuntimeCameraConfig":
        return cls(
            camera_id=cam.camera_id,
            source=cam.source,
            source_type=cam.source_type,
            line=cam.line,
            inside_side=cam.inside_side,
            farm_id=farm_id,
            zone_id=zone_id,
            autostart=autostart,
        )


def load_runtime_cameras(path: str | Path) -> List[RuntimeCameraConfig]:
    """Load camera configurations from YAML, supporting optional farm_id / zone_id / autostart."""
    data = load_yaml(path)
    out: List[RuntimeCameraConfig] = []
    seen: set[str] = set()
    for c in data.get("cameras", []):
        cid = str(c["camera_id"]).strip()
        if not cid:
            raise ValueError("camera_id must not be empty")
        if cid in seen:
            raise ValueError(f"Duplicate camera_id: {cid}")
        seen.add(cid)
        ln = c.get("counting_line", {})
        line = (
            tuple(ln.get("start", (0.1, 0.55))),
            tuple(ln.get("end", (0.9, 0.55))),
        )
        out.append(
            RuntimeCameraConfig(
                camera_id=cid,
                source=c["source"],
                source_type=c.get("source_type", "auto"),
                line=line,  # type: ignore[arg-type]
                inside_side=c.get("inside_side", "positive"),
                farm_id=c.get("farm_id") or c.get("farmId"),
                zone_id=c.get("zone_id") or c.get("zoneId"),
                autostart=bool(c.get("autostart", False)),
            )
        )
    return out


MIN_INTERNAL_KEY_LENGTH = 43
_REVOKED_INTERNAL_KEY_SHA256 = frozenset(
    {"5a995368ee43ac79c977a27578f9dd4a5f5eb2f2ca3dc375f4defac306920635"}
)
_REVOKED_INTERNAL_KEY_PREFIXES = (
    "swiftlet-internal-",
    "changeme",
    "change-me",
    "test-key",
    "dev-key",
)


def is_internal_key_acceptable(key: str) -> bool:
    """Validate internal service key entropy and ensure it is not a revoked placeholder."""
    k = (key or "").strip()
    if len(k) < MIN_INTERNAL_KEY_LENGTH or len(set(k)) < 16:
        return False
    if k.lower().startswith(_REVOKED_INTERNAL_KEY_PREFIXES):
        return False
    if hashlib.sha256(k.encode("utf-8")).hexdigest() in _REVOKED_INTERNAL_KEY_SHA256:
        return False
    return True


class Settings(BaseSettings):
    """Runtime and infrastructure configuration for AI Service."""

    model_config = SettingsConfigDict(
        env_file=str(SERVICE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "ai-service"
    service_host: str = "127.0.0.1"
    service_port: int = 8003

    # PostgreSQL Durable Persistence Configuration (CP8.2 / INT04 — ai_db)
    ai_database_url: str = Field(
        default="",
        repr=False,
        validation_alias=AliasChoices("ai_database_url", "AI_DATABASE_URL"),
    )
    ai_db_pool_min_size: int = Field(
        default=1,
        ge=1,
        le=32,
        validation_alias=AliasChoices("ai_db_pool_min_size", "AI_DB_POOL_MIN_SIZE"),
    )
    ai_db_pool_max_size: int = Field(
        default=8,
        ge=1,
        le=64,
        validation_alias=AliasChoices("ai_db_pool_max_size", "AI_DB_POOL_MAX_SIZE"),
    )
    ai_auto_migrate: bool = Field(
        default=True,
        validation_alias=AliasChoices("ai_auto_migrate", "AI_AUTO_MIGRATE", "AI_AUTO_APPLY_MIGRATIONS"),
    )
    ai_count_retention_days: int = Field(
        default=60,
        ge=1,
        validation_alias=AliasChoices("ai_count_retention_days", "AI_COUNT_RETENTION_DAYS"),
    )
    ai_event_retention_days: int = Field(
        default=180,
        ge=1,
        validation_alias=AliasChoices("ai_event_retention_days", "AI_EVENT_RETENTION_DAYS"),
    )
    ai_session_retention_days: int = Field(
        default=90,
        ge=1,
        validation_alias=AliasChoices("ai_session_retention_days", "AI_SESSION_RETENTION_DAYS"),
    )
    ai_demo_retention_days: int = Field(
        default=7,
        ge=1,
        validation_alias=AliasChoices("ai_demo_retention_days", "AI_DEMO_RETENTION_DAYS"),
    )
    ai_retention_cleanup_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices("ai_retention_cleanup_enabled", "AI_RETENTION_CLEANUP_ENABLED"),
    )

    # Redis Runtime State & Fast Cache Configuration (CP8.4)
    ai_redis_enabled: bool = Field(
        default=True,
        validation_alias=AliasChoices("ai_redis_enabled", "AI_REDIS_ENABLED", "redis_enabled", "REDIS_ENABLED"),
    )
    redis_host: str = Field(
        default="127.0.0.1",
        validation_alias=AliasChoices("ai_redis_host", "AI_REDIS_HOST", "redis_host", "REDIS_HOST"),
    )
    redis_port: int = Field(
        default=6379,
        validation_alias=AliasChoices("ai_redis_port", "AI_REDIS_PORT", "redis_port", "REDIS_PORT"),
    )
    ai_redis_url: str = Field(
        default="",
        validation_alias=AliasChoices("ai_redis_url", "AI_REDIS_URL", "redis_url", "REDIS_URL"),
    )
    ai_latest_ttl_seconds: int = Field(
        default=3600,
        validation_alias=AliasChoices("ai_latest_ttl_seconds", "AI_LATEST_TTL_SECONDS"),
    )
    ai_runtime_ttl_seconds: int = Field(
        default=300,
        validation_alias=AliasChoices("ai_runtime_ttl_seconds", "AI_RUNTIME_TTL_SECONDS"),
    )

    # RabbitMQ Configuration (CP7.3)
    rabbitmq_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices("rabbitmq_enabled", "RABBITMQ_ENABLED", "ai_rabbitmq_enabled", "AI_RABBITMQ_ENABLED"),
    )
    rabbitmq_host: str = Field(
        default="127.0.0.1",
        validation_alias=AliasChoices("rabbitmq_host", "RABBITMQ_HOST"),
    )
    rabbitmq_port: int = Field(
        default=5672,
        validation_alias=AliasChoices("rabbitmq_port", "RABBITMQ_PORT", "rabbitmq_amqp_port"),
    )
    rabbitmq_user: str = Field(
        default="swiftlet",
        validation_alias=AliasChoices("rabbitmq_user", "RABBITMQ_USER", "rabbitmq_default_user"),
    )
    rabbitmq_password: str = Field(
        default="",
        repr=False,
        validation_alias=AliasChoices(
            "rabbitmq_password",
            "RABBITMQ_PASSWORD",
            "rabbitmq_pass",
            "RABBITMQ_PASS",
            "rabbitmq_default_pass",
        ),
    )
    rabbitmq_vhost: str = "/"
    rabbitmq_exchange: str = "swiftlet.domain.events"

    # Internal Runtime Control & Camera Registry Hardening (CP13 R1 & R2)
    ai_runtime_internal_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices("ai_runtime_internal_enabled", "AI_RUNTIME_INTERNAL_ENABLED"),
    )
    ai_camera_control_require_auth: bool = Field(
        default=True,
        validation_alias=AliasChoices("ai_camera_control_require_auth", "AI_CAMERA_CONTROL_REQUIRE_AUTH"),
    )
    ai_internal_service_key: str = Field(
        default="",
        repr=False,
        validation_alias=AliasChoices(
            "ai_internal_service_key",
            "AI_INTERNAL_SERVICE_KEY",
            "internal_service_key",
            "INTERNAL_SERVICE_KEY",
            "INTERNAL_SERVICE_TOKEN",
        ),
    )
    ai_management_service_url: str = Field(
        default="http://127.0.0.1:8001",
        validation_alias=AliasChoices("ai_management_service_url", "AI_MANAGEMENT_SERVICE_URL", "MANAGEMENT_SERVICE_URL"),
    )
    ai_registry_timeout_seconds: float = Field(
        default=3.0,
        validation_alias=AliasChoices("ai_registry_timeout_seconds", "AI_REGISTRY_TIMEOUT_SECONDS"),
    )
    ai_metadata_management_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices("ai_metadata_management_enabled", "AI_METADATA_MANAGEMENT_ENABLED"),
    )
    ai_metadata_cache_ttl_seconds: float = Field(
        default=60.0,
        validation_alias=AliasChoices("ai_metadata_cache_ttl_seconds", "AI_METADATA_CACHE_TTL_SECONDS"),
    )
    ai_camera_metadata_json: str = Field(
        default="",
        validation_alias=AliasChoices("ai_camera_metadata_json", "AI_CAMERA_METADATA_JSON"),
    )

    # INT02 interactive camera sessions (Gateway-authorised). The demo video is a SERVER-SIDE
    # file; clients can never choose a path or URL.
    ai_demo_video_path: str = Field(
        default_factory=lambda: str(
            (AI_PIPELINE_DIR / "data" / "samples" / "fixture_swiftlet_bidirectional.avi").resolve()
        ),
        validation_alias=AliasChoices("ai_demo_video_path", "AI_DEMO_VIDEO_PATH"),
    )
    # INT05-B: built-in 15-second real infrared swiftlet & predator demo video (server-side only)
    ai_sample_15s_video_path: str = Field(
        default_factory=lambda: str(
            (AI_PIPELINE_DIR / "data" / "samples" / "15s.mp4").resolve()
        ),
        validation_alias=AliasChoices("ai_sample_15s_video_path", "AI_SAMPLE_15S_VIDEO_PATH"),
    )
    # INT05-A: optional model path override for instant V2 <-> V1 rollback
    ai_model_path: str = Field(
        default="",
        validation_alias=AliasChoices("ai_model_path", "AI_MODEL_PATH"),
    )
    # INT05-B Safety Gates: prevent demo video sessions (DEMO_VIDEO / SAMPLE_15S) from sending
    # real external FCM push alerts or polluting production NiFi Analytics counts unless explicitly enabled
    ai_demo_publish_external_alerts: bool = Field(
        default=False,
        validation_alias=AliasChoices("ai_demo_publish_external_alerts", "AI_DEMO_PUBLISH_EXTERNAL_ALERTS"),
    )
    ai_analytics_include_demo_counts: bool = Field(
        default=False,
        validation_alias=AliasChoices("ai_analytics_include_demo_counts", "AI_ANALYTICS_INCLUDE_DEMO_COUNTS"),
    )
    ai_local_frame_max_bytes: int = Field(
        default=1_500_000,
        validation_alias=AliasChoices("ai_local_frame_max_bytes", "AI_LOCAL_FRAME_MAX_BYTES"),
    )
    ai_local_frame_min_interval_s: float = Field(
        default=0.15,
        validation_alias=AliasChoices("ai_local_frame_min_interval_s", "AI_LOCAL_FRAME_MIN_INTERVAL_S"),
    )
    ai_local_session_idle_timeout_s: float = Field(
        default=20.0,
        validation_alias=AliasChoices("ai_local_session_idle_timeout_s", "AI_LOCAL_SESSION_IDLE_TIMEOUT_S"),
    )
    # INT02-F02: user-uploaded video sessions (temp files, server-generated names, auto-deleted)
    ai_upload_dir: str = Field(
        default="/tmp/swiftletcare-ai-uploads",
        validation_alias=AliasChoices("ai_upload_dir", "AI_UPLOAD_DIR"),
    )
    ai_upload_max_bytes: int = Field(
        default=64 * 1024 * 1024,
        validation_alias=AliasChoices("ai_upload_max_bytes", "AI_UPLOAD_MAX_BYTES"),
    )
    ai_upload_max_duration_s: float = Field(
        default=300.0,
        validation_alias=AliasChoices("ai_upload_max_duration_s", "AI_UPLOAD_MAX_DURATION_S"),
    )
    ai_upload_max_width: int = 1920
    ai_upload_max_height: int = 1080
    ai_upload_max_fps: float = Field(
        default=10.0,
        validation_alias=AliasChoices("ai_upload_max_fps", "AI_UPLOAD_MAX_FPS"),
    )
    ai_upload_max_sessions: int = Field(
        default=2,
        validation_alias=AliasChoices("ai_upload_max_sessions", "AI_UPLOAD_MAX_SESSIONS"),
    )
    ai_allowed_source_dirs: list[str] = Field(
        default_factory=lambda: [str((AI_PIPELINE_DIR / "data" / "samples").resolve())],
        validation_alias=AliasChoices("ai_allowed_source_dirs", "AI_ALLOWED_SOURCE_DIRS"),
    )
    ai_allowed_model_paths: list[str] = Field(
        default_factory=lambda: [
            str((AI_PIPELINE_DIR / "models" / "best.pt").resolve()),
            str((AI_PIPELINE_DIR / "models" / "best_v1_backup.pt").resolve()),
            "ai-pipeline/models/best.pt",
            "ai-pipeline/models/best_v1_backup.pt",
            "models/best.pt",
            "models/best_v1_backup.pt",
        ],
        validation_alias=AliasChoices("ai_allowed_model_paths", "AI_ALLOWED_MODEL_PATHS"),
    )

    @model_validator(mode="after")
    def _finalize_docker_defaults(self) -> "Settings":
        if not self.ai_redis_url:
            self.ai_redis_url = f"redis://{self.redis_host}:{self.redis_port}/0"
        raw_rmq_enabled = os.getenv("RABBITMQ_ENABLED") or os.getenv("AI_RABBITMQ_ENABLED")
        if raw_rmq_enabled is None and os.getenv("RABBITMQ_HOST"):
            self.rabbitmq_enabled = True
        return self


settings = Settings()


__all__ = [
    "AI_PIPELINE_DIR",
    "AI_PIPELINE_SRC",
    "CameraConfig",
    "Cfg",
    "MIN_INTERNAL_KEY_LENGTH",
    "REPO_ROOT",
    "RuntimeCameraConfig",
    "SERVICE_DIR",
    "Settings",
    "is_internal_key_acceptable",
    "load_pipeline_config",
    "load_runtime_cameras",
    "load_yaml",
    "resolve_path",
    "settings",
]
