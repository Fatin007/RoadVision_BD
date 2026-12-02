"use client";

// Map and pothole data, read straight from Supabase with the public (publishable) key.
// Each function wraps one Postgres function from webapp/db/migrations; RLS decides what is visible.

import { supabase } from "./supabase";

export type PotholeStatus = "open" | "notified" | "acknowledged" | "fixed";

export type PotholePin = {
  id: number;
  lat: number;
  lng: number;
  status: PotholeStatus;
  report_count: number;
  max_confidence: number | null;
  last_reported_at: string;
  authority_id: number | null;
};

export type AreaHit = {
  area_type: "authority" | "admin";
  id: number;
  name: string;
  name_bn: string | null;
  subtype: string; // city_corporation, cantonment_board, division, district, upazila
  parent_name: string | null;
};

export type AreaOutline = {
  name: string;
  geojson: GeoJSON.Geometry;
  west: number;
  south: number;
  east: number;
  north: number;
};

export type PotholeDetail = {
  id: number;
  lat: number;
  lng: number;
  status: PotholeStatus;
  report_count: number;
  max_confidence: number | null;
  first_reported_at: string;
  last_reported_at: string;
  notified_at: string | null;
  authority_id: number | null;
  authority_name: string | null;
  authority_name_bn: string | null;
  authority_kind: string | null;
  boundary_quality: string | null;
};

export type NearbyReport = {
  id: string;
  pothole_id: number | null;
  lat: number;
  lng: number;
  distance_m: number;
  location_source: string;
  accuracy_m: number | null;
  media_type: string;
  pothole_count: number | null;
  max_confidence: number | null;
  captured_at: string | null;
  created_at: string;
  original_public_id: string | null;
  detected_public_id: string | null;
};

/** 20 ft, the radius used to group reports into one pothole. */
export const RADIUS_M = 6.1;

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T[]> {
  const { data, error } = await supabase().rpc(fn, args);
  if (error) throw new Error(`Couldn't load data (${error.message})`);
  return (data ?? []) as T[];
}

export const potholesInBbox = (west: number, south: number, east: number, north: number) =>
  call<PotholePin>("potholes_in_bbox", { p_west: west, p_south: south, p_east: east, p_north: north });

export const potholesInArea = (type: AreaHit["area_type"], id: number) =>
  call<PotholePin>("potholes_in_area", { p_type: type, p_id: id });

export const searchAreas = (q: string) => call<AreaHit>("search_areas", { p_q: q, p_limit: 8 });

export const areaBoundary = async (type: AreaHit["area_type"], id: number) =>
  (await call<AreaOutline>("area_boundary", { p_type: type, p_id: id }))[0] ?? null;

export const potholeDetail = async (id: number) =>
  (await call<PotholeDetail>("pothole_detail", { p_id: id }))[0] ?? null;

export const reportsNear = (lat: number, lng: number, radius = RADIUS_M) =>
  call<NearbyReport>("reports_near", { p_lat: lat, p_lng: lng, p_radius_m: radius });

export const STATUS_STYLE: Record<PotholeStatus, { label: string; color: string }> = {
  open: { label: "Reported", color: "#ef4444" },
  notified: { label: "Authority notified", color: "#f59e0b" },
  acknowledged: { label: "Acknowledged", color: "#3b82f6" },
  fixed: { label: "Fixed", color: "#22c55e" },
};

export const AREA_KIND_LABEL: Record<string, string> = {
  city_corporation: "City corporation",
  cantonment_board: "Cantonment",
  division: "Division",
  district: "District",
  upazila: "Upazila / thana",
};

export function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  const units: [number, string][] = [[86400 * 365, "year"], [86400 * 30, "month"], [86400, "day"], [3600, "hour"], [60, "minute"]];
  for (const [secs, name] of units) {
    if (s >= secs) {
      const n = Math.floor(s / secs);
      return `${n} ${name}${n === 1 ? "" : "s"} ago`;
    }
  }
  return "just now";
}

// --- Report pages ------------------------------------------------------------------------

export type Detection = { box: [number, number, number, number]; conf: number; mask_ratio: number | null };

export type ReportDetail = {
  id: string;
  status: "processing" | "done" | "no_pothole" | "failed" | "rejected";
  pothole_id: number | null;
  lat: number;
  lng: number;
  location_source: string;
  accuracy_m: number | null;
  media_type: string;
  pothole_count: number | null;
  max_confidence: number | null;
  mask_area_ratio: number | null;
  detections: Detection[] | null;
  image_width: number | null;
  image_height: number | null;
  processing_ms: number | null;
  model: string | null;
  error: string | null;
  captured_at: string | null;
  created_at: string;
  is_mine: boolean;
  authority_name: string | null;
  authority_name_bn: string | null;
  authority_kind: string | null;
  stages: Partial<Record<import("./api").StageName, { public_id: string; width: number; height: number }>>;
  video_duration_s: number | null;
  video_frame_s: number | null;
};

export type MyReport = {
  id: string;
  status: ReportDetail["status"];
  created_at: string;
  pothole_id: number | null;
  pothole_count: number | null;
  max_confidence: number | null;
  error: string | null;
  authority_name: string | null;
  detected_public_id: string | null;
};

/** One report. Finished reports are public; unfinished ones only for their owner (RLS). */
export const reportDetail = async (id: string) =>
  (await call<ReportDetail>("report_detail", { p_id: id }))[0] ?? null;

/** The signed-in user's reports, newest first. */
export const myReports = () => call<MyReport>("my_reports", { p_limit: 100 });

export const REPORT_STATUS: Record<ReportDetail["status"], { label: string; tone: string }> = {
  processing: { label: "Processing", tone: "text-amber-300" },
  done: { label: "Recorded", tone: "text-green-400" },
  no_pothole: { label: "No pothole found", tone: "text-muted" },
  failed: { label: "Failed", tone: "text-red-400" },
  rejected: { label: "Removed", tone: "text-faint" },
};

/** Is the signed-in user an admin (may reject reports)? False when signed out. */
export async function isAdmin(): Promise<boolean> {
  const { data, error } = await supabase().rpc("is_admin");
  return !error && data === true;
}

/** Is the point inside Bangladesh? Lets the report form warn before uploading. */
export async function inBangladesh(lat: number, lng: number): Promise<boolean | null> {
  const { data, error } = await supabase().rpc("in_bangladesh", { p_lat: lat, p_lng: lng });
  return error ? null : data === true; // null: couldn't check, let the server decide
}

/** "0:07" */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export const isUuid = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

// --- Authority page ------------------------------------------------------------------------

export type AuthoritySummary = {
  id: number;
  name: string;
  name_bn: string | null;
  kind: string;
  boundary_quality: string;
  website: string | null;
  district_name: string | null;
  open_count: number;
  notified_count: number;
  acknowledged_count: number;
  fixed_count: number;
  report_count: number;
  last_notified_at: string | null;
  notifications_enabled: boolean;
};

export const authoritySummary = async (id: number) =>
  (await call<AuthoritySummary>("authority_summary", { p_id: id }))[0] ?? null;

export const AUTHORITY_KIND_LABEL: Record<string, string> = {
  city_corporation: "City corporation",
  cantonment_board: "Cantonment board",
  pourashava: "Pourashava",
  upazila_lged: "Upazila (LGED Upazila Engineer)",
  rhd: "Roads and Highways Department",
};
