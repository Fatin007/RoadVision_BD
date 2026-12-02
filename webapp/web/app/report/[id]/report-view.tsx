"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { rejectReport, type StageName } from "@/lib/api";
import { imageUrl } from "@/lib/cloudinary";
import { clock, isAdmin, isUuid, REPORT_STATUS, reportDetail, type ReportDetail } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { STAGES, stageInfo } from "@/lib/stages";

const MAIN = "w_1280,c_limit"; // Cloudinary: never upscale, at most 1280 px wide
const THUMB = "w_240,h_180,c_fill";
const FULL = "q_auto:best";

const SOURCE_LABEL: Record<string, string> = {
  exif: "photo GPS",
  device: "phone GPS",
  manual: "set on the map",
  video_meta: "video GPS",
};

type Load = { kind: "loading" } | { kind: "missing" } | { kind: "error"; message: string } | { kind: "ready"; report: ReportDetail };

export default function ReportView() {
  const { id } = useParams<{ id: string }>();
  const valid = isUuid(id);
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const fetchIt = async () => {
      try {
        const report = await reportDetail(id);
        if (cancelled) return;
        if (!report) return setLoad({ kind: "missing" });
        setLoad({ kind: "ready", report });
        if (report.status === "processing") timer = setTimeout(fetchIt, 2000); // still running: check again
      } catch (e) {
        if (!cancelled) setLoad({ kind: "error", message: (e as Error).message });
      }
    };
    fetchIt();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [id, valid]);

  if (!valid || load.kind === "missing") {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">Report not found</h1>
        <p className="text-sm text-muted">
          It may still be processing, may have found no pothole, or belongs to someone else. Signed in? Your own reports
          are listed under <Link href="/my-reports" className="text-accent hover:underline">My reports</Link>.
        </p>
      </div>
    );
  }
  if (load.kind === "error") return <p className="text-sm text-red-400">{load.message}</p>;
  if (load.kind === "loading") return <p className="text-sm text-muted">Loading…</p>;

  return (
    <ReportBody
      report={load.report}
      onRejected={() => setLoad({ kind: "ready", report: { ...load.report, status: "rejected", stages: {} } })}
    />
  );
}

function ReportBody({ report: r, onRejected }: { report: ReportDetail; onRejected: () => void }) {
  const status = REPORT_STATUS[r.status];
  const when = new Date(r.captured_at ?? r.created_at);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
        <Link href="/" className="text-muted hover:text-foreground">← Map</Link>
        {r.pothole_id != null && (
          <Link href={`/pothole/${r.pothole_id}`} className="text-muted hover:text-foreground">
            Pothole #{r.pothole_id}
          </Link>
        )}
        {r.is_mine && <Link href="/my-reports" className="text-muted hover:text-foreground">My reports</Link>}
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">Pothole report</h1>
          <p className="text-sm text-muted">
            {when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}
            {r.authority_name && ` · ${r.authority_name}`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`text-sm ${status.tone}`}>{status.label}</span>
          {r.status === "done" && <ShareButton />}
        </div>
      </header>

      {r.status === "processing" && <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">Still processing; this page updates by itself.</p>}
      {r.status === "no_pothole" && (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          No pothole was found in this {r.media_type === "video" ? "video" : "photo"}, so its images weren&apos;t stored.
        </p>
      )}
      {r.status === "failed" && (
        <p className="rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm text-red-300">{r.error ?? "This report was not processed."}</p>
      )}
      {r.status === "rejected" && (
        <p className="rounded-lg border border-line bg-surface p-4 text-sm text-muted">
          A moderator removed this report, and its images were deleted. It no longer appears on the map.
        </p>
      )}

      {r.status === "done" && Object.keys(r.stages).length > 0 && <Pipeline report={r} />}

      <Facts report={r} />

      {r.status !== "rejected" && <AdminActions id={r.id} onRejected={onRejected} />}
    </div>
  );
}

// --- Admins: reject a report ------------------------------------------------------------------

function AdminActions({ id, onRejected }: { id: string; onRejected: () => void }) {
  const [admin, setAdmin] = useState(false);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    isAdmin().then((a) => !cancelled && setAdmin(a));
    return () => {
      cancelled = true;
    };
  }, []);
  if (!admin) return null;

  async function reject() {
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase().auth.getSession();
      if (!data.session) throw new Error("Your session ended. Sign in again.");
      await rejectReport(id, reason, data.session.access_token);
      onRejected();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-xl border border-red-900/60 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-medium">Moderation</h2>
          <p className="text-xs text-faint">Only admins see this.</p>
        </div>
        {!open && (
          <button onClick={() => setOpen(true)} className="rounded-lg border border-red-900 px-3 py-1.5 text-red-300 hover:bg-red-950/40">
            Reject report…
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <p className="text-muted">
            Rejecting hides this report everywhere and permanently deletes its images. If it is the only report of its
            pothole, the pothole disappears from the map too. This can&apos;t be undone.
          </p>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="Reason (optional): test photo, not a road, duplicate…"
            className="w-full rounded-lg border border-line bg-panel px-3 py-2 outline-none focus:border-accent"
          />
          {error && <p className="text-red-400">{error}</p>}
          <div className="flex gap-2">
            <button onClick={reject} disabled={busy} className="rounded-lg bg-red-700 px-4 py-2 font-medium text-white hover:bg-red-600 disabled:opacity-50">
              {busy ? "Rejecting…" : "Reject and delete images"}
            </button>
            <button onClick={() => setOpen(false)} disabled={busy} className="rounded-lg border border-line px-4 py-2 hover:bg-panel">
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// --- The six stages -----------------------------------------------------------------------

function Pipeline({ report: r }: { report: ReportDetail }) {
  const available = STAGES.filter((s) => r.stages[s.name]);
  const [current, setCurrent] = useState<StageName>(r.stages.detected ? "detected" : available[0].name);
  const [hovered, setHovered] = useState<number | null>(null);
  const [zoom, setZoom] = useState<StageName | null>(null);
  const info = stageInfo(current);
  const stage = r.stages[current]!;
  const index = available.findIndex((s) => s.name === current);

  function step(delta: number) {
    setCurrent(available[(index + delta + available.length) % available.length].name);
  }
  const stepRef = useRef(step);
  useEffect(() => {
    stepRef.current = step;
  });

  // Swipe left / right on the image to move between stages.
  const touchX = useRef<number | null>(null);

  // Arrow keys move between stages too.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (zoom || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowRight") stepRef.current(1);
      if (e.key === "ArrowLeft") stepRef.current(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoom]);

  const w = r.image_width ?? stage.width;
  const h = r.image_height ?? stage.height;
  const box = hovered != null ? r.detections?.[hovered]?.box : null;

  return (
    <section className="space-y-4">
      {/* Stage strip: tabs on wide screens, a swipeable filmstrip on phones */}
      <div className="-mx-4 overflow-x-auto px-4" role="tablist" aria-label="Processing steps">
        <div className="flex gap-2">
          {available.map((s, i) => {
            const active = s.name === current;
            return (
              <button
                key={s.name}
                role="tab"
                aria-selected={active}
                onClick={() => setCurrent(s.name)}
                className={`w-28 shrink-0 overflow-hidden rounded-lg border text-left sm:w-32 ${
                  active ? "border-accent bg-accent/10" : "border-line bg-surface hover:border-faint"
                }`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl(r.stages[s.name]!.public_id, THUMB) ?? ""}
                  alt=""
                  loading="lazy"
                  className="aspect-[4/3] w-full bg-panel object-cover"
                />
                <div className="px-2 py-1.5 text-xs">
                  <span className="text-faint">{i + 1}.</span> {s.title}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-2">
          <div
            className="relative cursor-zoom-in overflow-hidden rounded-xl bg-panel"
            style={{ aspectRatio: `${w} / ${h}` }}
            onClick={() => setZoom(current)}
            onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
            onTouchEnd={(e) => {
              if (touchX.current == null) return;
              const dx = e.changedTouches[0].clientX - touchX.current;
              touchX.current = null;
              if (Math.abs(dx) > 50) step(dx < 0 ? 1 : -1);
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={current}
              src={imageUrl(stage.public_id, MAIN) ?? ""}
              alt={`${info.title}: ${info.operation}`}
              className="absolute inset-0 h-full w-full object-contain"
            />
            {box && (
              <div
                className="pointer-events-none absolute border-2 border-yellow-300 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
                style={{
                  left: `${(box[0] / w) * 100}%`,
                  top: `${(box[1] / h) * 100}%`,
                  width: `${((box[2] - box[0]) / w) * 100}%`,
                  height: `${((box[3] - box[1]) / h) * 100}%`,
                }}
              />
            )}
          </div>
          <div className="flex items-center justify-between text-xs text-faint">
            <button onClick={() => step(-1)} className="rounded px-2 py-1 hover:bg-panel hover:text-foreground">← Previous</button>
            <span>
              Step {index + 1} of {available.length} · tap the image to zoom
            </span>
            <button onClick={() => step(1)} className="rounded px-2 py-1 hover:bg-panel hover:text-foreground">Next →</button>
          </div>
        </div>

        <aside className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4">
            <div className="text-xs text-faint">Step {index + 1}</div>
            <h2 className="text-lg font-medium">{info.title}</h2>
            <div className="mt-2 text-sm">{info.operation}</div>
            <div className="font-mono text-xs text-muted">{info.params}</div>
            <p className="mt-3 text-sm text-muted">{info.purpose}</p>
          </div>

          {r.detections && r.detections.length > 0 && (
            <div className="rounded-xl border border-line bg-surface p-4">
              <h3 className="mb-2 text-sm font-medium">
                Detections <span className="font-normal text-faint">(hover to highlight)</span>
              </h3>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-faint">
                  <tr>
                    <th className="pb-1 font-normal">#</th>
                    <th className="pb-1 font-normal">Confidence</th>
                    <th className="pb-1 text-right font-normal">Image area</th>
                  </tr>
                </thead>
                <tbody>
                  {r.detections.map((d, i) => (
                    <tr
                      key={i}
                      onMouseEnter={() => setHovered(i)}
                      onMouseLeave={() => setHovered(null)}
                      onClick={() => setHovered(hovered === i ? null : i)}
                      className={`cursor-default ${hovered === i ? "bg-panel" : ""}`}
                    >
                      <td className="py-1 text-faint">{i + 1}</td>
                      <td className="py-1">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-panel">
                            <div className="h-full bg-green-500" style={{ width: `${d.conf * 100}%` }} />
                          </div>
                          {Math.round(d.conf * 100)}%
                        </div>
                      </td>
                      <td className="py-1 text-right text-muted">
                        {d.mask_ratio != null ? `${(d.mask_ratio * 100).toFixed(1)}%` : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </aside>
      </div>

      {r.stages.original && r.stages.detected && <Compare report={r} />}

      {zoom && <Lightbox publicId={r.stages[zoom]!.public_id} title={stageInfo(zoom).title} onClose={() => setZoom(null)} />}
    </section>
  );
}

function Compare({ report: r }: { report: ReportDetail }) {
  const [pos, setPos] = useState(50);
  const w = r.image_width ?? r.stages.original!.width;
  const h = r.image_height ?? r.stages.original!.height;
  return (
    <div className="space-y-2">
      <h2 className="font-medium">Before and after</h2>
      <div className="relative overflow-hidden rounded-xl bg-panel" style={{ aspectRatio: `${w} / ${h}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(r.stages.original!.public_id, MAIN) ?? ""} alt="Original photo" className="absolute inset-0 h-full w-full object-contain" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl(r.stages.detected!.public_id, MAIN) ?? ""}
          alt="Detected potholes"
          className="absolute inset-0 h-full w-full object-contain"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
        />
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `${pos}%` }} />
        <span className="absolute left-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-xs">Detected</span>
        <span className="absolute right-2 top-2 rounded bg-black/60 px-1.5 py-0.5 text-xs">Original</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={pos}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label="Compare original and detected"
        className="w-full accent-[#3b82f6]"
      />
    </div>
  );
}

function Lightbox({ publicId, title, onClose }: { publicId: string; title: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[2000] flex flex-col bg-black/95" onClick={onClose} role="dialog" aria-label={title}>
      <div className="flex items-center justify-between p-3 text-sm">
        <span>{title}</span>
        <button onClick={onClose} className="rounded px-3 py-1 hover:bg-white/10">Close ✕</button>
      </div>
      {/* Full resolution; pinch to zoom on phones */}
      <div className="flex flex-1 items-center justify-center overflow-auto p-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(publicId, FULL) ?? ""} alt={title} className="max-h-full max-w-full object-contain" />
      </div>
    </div>
  );
}

function ShareButton() {
  const [note, setNote] = useState<string | null>(null);
  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Pothole report · RoadVision BD", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNote("Link copied");
    } catch {
      setNote(null); // share sheet closed
    }
    setTimeout(() => setNote(null), 2000);
  }
  return (
    <button onClick={share} className="rounded-lg border border-line px-3 py-1.5 text-sm hover:bg-panel">
      {note ?? "Share"}
    </button>
  );
}

// --- Facts ----------------------------------------------------------------------------------

function Facts({ report: r }: { report: ReportDetail }) {
  const rows: [string, string][] = [];
  const isVideo = r.media_type === "video";
  if (isVideo) {
    const parts = [r.video_duration_s != null ? `${clock(r.video_duration_s)} video` : "Video"];
    if (r.video_frame_s != null) parts.push(`best frame at ${clock(r.video_frame_s)}`);
    rows.push(["Source", `${parts.join(", ")} (the video itself isn't kept)`]);
  }
  if (r.pothole_count != null) rows.push([isVideo ? "Potholes in frame" : "Potholes in photo", String(r.pothole_count)]);
  if (r.max_confidence != null) rows.push(["Best confidence", `${Math.round(r.max_confidence * 100)}%`]);
  if (r.mask_area_ratio != null)
    rows.push(["Damaged area", `${(r.mask_area_ratio * 100).toFixed(1)}% of the ${isVideo ? "frame" : "photo"}`]);
  rows.push([
    "Location",
    `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)} (${SOURCE_LABEL[r.location_source] ?? r.location_source}${
      r.accuracy_m != null ? `, ±${Math.round(r.accuracy_m)} m` : ""
    })`,
  ]);
  if (r.authority_name) rows.push(["Authority", r.authority_name_bn ? `${r.authority_name} · ${r.authority_name_bn}` : r.authority_name]);
  if (r.image_width && r.image_height) rows.push(["Processed size", `${r.image_width} × ${r.image_height} px`]);
  if (r.processing_ms != null) rows.push(["Processing time", `${(r.processing_ms / 1000).toFixed(1)} s`]);
  if (r.model) rows.push(["Model", r.model]);

  return (
    <section className="rounded-xl border border-line bg-surface p-4">
      <h2 className="mb-2 font-medium">Details</h2>
      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[10rem_1fr]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-faint">{k}</dt>
            <dd className="break-words">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
