"""Clean, high-speed domain guard for YOLO26n V2 (mAP50 = 0.975: swiftlet, rat, snake).

Calibrated specifically for the balanced V2 `best.pt` without modifying core `swiftletcare_ai/`:
1. Blank/corrupted frame guard (rejects solid-color frames `std < 1.0`).
2. Adaptive two-tier low-light LAB CLAHE enhancement (when mean luma < 120).
3. SAHI 2x2 overlapping tiles (58%x58%, ~16% overlap) batched with full-frame pass at native 640x640.
4. Strict 3-class allowlist (`swiftlet`, `rat`, `snake`) with V2-calibrated thresholds:
   - Standard (`strict=False`): swiftlet >= 0.12, rat >= 0.45, snake >= 0.25.
   - Strict (`strict=True`): swiftlet >= 0.40, rat >= 0.60, snake >= 0.48 (+ H-Flip check on borderline predators).
5. Fair Class-Agnostic NMS (`IoU >= 0.45` / `IoS >= 0.70`) with same-class nested-box fusion.
"""
from __future__ import annotations

from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from swiftletcare_ai.detector import BaseDetector
from swiftletcare_ai.schemas import Detection as TV2Detection

ALLOWED_CLASSES = frozenset({"swiftlet", "rat", "snake"})
PREDATOR_CLASSES = frozenset({"rat", "snake"})

# Per-class (min_conf, min_area_ratio, max_area_ratio) calibrated for YOLO26n V2
# Standard mode: sensitive for swiftlets (0.12), realistic anti-false-alarm thresholds for predators (rat 0.45, snake 0.25).
DEFAULT_CLASS_RULES: Dict[str, Tuple[float, float, float]] = {
    "swiftlet": (0.12, 0.00008, 0.65),
    "rat": (0.45, 0.0008, 0.998),
    "snake": (0.25, 0.0006, 0.998),
}

STRICT_CLASS_RULES: Dict[str, Tuple[float, float, float]] = {
    "swiftlet": (0.40, 0.0003, 0.35),
    "rat": (0.60, 0.0012, 0.95),
    "snake": (0.48, 0.0010, 0.95),
}


def compute_iou(a: List[float], b: List[float]) -> float:
    x1 = max(a[0], b[0])
    y1 = max(a[1], b[1])
    x2 = min(a[2], b[2])
    y2 = min(a[3], b[3])
    inter_w = max(0.0, x2 - x1)
    inter_h = max(0.0, y2 - y1)
    inter = inter_w * inter_h
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(0.0, (b[2] - b[0]) * (b[3] - b[1]))
    denom = area_a + area_b - inter
    return inter / denom if denom > 1e-6 else 0.0


def compute_ios(a: List[float], b: List[float]) -> float:
    """Intersection over Smaller area — catches truncated tile boxes nested inside a full-object box."""
    x1 = max(a[0], b[0])
    y1 = max(a[1], b[1])
    x2 = min(a[2], b[2])
    y2 = min(a[3], b[3])
    inter_w = max(0.0, x2 - x1)
    inter_h = max(0.0, y2 - y1)
    inter = inter_w * inter_h
    if inter <= 0.0:
        return 0.0
    area_a = max(0.0, (a[2] - a[0]) * (a[3] - a[1]))
    area_b = max(0.0, (b[2] - b[0]) * (b[3] - b[1]))
    smaller = min(area_a, area_b)
    return inter / smaller if smaller > 1e-6 else 0.0


def _box_area(b: List[float]) -> float:
    return max(0.0, (b[2] - b[0]) * (b[3] - b[1]))


def class_agnostic_nms(
    detections: List[TV2Detection],
    iou_threshold: float = 0.45,
    ios_threshold: float = 0.70,
) -> List[TV2Detection]:
    """Suppress overlapping boxes by IoU and nested/truncated tile boxes by IoS (>= 0.70).

    For same-class nested boxes (IoS >= ios_threshold, e.g. half-snake tile inside full-snake box),
    keeps the larger enclosing box and promotes its confidence to the max of both.
    """
    if not detections:
        return []

    # Step 1: Same-class nested-box fusion (largest area first so full box absorbs truncated tile halves)
    by_area = sorted(detections, key=lambda d: _box_area(d.bbox), reverse=True)
    merged_same: List[TV2Detection] = []
    for det in by_area:
        absorbed = False
        for i, kept in enumerate(merged_same):
            if det.cls == kept.cls and (
                compute_iou(det.bbox, kept.bbox) >= iou_threshold
                or compute_ios(det.bbox, kept.bbox) >= ios_threshold
            ):
                if det.confidence > kept.confidence:
                    merged_same[i] = TV2Detection(
                        kept.cls,
                        float(det.confidence),
                        list(kept.bbox),
                        kept.track_id,
                    )
                absorbed = True
                break
        if not absorbed:
            merged_same.append(det)

    # Step 2: Cross-class suppression fairly by confidence
    ordered = sorted(merged_same, key=lambda d: float(d.confidence), reverse=True)
    kept_final: List[TV2Detection] = []
    for det in ordered:
        if any(
            compute_iou(det.bbox, k.bbox) >= iou_threshold
            or compute_ios(det.bbox, k.bbox) >= ios_threshold
            for k in kept_final
        ):
            continue
        kept_final.append(det)
    return kept_final


class EnhancedYoloDetector(BaseDetector):
    """High-speed 1-pass + SAHI 2x2 tile wrapper for YOLO26n V2 with optional Strict mode consensus."""

    def __init__(
        self,
        inner: BaseDetector,
        class_rules: Optional[Dict[str, Tuple[float, float, float]]] = None,
        agnostic_nms_iou: float = 0.50,
        low_light_luma_thresh: float = 120.0,
        max_dim_ratio: float = 0.98,
    ) -> None:
        self.inner = inner
        self.names = dict(getattr(inner, "names", {0: "swiftlet", 1: "rat", 2: "snake"}))
        self.class_rules = dict(class_rules or DEFAULT_CLASS_RULES)
        self.agnostic_nms_iou = float(agnostic_nms_iou)
        self.low_light_luma_thresh = float(low_light_luma_thresh)
        self.max_dim_ratio = float(max_dim_ratio)
        self.strict_mode: bool = False
        # Two-tier local-contrast CLAHE prioritized for dark swiftlet houses
        self._clahe_mild = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        self._clahe_night = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))

    def reset(self) -> None:
        return None

    def set_strict_mode(self, strict: bool) -> None:
        """Toggle between V2 Standard (fast 1-pass) and Strict anti-noise filtering."""
        self.strict_mode = bool(strict)
        self.class_rules = dict(STRICT_CLASS_RULES if self.strict_mode else DEFAULT_CLASS_RULES)

    def _is_dirty_frame(self, image: np.ndarray) -> bool:
        try:
            small = image[::4, ::4]
            # Only reject truly flat/dead single-color frames; never reject dark swiftlet houses
            return float(np.std(small)) < 1.0
        except Exception:
            return False

    def _preprocess(self, image: np.ndarray) -> np.ndarray:
        """Adaptive local-contrast night enhancement (LAB CLAHE) for dark swiftlet houses."""
        if image is None or image.ndim != 3 or image.shape[2] != 3:
            return image
        mean_luma = float(np.mean(image[::4, ::4]))
        if mean_luma >= self.low_light_luma_thresh:
            return image
        try:
            lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
            l_ch, a_ch, b_ch = cv2.split(lab)
            clahe = self._clahe_night if mean_luma < 40.0 else self._clahe_mild
            l_eq = clahe.apply(l_ch)
            return cv2.cvtColor(cv2.merge((l_eq, a_ch, b_ch)), cv2.COLOR_LAB2BGR)
        except Exception:
            return image

    def _filter_domain(
        self,
        raw: List[TV2Detection],
        frame_h: int,
        frame_w: int,
    ) -> List[TV2Detection]:
        frame_area = float(max(1, frame_h * frame_w))
        filtered: List[TV2Detection] = []
        for d in raw:
            cls = str(d.cls).strip().lower()
            if cls not in ALLOWED_CLASSES:
                continue
            min_conf, min_area, max_area = self.class_rules.get(cls, (0.45, 0.0005, 0.85))
            if float(d.confidence) < min_conf:
                continue
            x1, y1, x2, y2 = d.bbox
            bw = max(0.0, float(x2 - x1))
            bh = max(0.0, float(y2 - y1))
            if bw <= 1.0 or bh <= 1.0:
                continue
            if cls == "swiftlet" and (bw / frame_w) >= self.max_dim_ratio and (bh / frame_h) >= self.max_dim_ratio:
                continue
            area_ratio = (bw * bh) / frame_area
            if area_ratio < min_area or area_ratio > max_area:
                continue
            filtered.append(
                TV2Detection(
                    cls,
                    float(d.confidence),
                    [float(x1), float(y1), float(x2), float(y2)],
                    d.track_id,
                )
            )
        return filtered

    def _strict_flip_confirm(
        self,
        image: np.ndarray,
        det: TV2Detection,
    ) -> Optional[TV2Detection]:
        """In Strict mode, confirm borderline predators (<0.80) via a single H-Flip ROI pass."""
        if det.cls not in PREDATOR_CLASSES or det.confidence >= 0.80:
            return det
        frame_h, frame_w = int(image.shape[0]), int(image.shape[1])
        x1, y1, x2, y2 = det.bbox
        pad_x = max(1.0, x2 - x1) * 0.25
        pad_y = max(1.0, y2 - y1) * 0.25
        rx1, ry1 = max(0, int(round(x1 - pad_x))), max(0, int(round(y1 - pad_y)))
        rx2, ry2 = min(frame_w, int(round(x2 + pad_x))), min(frame_h, int(round(y2 + pad_y)))
        if (rx2 - rx1) < 24 or (ry2 - ry1) < 24:
            return det
        try:
            flip_dets = self.inner.detect(cv2.flip(image[ry1:ry2, rx1:rx2], 1))
        except Exception:
            return det
        same_cls_confs = [float(d.confidence) for d in flip_dets if str(d.cls).strip().lower() == det.cls]
        if not same_cls_confs or max(same_cls_confs) < 0.45:
            return None
        return det

    def _predict_batch(self, images: List[np.ndarray]) -> List[List[TV2Detection]]:
        """Run batched Ultralytics inference when available (faster on CPU for SAHI tiles)."""
        model = getattr(self.inner, "model", None)
        if model is None:
            return [self.inner.detect(im) for im in images]
        imgsz = int(getattr(self.inner, "imgsz", 640))
        min_conf = float(getattr(self.inner, "min_conf", 0.10))
        iou = float(getattr(self.inner, "iou", 0.50))
        device = getattr(self.inner, "device", "cpu")
        half = bool(getattr(self.inner, "half", False)) and device != "cpu"
        keep = getattr(self.inner, "keep", None)
        kw = {"half": True} if half else {}
        results = model.predict(
            images,
            imgsz=imgsz,
            conf=min_conf,
            iou=iou,
            device=device,
            verbose=False,
            **kw,
        )
        batch_out: List[List[TV2Detection]] = []
        for res in results:
            dets: List[TV2Detection] = []
            if res.boxes is not None and len(res.boxes) > 0:
                xyxy = res.boxes.xyxy.cpu().numpy()
                conf = res.boxes.conf.cpu().numpy()
                cls_ids = res.boxes.cls.cpu().numpy().astype(int)
                for b, c, k in zip(xyxy, conf, cls_ids):
                    name = self.names.get(int(k), str(k))
                    if keep and name not in keep:
                        continue
                    dets.append(TV2Detection(name, float(c), [float(v) for v in b]))
            batch_out.append(dets)
        return batch_out

    def _detect_with_sahi(self, prepared: np.ndarray, frame_h: int, frame_w: int) -> List[TV2Detection]:
        """Run 1 full-frame pass + 2x2 overlapping tiles (58%x58%, ~16% overlap) at native 640x640."""
        if max(frame_h, frame_w) <= 480:
            return self.inner.detect(prepared)

        tw = int(round(frame_w * 0.58))
        th = int(round(frame_h * 0.58))
        offsets = [
            (0, 0),
            (frame_w - tw, 0),
            (0, frame_h - th),
            (frame_w - tw, frame_h - th),
        ]
        crops = [prepared] + [
            prepared[oy : oy + th, ox : ox + tw] for (ox, oy) in offsets
        ]
        batch_dets = self._predict_batch(crops)

        combined: List[TV2Detection] = list(batch_dets[0])
        for (ox, oy), tile_dets in zip(offsets, batch_dets[1:]):
            for d in tile_dets:
                combined.append(
                    TV2Detection(
                        d.cls,
                        float(d.confidence),
                        [
                            float(d.bbox[0]) + ox,
                            float(d.bbox[1]) + oy,
                            float(d.bbox[2]) + ox,
                            float(d.bbox[3]) + oy,
                        ],
                        d.track_id,
                    )
                )
        return combined

    def detect(self, image: np.ndarray) -> List[TV2Detection]:
        if image is None or getattr(image, "size", 0) == 0 or len(image.shape) < 2:
            return []
        if self._is_dirty_frame(image):
            return []
        frame_h, frame_w = int(image.shape[0]), int(image.shape[1])
        prepared = self._preprocess(image)
        raw = self._detect_with_sahi(prepared, frame_h, frame_w)
        if not raw:
            return []
        domain_filtered = self._filter_domain(raw, frame_h, frame_w)
        deduped = class_agnostic_nms(
            domain_filtered,
            iou_threshold=min(self.agnostic_nms_iou, 0.45),
            ios_threshold=0.70,
        )
        if not self.strict_mode:
            return deduped

        confirmed: List[TV2Detection] = []
        for det in deduped:
            if det.cls in PREDATOR_CLASSES and det.confidence < 0.80:
                res = self._strict_flip_confirm(prepared, det)
                if res is not None:
                    confirmed.append(res)
            else:
                confirmed.append(det)
        return confirmed


__all__ = ["EnhancedYoloDetector", "class_agnostic_nms", "compute_ios", "compute_iou"]
