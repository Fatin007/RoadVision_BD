// Calls to the RoadVision processing API (forwarded to Python by next.config.ts).

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "/api").replace(/\/$/, "");

export type LocationSource = "exif" | "device" | "manual";

export type Authority = { id: number; name: string; name_bn: string | null; kind: string };

export type MediaType = "image" | "video";

export type UploadResponse = {
  id: string;
  status: "processing";
  media_type: MediaType;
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
  media_type: MediaType;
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
  video_duration_s: number | null;
  video_frame_s: number | null;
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
  if (status === 413) return "The file is too large to upload.";
  // 502-504, or a bare 500 from the website's proxy when nothing answers on the API port.
  if (status === 502 || status === 503 || status === 504 || (status === 500 && body === null))
    return "The processing server isn't running. Start it with: python webapp/run_api.py";
  return `Something went wrong (error ${status}). Please try again.`;
}

/** Location is optional only for videos, whose own GPS the server reads. */
export type UploadFields = {
  lat?: number;
  lng?: number;
  source?: LocationSource;
  accuracy?: number | null;
  capturedAt: Date | null;
};

/** Upload a photo or video. Uses XMLHttpRequest because fetch can't report upload progress. */
export function uploadReport(
  media: Blob,
  filename: string,
  fields: UploadFields,
  token: string,
  onProgress: (fraction: number) => void,
): Promise<UploadResponse> {
  const form = new FormData();
  form.append("file", media, filename);
  if (fields.lat != null && fields.lng != null) {
    form.append("lat", String(fields.lat));
    form.append("lng", String(fields.lng));
    form.append("location_source", fields.source ?? "manual");
  }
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

export type Quota = { limit: number; used: number; remaining: number; resets_at: string; is_admin: boolean };

async function apiJson<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, ...(init.body ? { "Content-Type": "application/json" } : {}) },
      cache: "no-store",
    });
  } catch {
    throw new ApiError(errorMessage(0, null), 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(errorMessage(res.status, body), res.status);
  return body as T;
}

/** How many reports the user can still send today. */
export const getQuota = (token: string) => apiJson<Quota>("/me/quota", token);

/** Admins: hide a report and delete its images. */
export const rejectReport = (id: string, reason: string, token: string) =>
  apiJson<{ id: string; status: "rejected"; pothole_id: number | null }>(`/reports/${id}/reject`, token, {
    method: "POST",
    body: JSON.stringify({ reason: reason.trim() || null }),
  });

/** Delete one of your own reports, with its images. */
export const deleteMyReport = (id: string, token: string) =>
  apiJson<{ id: string; deleted: true }>(`/reports/${id}`, token, { method: "DELETE" });

/** Delete your account and everything you reported. */
export const deleteMyAccount = (token: string) =>
  apiJson<{ deleted: true; reports_deleted: number }>("/me", token, { method: "DELETE" });

/** Feedback from a tester; works without signing in. */
export async function sendFeedback(message: string, page: string, lang: string, token?: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ message, page, lang }),
    });
  } catch {
    throw new ApiError(errorMessage(0, null), 0);
  }
  if (!res.ok) throw new ApiError(errorMessage(res.status, await res.json().catch(() => null)), res.status);
}
