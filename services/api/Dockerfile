# Shared Python image for the API and the worker (build context: ./services).
# python:3.12-slim and all apt packages are available for linux/amd64 and linux/arm64.
FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-deu tesseract-ocr-fra tesseract-ocr-spa \
      libgl1 libglib2.0-0 fonts-dejavu-core curl \
 && apt-get clean && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY api/requirements.txt /srv/requirements.txt
RUN pip install -r /srv/requirements.txt
COPY api/ /srv/
COPY worker/worker /srv/worker
RUN useradd --create-home --uid 10001 app && chown -R app /srv
USER app
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
