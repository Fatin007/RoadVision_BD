// What each pipeline stage is, matching webapp/server/app/pipeline.py and processing/*.py.

import type { StageName } from "./api";

export type StageInfo = {
  name: StageName;
  title: string;
  operation: string;
  params: string;
  purpose: string;
};

export const STAGES: StageInfo[] = [
  {
    name: "original",
    title: "Original",
    operation: "Uploaded photo",
    params: "Longest side ≤ 1280 px · re-encoded without location metadata",
    purpose: "The input to every step below. Each step runs on this photo independently, not on the previous step's output.",
  },
  {
    name: "enhanced",
    title: "Enhancement",
    operation: "Histogram equalization",
    params: "Grayscale · cv2.equalizeHist",
    purpose: "Spreads brightness over the full range, so the dark edges and shadows of a pothole stand out from the road.",
  },
  {
    name: "restored",
    title: "Restoration",
    operation: "Gaussian blur",
    params: "5×5 kernel · σ chosen automatically",
    purpose: "Smooths sensor noise and fine asphalt texture that would otherwise look like tiny cracks.",
  },
  {
    name: "morphology",
    title: "Morphology",
    operation: "Morphological closing",
    params: "Grayscale · 5×5 square kernel",
    purpose: "Dilation then erosion: fills small dark gaps and thin cracks, leaving larger damaged regions as solid shapes.",
  },
  {
    name: "segmented",
    title: "Segmentation",
    operation: "Adaptive threshold",
    params: "Gaussian · block 11 · C = 2 · inverted",
    purpose: "Compares each pixel with its neighbourhood: locally darker areas, such as holes and their shadows, become white.",
  },
  {
    name: "detected",
    title: "Detection",
    operation: "YOLO instance segmentation",
    params: "Model best.pt · one class: Pothole",
    purpose: "The trained model finds each pothole: red shading is its outline, the green box and percentage its location and confidence.",
  },
];

export const stageInfo = (name: StageName) => STAGES.find((s) => s.name === name)!;
