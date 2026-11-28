from detection.stream import run_stream


def detect_video(root, model, path, on_done=None):
    return run_stream(root, model, path, "Detected Potholes", on_done)
