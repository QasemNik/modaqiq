# Modaqiq Offline Python Arabic OCR Service (FastAPI + Surya / PaddleOCR)

Enterprise offline image-preprocessing and Arabic OCR microservice designed to connect directly to **«مدقّق» (Modaqiq)** without requiring any Python runtime on end-user browsers or breaking deployments where Python is not installed.

## Features
- **100% Offline Arabic Preprocessing (`preprocess.py`)**: 150/200/300 DPI PDF rasterization via `pypdfium2` (zero Poppler requirement), aged-paper background normalization that protects delicate Arabic diacritics (*tashkeel*), low-res upscaling, and automatic skew correction.
- **Dual Arabic OCR Backends (`engines.py`)**: Supports **Surya OCR** and **PaddleOCR (`lang="ar"`)** with RTL reading-order reconstruction and automatic bottom-footnote separation (`---`).
- **Safe Health Discovery (`GET /health`)**: Modaqiq probes `/health` automatically; if the service is offline or only one backend is installed, Modaqiq cleanly marks each backend Active/Inactive in the UI without crashing.

## Quick Local Run
```bash
cd services/python-ocr
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt

# Install Surya OCR and/or PaddleOCR:
pip install surya-ocr
# and/or:
pip install paddlepaddle paddleocr

uvicorn main:app --host 127.0.0.1 --port 8000
```

## Connect to Modaqiq (`.env.local`)
```env
PYTHON_OCR_URL="http://127.0.0.1:8000"
# Optional shared secret (set the same value in the FastAPI process env):
PYTHON_OCR_API_KEY=""
```

## Enterprise Docker Build
```bash
docker build --build-arg OCR_BACKEND=both -t modaqiq-python-ocr ./services/python-ocr
docker run -p 8000:8000 modaqiq-python-ocr
```
