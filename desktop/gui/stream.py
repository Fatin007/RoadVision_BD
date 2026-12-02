import cv2


class Stream:
    """Reads frames from a video file or camera inside the Tk event loop.

    Each frame is read and processed in a Tk `after` callback, so the window stays
    responsive. `process(frame)` returns (output, count); `on_frame(frame, output, count)`
    receives the result; `on_done()` runs once when the stream ends or is stopped.
    """

    def __init__(self, root, source, process, on_frame, on_done=None):
        self.root = root
        self.source = source
        self.process = process
        self.on_frame = on_frame
        self.on_done = on_done
        self.cap = None
        self.running = False

    def start(self):
        self.cap = cv2.VideoCapture(self.source)
        if not self.cap.isOpened():
            self.cap.release()
            return False
        self.running = True
        self.root.after(0, self._step)
        return True

    def stop(self):
        if not self.running:
            return
        self.running = False
        self.cap.release()
        if self.on_done is not None:
            self.on_done()

    def _step(self):
        if not self.running:
            return
        ret, frame = self.cap.read()
        if not ret:
            self.stop()
            return
        output, count = self.process(frame)
        self.on_frame(frame, output, count)
        if self.running:
            self.root.after(1, self._step)
