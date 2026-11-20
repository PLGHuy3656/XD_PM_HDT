"""Lightweight domain-pure pre/post-processing wrapper for YOLO26n (swiftlet, rat, snake).

Preserves the natural sensitivity of `best.pt` (trained on imbalanced 4k swiftlet /
1.6k rat / 900 snake dataset) without modifying core `swiftletcare_ai/`:
1. Dirty-frame guard (drops blank/flat/heavily blurred frames).
2. Conditional low-light CLAHE enhancement (only when mean luma < 75).
3. Strict 3-class allowlist (`swiftlet`, `rat`, `snake`) with light class-aware thresholds
   and extreme-box rejection (keeps low-conf swiftlet boxes so ByteTrack stays smooth).
4. Class-Agnostic NMS with minority-class `snake` vs `rat` arbitration.
5. ROI Crop-Zoom + Horizontal-Flip TTA verification for ambiguous predator candidates
   (`rat`/`snake` with `conf < 0.70`) to disambiguate snake vs rat and reject webcam glare.
"""
from __future__ import annotations

from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

from swiftletcare_ai.detector import BaseDetector
from swiftletcare_ai.schemas import Detection as TV2Detection

ALLOWED_CLASSES = frozenset({"swiftlet", "rat", "snake"})
PREDATOR_CLASSES = frozenset({"rat", "snake"})

# Per-class (min_conf, min_area_ratio, max_area_ratio)
DEFAULT_CLASS_RULES: Dict[str, Tuple[float, float, float]] = {
    "swiftlet": (0.22, 0.0003, 0.50),
    "rat": (0.24, 0.0010, 0.98),
    "snake": (0.22, 0.0010, 0.98),
}

STRICT_CLASS_RULES: Dict[str, Tuple[float, float, float]] = {
    "swiftlet": (0.50, 0.0004, 0.25),
    "rat": (0.65, 0.0015, 0.70),
    "snake": (0.60, 0.0015, 0.75),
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


def _arbitration_score(
    det: TV2Detection,
    snake_prior_boost: float = 1.20,
    snake_aspect_bonus: float = 0.06,
    snake_aspect_thresh: float = 1.75,
) -> float:
    """Compute ranking score for Class-Agnostic NMS (preserves raw det.confidence)."""
    score = float(det.confidence)
    if det.cls == "snake":
        score *= snake_prior_boost
        bw = max(1.0, float(det.bbox[2] - det.bbox[0]))
        bh = max(1.0, float(det.bbox[3] - det.bbox[1]))
        aspect = max(bw / bh, bh / bw)
        if aspect >= snake_aspect_thresh:
            score += snake_aspect_bonus
    return score


def class_agnostic_nms(
    detections: List[TV2Detection],
    iou_threshold: float = 0.50,
    snake_prior_boost: float = 1.20,
    snake_aspect_bonus: float = 0.06,
) -> List[TV2Detection]:
    """Suppress overlapping boxes across classes with minority-class snake arbitration."""
    ordered = sorted(
        detections,
        key=lambda d: _arbitration_score(
            d,
            snake_prior_boost=snake_prior_boost,
            snake_aspect_bonus=snake_aspect_bonus,
        ),
        reverse=True,
    )
    kept: List[TV2Detection] = []
    for det in ordered:
        if any(compute_iou(det.bbox, k.bbox) >= iou_threshold for k in kept):
            continue
        kept.append(det)
    return kept


class EnhancedYoloDetector(BaseDetector):
    """Lightweight domain-pure wrapper around YoloDetector with ROI+TTA predator verification."""

    def __init__(
        self,
        inner: BaseDetector,
        class_rules: Optional[Dict[str, Tuple[float, float, float]]] = None,
        agnostic_nms_iou: float = 0.50,
        snake_prior_boost: float = 1.20,
        snake_aspect_bonus: float = 0.06,
        low_light_luma_thresh: float = 75.0,
        min_frame_std: float = 5.0,
        min_laplacian_var: float = 10.0,
        max_dim_ratio: float = 0.98,
        roi_verify_enabled: bool = True,
        roi_verify_max_conf: float = 0.70,
        roi_verify_max_candidates: int = 2,
    ) -> None:
        self.inner = inner
        self.names = dict(getattr(inner, "names", {0: "swiftlet", 1: "rat", 2: "snake"}))
        self.class_rules = dict(class_rules or DEFAULT_CLASS_RULES)
        self.agnostic_nms_iou = float(agnostic_nms_iou)
        self.snake_prior_boost = float(snake_prior_boost)
        self.snake_aspect_bonus = float(snake_aspect_bonus)
        self.low_light_luma_thresh = float(low_light_luma_thresh)
        self.min_frame_std = float(min_frame_std)
        self.min_laplacian_var = float(min_laplacian_var)
        self.max_dim_ratio = float(max_dim_ratio)
        self.roi_verify_enabled = bool(roi_verify_enabled)
        self.roi_verify_max_conf = float(roi_verify_max_conf)
        self.roi_verify_max_candidates = max(1, int(roi_verify_max_candidates))
        self.strict_mode: bool = False
        self._clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))

    def reset(self) -> None:
        """No-op hook retained for source-switch lifecycle compatibility."""
        return None

    def set_strict_mode(self, strict: bool) -> None:
        """Toggle between standard sensitivity and strict anti-noise filtering."""
        self.strict_mode = bool(strict)
        self.class_rules = dict(STRICT_CLASS_RULES if self.strict_mode else DEFAULT_CLASS_RULES)

    def _is_dirty_frame(self, image: np.ndarray) -> bool:
        """Reject only completely flat/blank/solid-color corrupted frames."""
        try:
            small = image[::4, ::4]
            return float(np.std(small)) < 3.0
        except Exception:
            return False

    def _preprocess(self, image: np.ndarray) -> np.ndarray:
        """Apply mild CLAHE on L-channel only when frame is dark (swiftlet house lighting)."""
        if image is None or image.ndim != 3 or image.shape[2] != 3:
            return image
        sample = image[::4, ::4]
        mean_luma = float(np.mean(sample))
        if mean_luma >= self.low_light_luma_thresh:
            return image
        try:
            lab = cv2.cvtColor(image, cv2.COLOR_BGR2LAB)
            l_ch, a_ch, b_ch = cv2.split(lab)
            l_eq = self._clahe.apply(l_ch)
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
            min_conf, min_area, max_area = self.class_rules.get(cls, (0.25, 0.0005, 0.80))
            if float(d.confidence) < min_conf:
                continue
            x1, y1, x2, y2 = d.bbox
            bw = max(0.0, float(x2 - x1))
            bh = max(0.0, float(y2 - y1))
            if bw <= 1.0 or bh <= 1.0:
                continue
            if (bw / frame_w) >= self.max_dim_ratio and (bh / frame_h) >= self.max_dim_ratio:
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

    def _best_predator_confs(self, dets: List[TV2Detection]) -> Tuple[float, float]:
        best_rat = 0.0
        best_snake = 0.0
        for d in dets:
            c = str(d.cls).strip().lower()
            if c == "rat" and float(d.confidence) > best_rat:
                best_rat = float(d.confidence)
            elif c == "snake" and float(d.confidence) > best_snake:
                best_snake = float(d.confidence)
        return best_rat, best_snake

    def _verify_predator_roi(
        self,
        image: np.ndarray,
        det: TV2Detection,
    ) -> Optional[TV2Detection]:
        """Crop-zoom + horizontal-flip TTA vote to disambiguate rat vs snake & filter glare."""
        if det.cls not in PREDATOR_CLASSES or det.confidence >= self.roi_verify_max_conf:
            return det

        frame_h, frame_w = int(image.shape[0]), int(image.shape[1])
        x1, y1, x2, y2 = det.bbox
        bw = max(1.0, x2 - x1)
        bh = max(1.0, y2 - y1)
        pad_x = bw * 0.30
        pad_y = bh * 0.30
        rx1 = max(0, int(round(x1 - pad_x)))
        ry1 = max(0, int(round(y1 - pad_y)))
        rx2 = min(frame_w, int(round(x2 + pad_x)))
        ry2 = min(frame_h, int(round(y2 + pad_y)))
        if (rx2 - rx1) < 24 or (ry2 - ry1) < 24:
            return det

        roi = image[ry1:ry2, rx1:rx2]
        try:
            roi_dets = self.inner.detect(roi)
            flip_dets = self.inner.detect(cv2.flip(roi, 1))
        except Exception:
            return det

        roi_rat, roi_snake = self._best_predator_confs(roi_dets)
        flip_rat, flip_snake = self._best_predator_confs(flip_dets)

        # If neither ROI nor H-Flip confirms ANY predator and full-frame was weak -> reject false positive
        if max(roi_rat, roi_snake, flip_rat, flip_snake) < 0.20 and det.confidence < 0.45:
            return None

        full_rat = det.confidence if det.cls == "rat" else 0.0
        full_snake = det.confidence if det.cls == "snake" else 0.0

        rat_vote = (1.0 * full_rat) + (1.3 * roi_rat) + (1.1 * flip_rat)
        snake_vote = ((1.0 * full_snake) + (1.3 * roi_snake) + (1.1 * flip_snake)) * 1.15

        if snake_vote >= rat_vote and snake_vote > 0.0:
            win_cls = "snake"
            if self.strict_mode:
                if min(roi_snake, flip_snake) < 0.40 and full_snake < 0.75:
                    return None
                win_conf = (full_snake + roi_snake + flip_snake) / 3.0
            else:
                win_conf = max(full_snake, roi_snake, flip_snake)
        else:
            win_cls = "rat"
            if self.strict_mode:
                if min(roi_rat, flip_rat) < 0.45 and full_rat < 0.78:
                    return None
                win_conf = (full_rat + roi_rat + flip_rat) / 3.0
            else:
                win_conf = max(full_rat, roi_rat, flip_rat)

        min_win_conf = self.class_rules.get(win_cls, (0.24, 0.0, 1.0))[0]
        if win_conf < min_win_conf:
            return None

        return TV2Detection(win_cls, float(win_conf), list(det.bbox), det.track_id)

    def detect(self, image: np.ndarray) -> List[TV2Detection]:
        if image is None or getattr(image, "size", 0) == 0 or len(image.shape) < 2:
            return []
        if self._is_dirty_frame(image):
            return []
        frame_h, frame_w = int(image.shape[0]), int(image.shape[1])
        prepared = self._preprocess(image)
        raw = self.inner.detect(prepared)
        if not raw:
            return []
        domain_filtered = self._filter_domain(raw, frame_h, frame_w)
        deduped = class_agnostic_nms(
            domain_filtered,
            iou_threshold=self.agnostic_nms_iou,
            snake_prior_boost=self.snake_prior_boost,
            snake_aspect_bonus=self.snake_aspect_bonus,
        )
        if not self.roi_verify_enabled:
            return deduped

        verified: List[TV2Detection] = []
        roi_checks = 0
        for det in deduped:
            if (
                det.cls in PREDATOR_CLASSES
                and det.confidence < self.roi_verify_max_conf
                and roi_checks < self.roi_verify_max_candidates
            ):
                roi_checks += 1
                res = self._verify_predator_roi(prepared, det)
                if res is not None:
                    verified.append(res)
            else:
                verified.append(det)
        return verified


__all__ = ["EnhancedYoloDetector", "class_agnostic_nms", "compute_iou"]
