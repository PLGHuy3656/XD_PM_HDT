"""INT05-R3 regression: NiFi Flow 4 counts-snapshot must not 500 when a camera status has no farm/zone.

Root cause: the metadata fallback branch called a non-existent
`resolve_camera_metadata()`; the resolver port only exposes `resolve(camera_id) -> (farm, zone)`.
"""
from __future__ import annotations

import time
from pathlib import Path

import cv2
import numpy as np
from fastapi.testclient import TestClient

from app.api import cameras as cameras_api
from app.config import settings
from app.main import create_app
from app.ports.metadata_resolver import InMemoryCameraMetadataResolver
from app.runtime.detection_guard import EnhancedYoloDetector
from app.runtime.manager import AIRuntimeManager
from swiftletcare_ai.detector import CallableDetector
from swiftletcare_ai.schemas import Detection as TV2Detection

KEY = "int05_r3_counts_snapshot_fallback_test_key_0123456789"


def test_counts_snapshot_include_demo_without_farm_uses_resolver_fallback(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(settings, "ai_camera_control_require_auth", True)
    monkeypatch.setattr(settings, "ai_internal_service_key", KEY)
    monkeypatch.setattr(settings, "ai_demo_publish_external_alerts", False)

    clip = tmp_path / "clip.mp4"
    writer = cv2.VideoWriter(str(clip), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (320, 240))
    rng = np.random.default_rng(3)
    for _ in range(6):
        writer.write(rng.integers(10, 80, size=(240, 320, 3), dtype=np.uint8))
    writer.release()
    monkeypatch.setattr(settings, "ai_sample_15s_video_path", str(clip))

    seq = {"i": 0}

    def detect(_img):
        seq["i"] += 1
        y = 40.0 if (seq["i"] % 4) < 2 else 180.0
        return [TV2Detection("swiftlet", 0.9, [120.0, y, 160.0, y + 30.0])]

    resolver = InMemoryCameraMetadataResolver()
    resolver.set_camera_metadata("CAM-01", "FARM-FALLBACK", "ZONE-FALLBACK")
    monkeypatch.setattr(cameras_api, "default_camera_metadata_resolver", resolver)

    manager = AIRuntimeManager(
        pipeline_cfg={
            "tracker": {"type": "centroid", "centroid_max_distance": 0.8, "centroid_max_missed": 3},
            "counting": {"inside_side": "positive", "report_interval_s": 0.1, "min_track_hits": 2},
            "snapshot": {"dir": str(tmp_path / "snaps")},
        },
        detector=EnhancedYoloDetector(CallableDetector(detect)),
    )
    app = create_app(runtime_manager=manager, snapshot_dir=tmp_path / "snaps", load_configured_cameras=False)
    headers = {"X-Internal-Service-Key": KEY}
    with TestClient(app) as client:
        res = client.post("/api/v1/ai/cameras/CAM-01/sessions", json={"mode": "SAMPLE_15S"}, headers=headers)
        assert res.status_code == 200, res.text
        time.sleep(1.0)

        snap = client.get("/api/v1/ai/cameras/analytics/counts-snapshot?includeDemo=true", headers=headers)
        assert snap.status_code == 200, snap.text
        for item in snap.json()["items"]:
            assert item["farm_id"] in ("FARM-FALLBACK", "UNASSIGNED")

        client.post("/api/v1/ai/cameras/CAM-01/stop", headers=headers)
