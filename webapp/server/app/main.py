"""RoadVision BD processing API.

Sprint 0: a walking skeleton. The model loads in a background thread at startup so
the container answers /health immediately, even while the weights are loading.
"""

import os
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from detection.model import MODEL_PATH, load_model

state = {"model": None, "status": "loading", "error": None}


def _load():
    try:
        state["model"] = load_model()
        state["status"] = "ready"
    except Exception as exc:  # reported through /health
        state["status"] = "error"
        state["error"] = str(exc)


@asynccontextmanager
async def lifespan(_app):
    threading.Thread(target=_load, daemon=True).start()
    yield


app = FastAPI(title="RoadVision BD API", version="0.1.0", lifespan=lifespan)

origins = [o.strip() for o in os.getenv("WEB_ORIGIN", "http://localhost:3000").split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type"],
)


@app.get("/health")
def health():
    model = state["model"]
    return {
        "status": "ok",
        "model": state["status"],
        "weights": MODEL_PATH.name,
        "task": getattr(model, "task", None),
        "error": state["error"],
    }
