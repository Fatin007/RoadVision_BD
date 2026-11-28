from pathlib import Path

from ultralytics import YOLO

# Resolve relative to the project root so the app works from any working directory.
MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "best.pt"


def load_model():
    return YOLO(str(MODEL_PATH))
