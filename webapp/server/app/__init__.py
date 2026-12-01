import os

# Ultralytics installs missing packages with pip at runtime by default (for example a HEIC
# plugin the first time Pillow can't identify a file). A server must never do that in
# response to an upload, so turn it off before Ultralytics is imported anywhere.
os.environ.setdefault("YOLO_AUTOINSTALL", "false")
