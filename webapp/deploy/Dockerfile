# PARKED: not used while the project runs locally. See webapp/deploy/README.md.
# Build from the repository root:  docker build -f webapp/deploy/Dockerfile -t roadvision-api .
FROM python:3.12-slim

# libgl1 / libglib2.0-0: needed by opencv-python (pulled in by ultralytics)
# ffmpeg: video metadata and frame reading (Sprint 7)
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 ffmpeg \
    && rm -rf /var/lib/apt/lists/*

# CPU-only PyTorch keeps the image far smaller than the default CUDA build.
RUN pip install --no-cache-dir torch torchvision --index-url https://download.pytorch.org/whl/cpu

COPY webapp/server/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt

# Run as an unprivileged user.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PYTHONUNBUFFERED=1 \
    YOLO_CONFIG_DIR=/tmp/Ultralytics
WORKDIR /home/user/app

# Mirror the repository layout so `from detection.model import ...` works unchanged.
COPY --chown=user processing ./processing
COPY --chown=user detection ./detection
COPY --chown=user models ./models
COPY --chown=user webapp/__init__.py ./webapp/__init__.py
COPY --chown=user webapp/server ./webapp/server

EXPOSE 7860
# --proxy-headers: trust X-Forwarded-* from Caddy, so client IPs and https URLs are correct.
CMD ["uvicorn", "webapp.server.app.main:app", "--host", "0.0.0.0", "--port", "7860", \
     "--proxy-headers", "--forwarded-allow-ips", "*"]
