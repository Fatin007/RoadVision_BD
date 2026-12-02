// Calls to the RoadVision processing API (forwarded to Python by next.config.ts).

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "/api").replace(/\/$/, "");

export type LocationSource = "exif" | "device" | "manual";

export type Authority = { id: number; name: string; name_bn: string | null; kind: string };

export type UploadResponse = {
  id: string;
  status: "processing";
  location: { lat: number; lng: number; source: LocationSource; accuracy_m: number | null };
  authority: Authority | null;
};

export type StageName = "original" | "enhanced" | "restored" | "morphology" | "segmented" | "detected";

export type Report = {
  id: string;
  status: "processing" | "done" | "no_pothole" | "failed" | "rejected";
  pothole_id: number | null;
  lat: number;
  lng: number;
  location_source: LocationSource | "video_meta";
  accuracy_m: number | null;
  pothole_count: number | null;
  max_confidence: number | null;
  mask_area_ratio: number | null;
  detections: { box: [number, number, number, number]; conf: number; mask_ratio: number | null }[] | null;
  processing_ms: number | null;
  error: string | null;
  captured_at: string | null;
  created_at: string;
  authority_name: string | null;
  authority_name_bn: string | null;
  stages: Partial<Record<StageName, { public_id: string; url: string | null; width: number; height: number }>>;
  is_mine: boolean;
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function errorMessage(status: number, body: unknown): string {
  const detail = (body as { detail?: unknown })?.detail;
  if (typeof detail === "string") return detail;
  if (status === 0) return "Can't reach the server. Check your connection and try again.";
  if (status === 502 || status === 503 || status === 504)
    return "The processing server isn't running. Start it with: python webapp/run_api.py";
  return `Something went wrong (error ${status}). Please try again.`;
}

export type UploadFields = {
  lat: number;
  lng: number;
  source: LocationSource;
  accuracy: number | null;
  capturedAt: Date | null;
};

/** Upload a photo. Uses XMLHttpRequest because fetch can't report upload progress. */
export function uploadReport(
  photo: Blob,
  fields: UploadFields,
  token: string,
  onProgress: (fraction: number) => void,
): Promise<UploadResponse> {
  const form = new FormData();
  form.append("file", photo, "photo.jpg");
  form.append("lat", String(fields.lat));
  form.append("lng", String(fields.lng));
  form.append("location_source", fields.source);
  if (fields.accuracy != null) form.append("accuracy_m", String(Math.round(fields.accuracy)));
  if (fields.capturedAt) form.append("captured_at", fields.capturedAt.toISOString());

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${API_BASE}/reports`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status === 202) resolve(body as UploadResponse);
      else reject(new ApiError(errorMessage(xhr.status, body), xhr.status));
    };
    xhr.onerror = () => reject(new ApiError(errorMessage(0, null), 0));
    xhr.send(form);
  });
}

export async function getReport(id: string, token?: string): Promise<Report> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/reports/${id}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      cache: "no-store",
    });
  } catch {
    throw new ApiError(errorMessage(0, null), 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(errorMessage(res.status, body), res.status);
  return body as Report;
}
