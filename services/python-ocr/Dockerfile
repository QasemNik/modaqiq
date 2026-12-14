FROM python:3.11-slim

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgl1 \
    libglib2.0-0 \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Choose your offline Arabic OCR backend at build time:
#   --build-arg OCR_BACKEND=surya
#   --build-arg OCR_BACKEND=paddleocr
#   --build-arg OCR_BACKEND=both
ARG OCR_BACKEND=surya
RUN if [ "$OCR_BACKEND" = "surya" ] || [ "$OCR_BACKEND" = "both" ]; then \
      pip install --no-cache-dir "surya-ocr>=0.8.0"; \
    fi && \
    if [ "$OCR_BACKEND" = "paddleocr" ] || [ "$OCR_BACKEND" = "both" ]; then \
      pip install --no-cache-dir paddlepaddle "paddleocr>=2.9.0"; \
    fi

COPY preprocess.py engines.py main.py ./

EXPOSE 8000

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000"]
