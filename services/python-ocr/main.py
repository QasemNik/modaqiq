"""Enterprise Offline Arabic OCR & Image Preprocessing FastAPI Microservice.

Connects seamlessly to «مدقّق» (Modaqiq) via server-side environment variables:
  PYTHON_OCR_URL="http://127.0.0.1:8000"
  PYTHON_OCR_API_KEY="optional-shared-secret"

Endpoints:
  GET  /health  -> Reports service status, installed backends (surya / paddleocr), and GPU state.
  POST /ocr     -> Accepts PDF/PNG/JPG/WebP (<= 15 MB), preprocesses offline, and runs Arabic OCR.
"""

from __future__ import annotations

import hmac
import os
import time
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from engines import get_installed_backends, is_cuda_available, run_offline_arabic_ocr
from preprocess import MAX_FILE_BYTES, load_pages_from_upload

SERVICE_API_KEY = os.getenv("PYTHON_OCR_API_KEY", "").strip()

app = FastAPI(
    title="Modaqiq Offline Arabic OCR Service",
    description="Enterprise offline Arabic image preprocessing & OCR service (Surya OCR / PaddleOCR).",
    version="1.0.0",
)

SECURITY_HEADERS = {
    "Cache-Control": "no-store, max-age=0",
    "X-Content-Type-Options": "nosniff",
}


def verify_optional_api_key(authorization: str | None = Header(default=None)) -> None:
    """Enforces constant-time Bearer token authentication when PYTHON_OCR_API_KEY is configured."""
    if not SERVICE_API_KEY:
        return
    expected = f"Bearer {SERVICE_API_KEY}"
    if not authorization or not hmac.compare_digest(authorization, expected):
        raise HTTPException(status_code=401, detail="Unauthorized OCR service request.")


@app.get("/health")
def health_check() -> JSONResponse:
    installed = get_installed_backends()
    return JSONResponse(
        content={
            "status": "ok",
            "installed_backends": installed,
            "default_backend": installed[0] if installed else None,
            "cuda_available": is_cuda_available(),
            "max_file_mb": MAX_FILE_BYTES // (1024 * 1024),
        },
        headers=SECURITY_HEADERS,
    )


@app.post("/ocr")
async def extract_arabic_ocr(
    file: UploadFile = File(...),
    backend: Literal["auto", "surya", "paddleocr"] = Form("auto"),
    dpi: int = Form(300),
    grayscale: bool = Form(True),
    enhance_contrast: bool = Form(True),
    deskew: bool = Form(True),
    _: None = Depends(verify_optional_api_key),
) -> JSONResponse:
    started = time.perf_counter()
    safe_dpi = max(120, min(360, int(dpi)))

    # Stream-read with strict byte cap to protect server memory
    chunks: list[bytes] = []
    total_read = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total_read += len(chunk)
        if total_read > MAX_FILE_BYTES:
            raise HTTPException(
                status_code=400,
                detail="File exceeds the 15 MB maximum upload limit.",
            )
        chunks.append(chunk)
    raw_bytes = b"".join(chunks)

    try:
        mime, pages = await run_in_threadpool(
            load_pages_from_upload,
            raw_bytes,
            dpi=safe_dpi,
            grayscale=grayscale,
            enhance_contrast=enhance_contrast,
            deskew=deskew,
        )
    except ValueError as err:
        raise HTTPException(status_code=400, detail=str(err)) from err
    except RuntimeError as err:
        raise HTTPException(status_code=503, detail=str(err)) from err

    try:
        backend_used, text = await run_in_threadpool(
            run_offline_arabic_ocr,
            pages,
            requested_backend=backend,
        )
    except RuntimeError as err:
        raise HTTPException(status_code=503, detail=str(err)) from err
    except Exception as err:
        raise HTTPException(
            status_code=500,
            detail="OCR processing failed inside the Python offline engine.",
        ) from err

    latency_ms = int((time.perf_counter() - started) * 1000)
    return JSONResponse(
        content={
            "text": text,
            "backend_used": backend_used,
            "mime_type": mime,
            "pages_processed": len(pages),
            "latency_ms": latency_ms,
        },
        headers=SECURITY_HEADERS,
    )
