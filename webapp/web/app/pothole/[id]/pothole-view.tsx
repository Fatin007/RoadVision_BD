"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { thumbnail } from "@/lib/cloudinary";
import {
  potholeDetail,
  reportsNear,
  STATUS_STYLE,
  timeAgo,
  type NearbyReport,
  type PotholeDetail,
} from "@/lib/data";

const RadiusMap = dynamic(() => import("./radius-map"), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse rounded-xl bg-panel" />,
});

const SOURCE_LABEL: Record<string, string> = {
  exif: "photo GPS",
  device: "phone GPS",
  manual: "set on map",
  video_meta: "video GPS",
};

const KIND_LABEL: Record<string, string> = {
  city_corporation: "City corporation",
  cantonment_board: "Cantonment board",
  pourashava: "Pourashava",
  upazila_lged: "Upazila (LGED Upazila Engineer)",
  rhd: "Roads and Highways Department",
};

type State =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "ready"; pothole: PotholeDetail; reports: NearbyReport[] };

export default function PotholeView() {
  const { id } = useParams<{ id: string }>();
  const [state, setState] = useState<State>({ kind: "loading" });
  const n = Number(id);
  const validId = Number.isInteger(n) && n > 0;

  useEffect(() => {
    if (!validId) return;
    let cancelled = false;
    (async () => {
      try {
        const pothole = await potholeDetail(n);
        if (!pothole) return !cancelled && setState({ kind: "missing" });
        const reports = await reportsNear(pothole.lat, pothole.lng);
        if (!cancelled) setState({ kind: "ready", pothole, reports });
      } catch (e) {
        if (!cancelled) setState({ kind: "error", message: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [n, validId]);

  if (validId && state.kind === "loading") return <p className="text-sm text-muted">Loading…</p>;
  if (!validId || state.kind === "missing") {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">Pothole not found</h1>
        <p className="text-sm text-muted">It may have been removed, or the link is wrong.</p>
        <Link href="/" className="text-sm text-accent hover:underline">← Back to the map</Link>
      </div>
    );
  }
  if (state.kind === "error") return <p className="text-sm text-red-400">{state.message}</p>;
  if (state.kind !== "ready") return <p className="text-sm text-muted">Loading…</p>;

  const { pothole: p, reports } = state;
  const status = STATUS_STYLE[p.status];
  const mapsLink = `https://www.google.com/maps?q=${p.lat},${p.lng}`;

  return (
    <div className="space-y-6">
      <Link href="/" className="text-sm text-muted hover:text-foreground">← Map</Link>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Pothole #{p.id}</h1>
          <p className="text-sm text-muted">
            {p.report_count} report{p.report_count === 1 ? "" : "s"} · first {timeAgo(p.first_reported_at)} · latest{" "}
            {timeAgo(p.last_reported_at)}
          </p>
        </div>
        <span
          className="rounded-full border px-3 py-1 text-sm"
          style={{ color: status.color, borderColor: `${status.color}66`, background: `${status.color}14` }}
        >
          {status.label}
        </span>
      </header>

      <div className="grid gap-4 md:grid-cols-[1fr_18rem]">
        <RadiusMap pothole={p} reports={reports} />
        <aside className="space-y-3">
          {p.authority_name && (
            <div className="rounded-xl border border-line bg-surface p-4 text-sm">
              <div className="text-faint">Responsible authority</div>
              <div className="mt-0.5 font-medium">
                {p.authority_id != null ? (
                  <Link href={`/authority/${p.authority_id}`} className="hover:text-accent hover:underline">{p.authority_name}</Link>
                ) : (
                  p.authority_name
                )}
              </div>
              {p.authority_name_bn && <div className="text-muted">{p.authority_name_bn}</div>}
              {p.authority_kind && <div className="mt-1 text-xs text-faint">{KIND_LABEL[p.authority_kind] ?? p.authority_kind}</div>}
              {p.boundary_quality === "approximate" && (
                <div className="mt-1 text-xs text-faint">Assigned from an approximate boundary.</div>
              )}
            </div>
          )}
          <div className="rounded-xl border border-line bg-surface p-4 text-sm">
            <div className="text-faint">Location</div>
            <div className="mt-0.5 font-mono text-xs">
              {p.lat.toFixed(6)}, {p.lng.toFixed(6)}
            </div>
            <a href={mapsLink} target="_blank" rel="noreferrer" className="mt-1 inline-block text-accent hover:underline">
              Open in Google Maps
            </a>
          </div>
        </aside>
      </div>

      <section className="space-y-3">
        <h2 className="font-medium">
          Photos within 20 ft <span className="font-normal text-muted">({reports.length})</span>
        </h2>
        {reports.length === 0 ? (
          <p className="text-sm text-muted">No photos are visible for this spot.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {reports.map((r) => (
              <li key={r.id}>
                <ReportCard report={r} />
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-faint">
          Phone locations can be off by several metres, so a nearby photo may show a neighbouring pothole.
        </p>
      </section>
    </div>
  );
}

function ReportCard({ report: r }: { report: NearbyReport }) {
  const id = r.detected_public_id ?? r.original_public_id;
  const thumb = id ? thumbnail(id) : null;
  const when = new Date(r.captured_at ?? r.created_at);
  return (
    <Link href={`/report/${r.id}`} className="relative block overflow-hidden rounded-xl border border-line bg-surface hover:border-accent">
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb} alt="Detected pothole" loading="lazy" className="aspect-[4/3] w-full bg-panel object-cover" />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center bg-panel text-xs text-faint">No image</div>
      )}
      {r.media_type === "video" && (
        <span className="absolute left-2 top-2 rounded bg-black/70 px-1.5 py-0.5 text-xs">From a video</span>
      )}
      <div className="space-y-0.5 p-3 text-sm">
        <div className="flex justify-between gap-2">
          <span>{when.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
          {r.max_confidence != null && <span className="text-muted">{Math.round(r.max_confidence * 100)}% match</span>}
        </div>
        <div className="text-xs text-faint">
          {SOURCE_LABEL[r.location_source] ?? r.location_source}
          {r.accuracy_m != null && ` ±${Math.round(r.accuracy_m)} m`} · {r.distance_m.toFixed(1)} m from centre
        </div>
      </div>
    </Link>
  );
}
