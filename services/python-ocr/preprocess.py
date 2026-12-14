"""Offline Arabic image preprocessing and PDF rasterization module.

Designed for Arabic scholarly manuscripts and printed books:
- Preserves delicate Arabic diacritics (tashkeel: fatha, kasra, damma, shadda, sukun)
  by using gentle background normalization instead of destructive hard binarization.
- Renders PDF pages at 150/200/300 DPI locally using pypdfium2 (zero Poppler dependency).
- Validates binary file magic bytes and enforces strict file/dimension limits.
"""

from __future__ import annotations

import io
from typing import List, Tuple

import numpy as np
from PIL import Image, ImageOps

MAX_FILE_BYTES = 15 * 1024 * 1024  # 15 MB
MAX_PDF_PAGES_PER_CALL = 25
MAX_IMAGE_DIMENSION = 3600
MIN_TARGET_WIDTH = 1400


def detect_verified_mime(data: bytes) -> str | None:
    """Inspects binary header magic bytes to confirm PDF, PNG, JPEG, or WebP."""
    if len(data) < 12:
        return None
    if data[:5] == b"%PDF-":
        return "application/pdf"
    if data[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def render_pdf_bytes_to_images(
    pdf_bytes: bytes,
    dpi: int = 300,
    max_pages: int = MAX_PDF_PAGES_PER_CALL,
) -> List[Image.Image]:
    """Rasterizes PDF pages to RGB PIL Images at the requested DPI offline via pypdfium2."""
    try:
        import pypdfium2 as pdfium  # type: ignore
    except ImportError as exc:
        raise RuntimeError(
            "pypdfium2 is required for direct PDF rasterization. Run: pip install pypdfium2"
        ) from exc

    safe_dpi = max(120, min(360, int(dpi)))
    scale = safe_dpi / 72.0

    doc = pdfium.PdfDocument(pdf_bytes)
    images: List[Image.Image] = []
    try:
        total = min(len(doc), max(1, max_pages))
        for page_index in range(total):
            page = doc[page_index]
            try:
                bitmap = page.render(scale=scale)
                pil_img = bitmap.to_pil().convert("RGB")
                images.append(pil_img)
            finally:
                page.close()
    finally:
        doc.close()

    return images


def _estimate_small_skew_angle(gray_array: np.ndarray) -> float:
    """Fast projection-profile skew estimator for tilted book scans within [-4.5, +4.5] deg."""
    h, w = gray_array.shape
    # Downscale heavily for sub-50ms deskew estimation
    step_y = max(1, h // 320)
    step_x = max(1, w // 320)
    small = gray_array[::step_y, ::step_x]
    ink_mask = (small < 195).astype(np.float32)

    if float(ink_mask.mean()) < 0.01:
        return 0.0

    pil_small = Image.fromarray((ink_mask * 255).astype(np.uint8))
    best_angle = 0.0
    best_score = -1.0

    # Coarse search in 0.75-degree steps
    for idx in range(-6, 7):
        angle = idx * 0.75
        rotated = pil_small.rotate(angle, resample=Image.Resampling.BILINEAR, fillcolor=0)
        arr = np.asarray(rotated, dtype=np.float32)
        row_sums = arr.sum(axis=1)
        # Higher horizontal projection variance = straighter text lines
        score = float(np.var(row_sums))
        if score > best_score:
            best_score = score
            best_angle = angle

    return best_angle if abs(best_angle) >= 0.75 else 0.0


def preprocess_arabic_page(
    image: Image.Image,
    *,
    grayscale: bool = True,
    enhance_contrast: bool = True,
    deskew: bool = True,
) -> Image.Image:
    """Prepares a scanned Arabic page for Surya OCR / PaddleOCR while preserving tashkeel.

    Returns an RGB PIL Image (expected by both Surya and PaddleOCR).
    """
    # Respect camera EXIF orientation first
    img = ImageOps.exif_transpose(image).convert("RGB")

    # Upscale low-resolution scans so small Arabic diacritics remain legible
    w, h = img.size
    if w < MIN_TARGET_WIDTH and max(w, h) * 2 <= MAX_IMAGE_DIMENSION:
        factor = min(2.0, MIN_TARGET_WIDTH / max(1, w))
        img = img.resize(
            (int(round(w * factor)), int(round(h * factor))),
            resample=Image.Resampling.BICUBIC,
        )
    elif max(w, h) > MAX_IMAGE_DIMENSION:
        scale = MAX_IMAGE_DIMENSION / float(max(w, h))
        img = img.resize(
            (max(1, int(round(w * scale))), max(1, int(round(h * scale)))),
            resample=Image.Resampling.LANCZOS,
        )

    gray = np.asarray(img.convert("L"), dtype=np.float32)

    if deskew:
        angle = _estimate_small_skew_angle(gray)
        if abs(angle) >= 0.75:
            img = img.rotate(
                angle,
                resample=Image.Resampling.BICUBIC,
                expand=True,
                fillcolor=(255, 255, 255),
            )
            gray = np.asarray(img.convert("L"), dtype=np.float32)

    if grayscale:
        if enhance_contrast:
            # Gentle aged-paper background lift + ink contrast boost without eroding diacritics
            p_low = float(np.percentile(gray, 2))
            p_high = float(np.percentile(gray, 92))
            span = max(25.0, p_high - p_low)
            norm = (gray - p_low) * (255.0 / span)
            norm = (norm - 135.0) * 1.24 + 145.0
            norm = np.where(norm > 232.0, 255.0, norm)
            norm = np.clip(norm, 0.0, 255.0).astype(np.uint8)
        else:
            norm = np.clip(gray, 0.0, 255.0).astype(np.uint8)
        return Image.fromarray(norm, mode="L").convert("RGB")

    if enhance_contrast:
        arr = np.asarray(img, dtype=np.float32)
        arr = (arr - 128.0) * 1.18 + 128.0
        arr = np.clip(arr, 0.0, 255.0).astype(np.uint8)
        return Image.fromarray(arr, mode="RGB")

    return img


def load_pages_from_upload(
    file_bytes: bytes,
    *,
    dpi: int = 300,
    grayscale: bool = True,
    enhance_contrast: bool = True,
    deskew: bool = True,
) -> Tuple[str, List[Image.Image]]:
    """Verifies uploaded bytes and returns (mime_type, preprocessed_rgb_pages)."""
    if not file_bytes:
        raise ValueError("Uploaded file is empty.")
    if len(file_bytes) > MAX_FILE_BYTES:
        raise ValueError("Uploaded file exceeds 15 MB limit.")

    mime = detect_verified_mime(file_bytes)
    if mime is None:
        raise ValueError("Unsupported file signature. Accepted formats: PDF, PNG, JPG, WebP.")

    if mime == "application/pdf":
        raw_pages = render_pdf_bytes_to_images(file_bytes, dpi=dpi)
    else:
        with Image.open(io.BytesIO(file_bytes)) as opened:
            raw_pages = [opened.convert("RGB")]

    processed = [
        preprocess_arabic_page(
            page,
            grayscale=grayscale,
            enhance_contrast=enhance_contrast,
            deskew=deskew,
        )
        for page in raw_pages
    ]
    return mime, processed
