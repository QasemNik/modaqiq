"""Offline Python Arabic OCR engine adapters (Surya OCR & PaddleOCR).

Features:
- Runtime introspection of installed libraries (never crashes if only one backend is installed).
- Thread-safe lazy initialization of heavy ML weights on first request.
- RTL reading-order reconstruction + bottom-footnote separation with `---`.
"""

from __future__ import annotations

import importlib.util
import threading
from dataclasses import dataclass
from typing import List, Literal, Tuple

import numpy as np
from PIL import Image

BackendName = Literal["surya", "paddleocr"]


@dataclass
class LineBox:
    text: str
    x1: float
    y1: float
    x2: float
    y2: float

    @property
    def y_center(self) -> float:
        return (self.y1 + self.y2) / 2.0

    @property
    def height(self) -> float:
        return max(1.0, self.y2 - self.y1)


def is_module_installed(module_name: str) -> bool:
    return importlib.util.find_spec(module_name) is not None


def get_installed_backends() -> List[BackendName]:
    backends: List[BackendName] = []
    if is_module_installed("surya"):
        backends.append("surya")
    if is_module_installed("paddleocr"):
        backends.append("paddleocr")
    return backends


def is_cuda_available() -> bool:
    try:
        import torch  # type: ignore

        return bool(torch.cuda.is_available())
    except Exception:
        return False


def _format_rtl_lines_with_footnotes(lines: List[LineBox], page_height: int) -> str:
    """Sorts detected Arabic lines top-to-bottom (and right-to-left within the same row)
    and separates bottom footnotes with `---` when a clear vertical gap + footnote region exists.
    """
    clean = [ln for ln in lines if ln.text.strip()]
    if not clean:
        return ""

    # Cluster boxes that belong to the same horizontal text row
    clean.sort(key=lambda b: b.y_center)
    rows: List[List[LineBox]] = []
    for box in clean:
        placed = False
        for row in rows:
            avg_y = sum(b.y_center for b in row) / len(row)
            avg_h = sum(b.height for b in row) / len(row)
            if abs(box.y_center - avg_y) <= max(10.0, avg_h * 0.55):
                row.append(box)
                placed = True
                break
        if not placed:
            rows.append([box])

    # Sort rows top-to-bottom; within each row sort right-to-left (descending x2) for Arabic RTL
    ordered_rows: List[Tuple[float, float, str]] = []
    for row in rows:
        row.sort(key=lambda b: b.x2, reverse=True)
        row_text = " ".join(b.text.strip() for b in row if b.text.strip())
        row_y1 = min(b.y1 for b in row)
        row_y2 = max(b.y2 for b in row)
        if row_text:
            ordered_rows.append((row_y1, row_y2, row_text))

    if not ordered_rows:
        return ""

    # Detect bottom footnote block: large vertical gap in the lower 35% of the page
    heights = [max(1.0, y2 - y1) for y1, y2, _ in ordered_rows]
    median_h = float(np.median(heights)) if heights else 24.0
    footnote_split_idx: int | None = None

    for i in range(1, len(ordered_rows)):
        prev_y2 = ordered_rows[i - 1][1]
        curr_y1 = ordered_rows[i][0]
        gap = curr_y1 - prev_y2
        if curr_y1 >= page_height * 0.62 and gap >= max(28.0, median_h * 1.9):
            footnote_split_idx = i
            break

    if footnote_split_idx is not None:
        body = "\n".join(r[2] for r in ordered_rows[:footnote_split_idx])
        notes = "\n".join(r[2] for r in ordered_rows[footnote_split_idx:])
        return f"{body}\n\n---\n{notes}".strip()

    return "\n".join(r[2] for r in ordered_rows).strip()


class SuryaArabicEngine:
    """Lazy-initialized Surya OCR adapter supporting Arabic script & layout detection."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._det_predictor = None
        self._rec_predictor = None

    def _ensure_loaded(self) -> None:
        if self._rec_predictor is not None:
            return
        with self._lock:
            if self._rec_predictor is not None:
                return
            from surya.detection import DetectionPredictor  # type: ignore
            from surya.recognition import RecognitionPredictor  # type: ignore

            try:
                # Surya >= 0.14 uses FoundationPredictor
                from surya.foundation import FoundationPredictor  # type: ignore

                foundation = FoundationPredictor()
                self._det_predictor = DetectionPredictor()
                self._rec_predictor = RecognitionPredictor(foundation)
            except ImportError:
                # Surya 0.8 - 0.13 API
                self._det_predictor = DetectionPredictor()
                self._rec_predictor = RecognitionPredictor()

    def run_on_pages(self, pages: List[Image.Image]) -> List[str]:
        self._ensure_loaded()
        assert self._rec_predictor is not None
        assert self._det_predictor is not None

        try:
            predictions = self._rec_predictor(
                pages,
                det_predictor=self._det_predictor,
            )
        except TypeError:
            # Older Surya signature expecting language list per page
            predictions = self._rec_predictor(
                pages,
                [["ar"] for _ in pages],
                self._det_predictor,
            )

        page_texts: List[str] = []
        for img, pred in zip(pages, predictions):
            boxes: List[LineBox] = []
            for line in getattr(pred, "text_lines", []):
                text = str(getattr(line, "text", "") or "").strip()
                bbox = getattr(line, "bbox", None)
                if not text:
                    continue
                if bbox and len(bbox) >= 4:
                    boxes.append(
                        LineBox(
                            text=text,
                            x1=float(bbox[0]),
                            y1=float(bbox[1]),
                            x2=float(bbox[2]),
                            y2=float(bbox[3]),
                        )
                    )
                else:
                    boxes.append(LineBox(text=text, x1=0, y1=len(boxes) * 30, x2=100, y2=len(boxes) * 30 + 24))
            page_texts.append(_format_rtl_lines_with_footnotes(boxes, img.height))
        return page_texts


class PaddleArabicEngine:
    """Lazy-initialized PaddleOCR adapter configured specifically for Arabic (`lang='ar'`)."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._ocr = None

    def _ensure_loaded(self) -> None:
        if self._ocr is not None:
            return
        with self._lock:
            if self._ocr is not None:
                return
            from paddleocr import PaddleOCR  # type: ignore

            try:
                self._ocr = PaddleOCR(
                    lang="ar",
                    use_textline_orientation=True,
                )
            except TypeError:
                self._ocr = PaddleOCR(
                    lang="ar",
                    use_angle_cls=True,
                    show_log=False,
                )

    def run_on_pages(self, pages: List[Image.Image]) -> List[str]:
        self._ensure_loaded()
        assert self._ocr is not None

        page_texts: List[str] = []
        for img in pages:
            np_img = np.asarray(img)
            raw = self._ocr.ocr(np_img, cls=True)
            boxes: List[LineBox] = []
            if raw and isinstance(raw, list):
                first_page = raw[0] if raw and isinstance(raw[0], list) else raw
                for item in first_page or []:
                    if not isinstance(item, (list, tuple)) or len(item) < 2:
                        continue
                    poly, rec = item[0], item[1]
                    text = str(rec[0] if isinstance(rec, (list, tuple)) else rec).strip()
                    if not text or not poly:
                        continue
                    xs = [float(pt[0]) for pt in poly]
                    ys = [float(pt[1]) for pt in poly]
                    boxes.append(
                        LineBox(
                            text=text,
                            x1=min(xs),
                            y1=min(ys),
                            x2=max(xs),
                            y2=max(ys),
                        )
                    )
            page_texts.append(_format_rtl_lines_with_footnotes(boxes, img.height))
        return page_texts


_surya_singleton = SuryaArabicEngine()
_paddle_singleton = PaddleArabicEngine()


def run_offline_arabic_ocr(
    pages: List[Image.Image],
    requested_backend: str = "auto",
) -> Tuple[BackendName, str]:
    """Executes the selected offline Python OCR backend across preprocessed PIL pages."""
    installed = get_installed_backends()
    if not installed:
        raise RuntimeError(
            "No Python OCR backend is installed. Install Surya (`pip install surya-ocr`) "
            "or PaddleOCR (`pip install paddlepaddle paddleocr`)."
        )

    normalized = (requested_backend or "auto").strip().lower()
    if normalized == "surya":
        if "surya" not in installed:
            raise RuntimeError("Surya OCR is not installed in this Python environment.")
        chosen: BackendName = "surya"
    elif normalized in ("paddle", "paddleocr"):
        if "paddleocr" not in installed:
            raise RuntimeError("PaddleOCR is not installed in this Python environment.")
        chosen = "paddleocr"
    else:
        chosen = installed[0]

    engine = _surya_singleton if chosen == "surya" else _paddle_singleton
    page_texts = engine.run_on_pages(pages)
    combined = "\n\n".join(t for t in page_texts if t.strip()).strip()
    return chosen, combined
