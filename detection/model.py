from pathlib import Path

from ultralytics import YOLO

# Resolve relative to the project root so the app works from any working directory.
# Drop newly trained weights (e.g. YOLO26-seg from the notebook) here as best.pt.
MODEL_PATH = Path(__file__).resolve().parent.parent / "models" / "best.pt"


def load_model():
    if not MODEL_PATH.exists():
        raise FileNotFoundError(
            f"No trained weights at {MODEL_PATH}. Train with PotholeDetection_py.ipynb "
            "and copy the resulting best.pt there."
        )
    return YOLO(str(MODEL_PATH))
