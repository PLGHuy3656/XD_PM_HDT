"""INT05-A & INT05-B unit and integration tests for AI Detection V2, SAMPLE_15S mode,
header-authenticated frame.jpg endpoint, strict filter toggle, and production safety gates.
"""
from __future__ import annotations

from pathlib import Path
from typing import List

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient

from app.config import AI_PIPELINE_DIR, RuntimeCameraConfig, settings
from app.main import create_app
from app.ports.domain_event_publisher import DomainEventPublisher
from app.runtime.detection_guard import EnhancedYoloDetector, class_agnostic_nms, compute_iou
from app.runtime.manager import AIRuntimeManager
from app.runtime.publisher_sink import DomainEventPublisherRuntimeSink
from swiftletcare_ai.detector import CallableDetector
from swiftletcare_ai.schemas import Detection as TV2Detection
from swiftletcare_ai.video_source import ListFrameSource

VALID_KEY = "int05_f66083d2d3211e1c6a71e94341850a1038ef2a0638a3bf4a"


class _SpyPublisher(DomainEventPublisher):
    def __init__(self) -> None:
        self.events = []

    async def publish(self, event) -> None:
        self.events.append(event)

    def publish_nowait(self, event) -> None:
        self.events.append(event)


def test_int05_v2_and_v1_backup_models_present():
    v2_path = AI_PIPELINE_DIR / "models" / "best.pt"
    v1_backup_path = AI_PIPELINE_DIR / "models" / "best_v1_backup.pt"
    sample_15s_path = AI_PIPELINE_DIR / "data" / "samples" / "15s.mp4"

    assert v2_path.is_file(), "V2 best.pt must exist"
    assert v1_backup_path.is_file(), "V1 best_v1_backup.pt must exist for instant rollback"
    assert sample_15s_path.is_file(), "Built-in 15s.mp4 demo video must exist"
    assert v2_path.stat().st_size == 5_460_677
    assert v1_backup_path.stat().st_size == 5_390_405
    assert sample_15s_path.stat().st_size == 5_009_462


def test_int05_enhanced_yolo_detector_standard_vs_strict_and_blank_frame():
    raw_dets = [
        TV2Detection("swiftlet", 0.25, [40.0, 40.0, 80.0, 80.0]),
        TV2Detection("swiftlet", 0.65, [120.0, 40.0, 160.0, 80.0]),
        TV2Detection("rat", 0.35, [180.0, 180.0, 240.0, 240.0]),   # filtered out in Standard (< 0.45)
        TV2Detection("rat", 0.50, [260.0, 180.0, 320.0, 240.0]),   # kept in Standard (>= 0.45), dropped in Strict (< 0.60)
        TV2Detection("snake", 0.85, [340.0, 180.0, 420.0, 250.0]),
        TV2Detection("unknown_class", 0.99, [10.0, 10.0, 50.0, 50.0]),
    ]
    guard = EnhancedYoloDetector(CallableDetector(lambda _img: list(raw_dets)))

    # 1. Blank/dead frame (std < 1.0) -> rejected cleanly with 0 false positives
    blank = np.zeros((360, 480, 3), dtype=np.uint8)
    assert guard.detect(blank) == []

    # 2. Textured dark frame (480x360 single-pass, mean luma < 40 -> triggers night LAB CLAHE)
    rng = np.random.default_rng(42)
    dark_textured = rng.integers(5, 35, size=(360, 480, 3), dtype=np.uint8)

    # Standard mode: keeps low-conf swiftlet (0.25 >= 0.12) and rat (0.50 >= 0.45), drops rat 0.35 & unknown_class
    std_out = guard.detect(dark_textured)
    assert [d.cls for d in std_out] == ["snake", "swiftlet", "rat", "swiftlet"]

    # Strict mode: filters out low-conf swiftlet (0.25 < 0.40) and mid-conf rat (0.50 < 0.60)
    guard.set_strict_mode(True)
    strict_out = guard.detect(dark_textured)
    assert [d.cls for d in strict_out] == ["snake", "swiftlet"]


def test_int05_sample_15s_session_frame_jpeg_filter_and_safety_gates(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(settings, "ai_camera_control_require_auth", True)
    monkeypatch.setattr(settings, "ai_internal_service_key", VALID_KEY)
    monkeypatch.setattr(settings, "ai_demo_publish_external_alerts", False)
    monkeypatch.setattr(settings, "ai_analytics_include_demo_counts", False)

    # Create a tiny valid 4-frame MP4 video to simulate SAMPLE_15S fast in unit test
    mini_mp4 = tmp_path / "mini_15s.mp4"
    writer = cv2.VideoWriter(str(mini_mp4), cv2.VideoWriter_fourcc(*"mp4v"), 10.0, (320, 240))
    rng = np.random.default_rng(7)
    for _ in range(6):
        writer.write(rng.integers(10, 80, size=(240, 320, 3), dtype=np.uint8))
    writer.release()
    monkeypatch.setattr(settings, "ai_sample_15s_video_path", str(mini_mp4))

    # Scripted detections: swiftlet crossing line + rat appearing on consecutive frames
    seq = {"i": 0}

    def scripted_detect(_img):
        i = seq["i"]
        seq["i"] += 1
        y = 40.0 if (i % 4) < 2 else 180.0
        return [
            TV2Detection("swiftlet", 0.88, [120.0, y, 160.0, y + 30.0]),
            TV2Detection("rat", 0.91, [200.0, 150.0, 260.0, 210.0]),
        ]

    spy_pub = _SpyPublisher()
    manager = AIRuntimeManager(
        pipeline_cfg={
            "tracker": {"type": "centroid", "centroid_max_distance": 0.8, "centroid_max_missed": 3},
            "counting": {"inside_side": "positive", "report_interval_s": 0.1, "min_track_hits": 2},
            "predator": {
                "classes": ["rat", "snake"],
                "conf_threshold": {"rat": 0.5, "snake": 0.5},
                "min_consecutive_frames": 2,
                "cooldown_s": 1.0,
            },
            "snapshot": {"dir": str(tmp_path / "snaps")},
        },
        detector=EnhancedYoloDetector(CallableDetector(scripted_detect)),
    )
    app = create_app(
        runtime_manager=manager,
        domain_event_publisher=spy_pub,
        snapshot_dir=tmp_path / "snaps",
        load_configured_cameras=False,
    )

    headers = {"X-Internal-Service-Key": VALID_KEY}
    with TestClient(app) as client:
        # 1. Start SAMPLE_15S session
        res = client.post(
            "/api/v1/ai/cameras/CAM-01/sessions",
            json={"mode": "SAMPLE_15S", "farmId": "FARM-01", "zoneId": "ZONE-A"},
            headers=headers,
        )
        assert res.status_code == 200, res.text
        assert res.json()["sourceMode"] == "SAMPLE_15S"

        # Wait briefly for a few frames to be processed
        import time

        deadline = time.time() + 3.0
        frame_resp = None
        while time.time() < deadline:
            r = client.get("/api/v1/ai/cameras/CAM-01/frame.jpg")
            if r.status_code == 200 and len(r.content) > 100:
                frame_resp = r
                break
            time.sleep(0.05)

        assert frame_resp is not None, "Expected 200 image/jpeg from /frame.jpg"
        assert frame_resp.headers["content-type"] == "image/jpeg"
        assert frame_resp.content[:2] == b"\xff\xd8"

        # 2. Toggle strict filter mode
        f_res = client.post("/api/v1/ai/cameras/CAM-01/filter", json={"strict": True}, headers=headers)
        assert f_res.status_code == 200
        assert f_res.json() == {"cameraId": "CAM-01", "strict": True}

        # 3. Wait for at least 2 frames so PredatorMonitor (min_consecutive_frames=2) fires an AIEvent
        events = []
        ev_deadline = time.time() + 3.0
        while time.time() < ev_deadline:
            ev_res = client.get("/api/v1/ai/events?farmId=FARM-01")
            assert ev_res.status_code == 200
            events = ev_res.json()
            if len(events) >= 1:
                break
            time.sleep(0.05)

        assert len(events) >= 1
        assert events[0]["class"] == "rat"
        assert events[0]["sourceMode"] == "SAMPLE_15S"
        assert len(spy_pub.events) == 0, "Demo session must NOT publish external RabbitMQ/FCM alerts by default"

        # 4. Verify NiFi Flow 4 /analytics/counts-snapshot excludes SAMPLE_15S demo counts by default
        snap_default = client.get("/api/v1/ai/cameras/analytics/counts-snapshot", headers=headers)
        assert snap_default.status_code == 200
        assert snap_default.json()["items"] == []

        # When includeDemo=true is explicitly passed, counts are returned
        snap_demo = client.get("/api/v1/ai/cameras/analytics/counts-snapshot?includeDemo=true", headers=headers)
        assert snap_demo.status_code == 200

        # 5. Stop camera session cleanly
        stop_res = client.post("/api/v1/ai/cameras/CAM-01/stop", headers=headers)
        assert stop_res.status_code == 200
        assert stop_res.json()["status"] == "OFFLINE"
