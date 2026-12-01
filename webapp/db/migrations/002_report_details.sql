-- Sprint 2: details the processing API records for each report.

alter table reports
  add column detections    jsonb,   -- [{"box": [x1, y1, x2, y2], "conf": 0.91, "mask_ratio": 0.012}, ...]
  add column image_width   int,     -- size of the processed image (after resizing)
  add column image_height  int,
  add column processing_ms int,     -- time spent in the pipeline
  add column model         text;    -- weights file used, e.g. "best.pt"
