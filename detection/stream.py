import cv2

from detection.draw import annotate


def run_stream(root, model, source, window_name, on_done=None):
    """Show live detections from a video file or camera without blocking the Tk event loop.

    Each frame is processed in a Tk `after` callback, so the main window keeps responding.
    The stream stops at end of input, when 'q' is pressed, or when its window is closed.
    Returns False if the source could not be opened.
    """
    cap = cv2.VideoCapture(source)
    if not cap.isOpened():
        cap.release()
        return False

    def stop():
        cap.release()
        try:
            cv2.destroyWindow(window_name)
        except cv2.error:
            pass
        if on_done is not None:
            on_done()

    def step():
        ret, frame = cap.read()
        if not ret:
            stop()
            return

        cv2.imshow(window_name, annotate(model, frame))
        key = cv2.waitKey(1) & 0xFF
        closed = cv2.getWindowProperty(window_name, cv2.WND_PROP_VISIBLE) < 1
        if key == ord('q') or closed:
            stop()
            return

        root.after(1, step)

    root.after(0, step)
    return True
