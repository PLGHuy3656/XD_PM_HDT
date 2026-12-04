"""AI Service repository exports (CP8.2 / INT04)."""
from app.repositories.ai_event_repository import (
    AIEventRepository,
    InMemoryAIEventRepository,
    PostgreSQLAIEventRepository,
    default_ai_event_repository,
)
from app.repositories.camera_session_repository import (
    CameraSessionRecord,
    CameraSessionRepository,
    InMemoryCameraSessionRepository,
    PostgreSQLCameraSessionRepository,
    default_camera_session_repository,
)
from app.repositories.count_update_repository import (
    CountUpdateRepository,
    InMemoryCountUpdateRepository,
    PostgreSQLCountUpdateRepository,
    default_count_update_repository,
)

__all__ = [
    "AIEventRepository",
    "CameraSessionRecord",
    "CameraSessionRepository",
    "CountUpdateRepository",
    "InMemoryAIEventRepository",
    "InMemoryCameraSessionRepository",
    "InMemoryCountUpdateRepository",
    "PostgreSQLAIEventRepository",
    "PostgreSQLCameraSessionRepository",
    "PostgreSQLCountUpdateRepository",
    "default_ai_event_repository",
    "default_camera_session_repository",
    "default_count_update_repository",
]
