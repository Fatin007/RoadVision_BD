from detection.stream import run_stream


def detect_camera(root, model, camera_index=0, on_done=None):
    return run_stream(root, model, camera_index, "Live Detection", on_done)
