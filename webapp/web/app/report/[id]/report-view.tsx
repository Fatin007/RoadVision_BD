"use client";

import {
  ArrowLeft,
  Building2,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  MapPin,
  Share2,
  ShieldAlert,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { deleteMyReport, rejectReport, type StageName } from "@/lib/api";
import { imageUrl } from "@/lib/cloudinary";
import { isAdmin, isUuid, REPORT_STATUS, reportDetail, type ReportDetail } from "@/lib/data";
import { clockT, dateT, useT, type Key, type T } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { STAGES, stageInfo } from "@/lib/stages";

import { btnSecondary } from "../../ui";

const MAIN = "w_1280,c_limit"; // Cloudinary: never upscale, at most 1280 px wide
const THUMB = "w_240,h_180,c_fill";
const FULL = "q_auto:best";

/** Size for an image box: keeps the photo's exact shape (so detection boxes line up), never
 *  wider than the photo itself (no blurry upscaling) and never taller than 70% of the screen. */
function fitBox(w: number, h: number): React.CSSProperties {
  return { aspectRatio: `${w} / ${h}`, width: `min(100%, ${w}px, calc(70dvh * ${w / h}))`, marginInline: "auto" };
}

/** A stage's title and explanation in the reader's language (parameters stay technical). */
function stageText(t: T, name: StageName) {
  return {
    title: t(`stage.${name}.title` as Key),
    operation: t(`stage.${name}.op` as Key),
    purpose: t(`stage.${name}.purpose` as Key),
    params: stageInfo(name).params,
  };
}

async function accessToken(t: T): Promise<string> {
  const { data } = await supabase().auth.getSession();
  if (!data.session) throw new Error(t("common.sessionEnded"));
  return data.session.access_token;
}

type Load =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "deleted" }
  | { kind: "error"; message: string }
  | { kind: "ready"; report: ReportDetail };

export default function ReportView() {
  const t = useT();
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
        <h1 className="text-xl font-semibold">{t("rv.notFound")}</h1>
        <p className="text-sm text-muted">{t("rv.notFoundText")}</p>
        <Link href="/my-reports" className="inline-flex items-center gap-1.5 text-sm font-medium text-link hover:underline">
          <ListChecks className="size-4" aria-hidden />
          {t("nav.myReports")}
        </Link>
      </div>
    );
  }
  if (load.kind === "deleted") {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">{t("rv.own.deleted")}</h1>
        <Link href="/my-reports" className="inline-flex items-center gap-1.5 text-sm font-medium text-link hover:underline">
          <ListChecks className="size-4" aria-hidden />
          {t("nav.myReports")}
        </Link>
      </div>
    );
  }
  if (load.kind === "error") return <p className="text-sm text-danger">{load.message}</p>;
  if (load.kind === "loading") return <p className="text-sm text-muted">{t("common.loading")}</p>;

  return (
    <ReportBody
      report={load.report}
      onRejected={() => setLoad({ kind: "ready", report: { ...load.report, status: "rejected", stages: {} } })}
      onDeleted={() => setLoad({ kind: "deleted" })}
    />
  );
}

function ReportBody({ report: r, onRejected, onDeleted }: { report: ReportDetail; onRejected: () => void; onDeleted: () => void }) {
  const t = useT();
  const status = REPORT_STATUS[r.status];
  const when = r.captured_at ?? r.created_at;
  const isVideo = r.media_type === "video";

  return (
    <div className="space-y-6">
      <nav className="-ml-2.5 flex flex-wrap items-center gap-1 text-sm">
        <Link href="/" className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-muted hover:bg-panel hover:text-foreground">
          <ArrowLeft className="size-4" aria-hidden />
          {t("common.map")}
        </Link>
        {r.pothole_id != null && (
          <Link href={`/pothole/${r.pothole_id}`} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-muted hover:bg-panel hover:text-foreground">
            <MapPin className="size-4" aria-hidden />
            {t("common.potholeN", { id: r.pothole_id })}
          </Link>
        )}
        {r.is_mine && (
          <Link href="/my-reports" className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-muted hover:bg-panel hover:text-foreground">
            <ListChecks className="size-4" aria-hidden />
            {t("nav.myReports")}
          </Link>
        )}
      </nav>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-3xl sm:text-4xl">{t("rv.title")}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted">
            <span>{dateT(t, when, { dateStyle: "medium", timeStyle: "short" })}</span>
            {r.authority_name && (
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="size-4" aria-hidden />
                {r.authority_name}
              </span>
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-full bg-panel px-3 py-1.5 text-sm font-medium ${status.tone}`}>
            <span className="size-2 rounded-full bg-current" aria-hidden />
            {t(`rstatus.${r.status}`)}
          </span>
          {r.status === "done" && <ShareButton />}
        </div>
      </header>

      {r.status === "processing" && <p className="rounded-2xl bg-panel p-4 text-sm text-muted">{t("rv.processing")}</p>}
      {r.status === "no_pothole" && (
        <p className="rounded-2xl bg-panel p-4 text-sm text-muted">
          {t(isVideo ? "rv.noPotholeVideo" : "rv.noPotholePhoto")}
        </p>
      )}
      {r.status === "failed" && (
        <p className="rounded-2xl bg-danger-soft p-4 text-sm text-danger">{r.error ?? t("rv.notProcessed")}</p>
      )}
      {r.status === "rejected" && (
        <p className="rounded-2xl bg-panel p-4 text-sm text-muted">
          {t("rv.removed")}
        </p>
      )}

      {r.status === "done" && Object.keys(r.stages).length > 0 && <Pipeline report={r} />}

      <Facts report={r} />

      {r.is_mine && <OwnerActions id={r.id} onDeleted={onDeleted} />}
      {r.status !== "rejected" && <AdminActions id={r.id} onRejected={onRejected} />}
    </div>
  );
}

// --- Admins: reject a report ------------------------------------------------------------------

function AdminActions({ id, onRejected }: { id: string; onRejected: () => void }) {
  const t = useT();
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
      await rejectReport(id, reason, await accessToken(t));
      onRejected();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-danger/30 p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <ShieldAlert className="size-[18px] text-danger" aria-hidden />
            {t("rv.mod.title")}
          </h2>
          <p className="text-xs text-faint">{t("rv.mod.only")}</p>
        </div>
        {!open && (
          <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-danger/40 px-3.5 py-1.5 text-danger hover:bg-danger-soft">
            <ShieldAlert className="size-4" aria-hidden />
            {t("rv.mod.reject")}
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <p className="text-muted">{t("rv.mod.explain")}</p>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder={t("rv.mod.reason")}
            className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 outline-none placeholder:text-faint focus:border-foreground"
          />
          {error && <p className="text-danger">{error}</p>}
          <div className="flex gap-2">
            <button onClick={reject} disabled={busy} className="rounded-full bg-danger px-5 py-2.5 font-medium text-white hover:opacity-90 disabled:opacity-50">
              {busy ? t("rv.mod.busy") : t("rv.mod.go")}
            </button>
            <button onClick={() => setOpen(false)} disabled={busy} className="rounded-full border border-line bg-surface px-5 py-2.5 hover:bg-panel">
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// --- The six stages -----------------------------------------------------------------------

function Pipeline({ report: r }: { report: ReportDetail }) {
  const t = useT();
  const available = STAGES.filter((s) => r.stages[s.name]);
  const [current, setCurrent] = useState<StageName>(r.stages.detected ? "detected" : available[0].name);
  const [hovered, setHovered] = useState<number | null>(null);
  const [zoom, setZoom] = useState<StageName | null>(null);
  const info = stageText(t, current);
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
      <div className="-mx-4 overflow-x-auto px-4 pb-1" role="tablist" aria-label={t("rv.steps")}>
        <div className="relative flex w-max gap-3">
          <div className="lane-line pointer-events-none absolute inset-x-4 top-[42px] h-[3px] sm:top-[48px]" aria-hidden />
          {available.map((s, i) => {
            const active = s.name === current;
            return (
              <button
                key={s.name}
                role="tab"
                aria-selected={active}
                onClick={() => setCurrent(s.name)}
                className={`relative w-28 shrink-0 overflow-hidden rounded-2xl border-2 bg-surface text-left transition-colors sm:w-32 ${
                  active ? "border-accent" : "border-transparent hover:border-line"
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
                  <span className="text-faint">{t.num(i + 1)}.</span> {stageText(t, s.name).title}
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
            style={fitBox(w, h)}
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
                className="pointer-events-none absolute border-2 border-accent shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]"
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
            <button onClick={() => step(-1)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 hover:bg-panel hover:text-foreground">
              <ChevronLeft className="size-4" aria-hidden />
              {t("rv.prev")}
            </button>
            <span className="inline-flex items-center gap-1.5 text-center">
              <ZoomIn className="hidden size-3.5 sm:block" aria-hidden />
              {t("rv.stepOf", { i: index + 1, n: available.length })}
            </span>
            <button onClick={() => step(1)} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 hover:bg-panel hover:text-foreground">
              {t("rv.next")}
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        <aside className="space-y-4">
          <div className="rounded-2xl bg-surface p-4">
            <div className="text-xs text-faint">{t("rv.step", { i: index + 1 })}</div>
            <h2 className="text-2xl">{info.title}</h2>
            <div className="mt-2 text-sm">{info.operation}</div>
            <div className="text-xs text-faint">{info.params}</div>
            <p className="mt-3 text-sm text-muted">{info.purpose}</p>
          </div>

          {r.detections && r.detections.length > 0 && (
            <div className="rounded-2xl bg-surface p-4">
              <h3 className="mb-2 text-sm font-medium">
                {t("rv.detections")} <span className="font-normal text-faint">{t("rv.hover")}</span>
              </h3>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-faint">
                  <tr>
                    <th className="pb-1 font-normal">#</th>
                    <th className="pb-1 font-normal">{t("rv.confidence")}</th>
                    <th className="pb-1 text-right font-normal">{t("rv.imageArea")}</th>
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
                      <td className="py-1 text-faint">{t.num(i + 1)}</td>
                      <td className="py-1">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-panel">
                            <div className="h-full bg-success" style={{ width: `${d.conf * 100}%` }} />
                          </div>
                          {t.num(Math.round(d.conf * 100))}%
                        </div>
                      </td>
                      <td className="py-1 text-right text-muted">
                        {d.mask_ratio != null ? `${t.num(d.mask_ratio * 100, 1)}%` : "–"}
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

      {zoom && <Lightbox publicId={r.stages[zoom]!.public_id} title={stageText(t, zoom).title} onClose={() => setZoom(null)} />}
    </section>
  );
}

function Compare({ report: r }: { report: ReportDetail }) {
  const t = useT();
  const [pos, setPos] = useState(50);
  const w = r.image_width ?? r.stages.original!.width;
  const h = r.image_height ?? r.stages.original!.height;
  return (
    <div className="space-y-2">
      <h2 className="text-xl">{t("rv.compare")}</h2>
      <div className="relative overflow-hidden rounded-xl bg-panel" style={fitBox(w, h)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl(r.stages.original!.public_id, MAIN) ?? ""} alt={t("rv.original")} className="absolute inset-0 h-full w-full object-contain" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={imageUrl(r.stages.detected!.public_id, MAIN) ?? ""}
          alt={t("rv.detected")}
          className="absolute inset-0 h-full w-full object-contain"
          style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
        />
        <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-accent" style={{ left: `${pos}%` }} />
        <span className="absolute left-2 top-2 rounded bg-foreground/70 text-background px-1.5 py-0.5 text-xs">{t("rv.detected")}</span>
        <span className="absolute right-2 top-2 rounded bg-foreground/70 text-background px-1.5 py-0.5 text-xs">{t("rv.original")}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={pos}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label={t("rv.compareLabel")}
        className="block accent-[var(--accent)]"
        style={{ ...fitBox(w, h), aspectRatio: undefined }}
      />
    </div>
  );
}

function Lightbox({ publicId, title, onClose }: { publicId: string; title: string; onClose: () => void }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-[2000] flex flex-col bg-foreground/95" onClick={onClose} role="dialog" aria-label={title}>
      <div className="flex items-center justify-between p-3 text-sm">
        <span>{title}</span>
        <button onClick={onClose} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 hover:bg-background/10">
          <X className="size-4" aria-hidden />
          {t("rv.close")}
        </button>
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
  const t = useT();
  const [note, setNote] = useState<string | null>(null);
  async function share() {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Pothole report · RoadVision BD", url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNote(t("common.linkCopied"));
    } catch {
      setNote(null); // share sheet closed
    }
    setTimeout(() => setNote(null), 2000);
  }
  return (
    <button onClick={share} className={`${btnSecondary} px-3.5 py-1.5 text-sm`}>
      <Share2 className="size-4" aria-hidden />
      {note ?? t("common.share")}
    </button>
  );
}

// --- The reporter: delete their own report -----------------------------------------------------

function OwnerActions({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteMyReport(id, await accessToken(t));
      onDeleted();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-line p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{t("rv.own.title")}</h2>
        {!open && (
          <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-muted hover:bg-panel hover:text-foreground">
            <Trash2 className="size-4" aria-hidden />
            {t("rv.own.delete")}
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <p className="text-muted">{t("rv.own.explain")}</p>
          {error && <p className="text-danger">{error}</p>}
          <div className="flex gap-2">
            <button onClick={remove} disabled={busy} className="rounded-full bg-danger px-5 py-2.5 font-medium text-white hover:opacity-90 disabled:opacity-50">
              {busy ? t("rv.own.busy") : t("rv.own.go")}
            </button>
            <button onClick={() => setOpen(false)} disabled={busy} className="rounded-full border border-line bg-surface px-5 py-2.5 hover:bg-panel">
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// --- Facts ----------------------------------------------------------------------------------

function Facts({ report: r }: { report: ReportDetail }) {
  const t = useT();
  const rows: [string, string][] = [];
  const isVideo = r.media_type === "video";
  if (isVideo) {
    const parts = [r.video_duration_s != null ? t("rv.f.video", { len: clockT(t, r.video_duration_s) }) : t("rv.f.videoPlain")];
    if (r.video_frame_s != null) parts.push(t("rv.f.bestFrame", { t: clockT(t, r.video_frame_s) }));
    rows.push([t("rv.f.source"), `${parts.join(", ")} ${t("rv.f.videoNotKept")}`]);
  }
  if (r.pothole_count != null) rows.push([t(isVideo ? "rv.f.potholesFrame" : "rv.f.potholesPhoto"), t.num(r.pothole_count)]);
  if (r.max_confidence != null) rows.push([t("rv.f.best"), `${t.num(Math.round(r.max_confidence * 100))}%`]);
  if (r.mask_area_ratio != null)
    rows.push([t("rv.f.area"), t(isVideo ? "rv.f.areaFrame" : "rv.f.areaPhoto", { p: t.num(r.mask_area_ratio * 100, 1) })]);
  rows.push([
    t("rv.f.location"),
    `${r.lat.toFixed(5)}, ${r.lng.toFixed(5)} (${t(`source.${r.location_source}` as Key)}${
      r.accuracy_m != null ? `, ±${t.num(Math.round(r.accuracy_m))} m` : ""
    })`,
  ]);
  if (r.authority_name) rows.push([t("rv.f.authority"), r.authority_name_bn ? `${r.authority_name} · ${r.authority_name_bn}` : r.authority_name]);
  if (r.image_width && r.image_height) rows.push([t("rv.f.size"), `${t.num(r.image_width)} × ${t.num(r.image_height)} px`]);
  if (r.processing_ms != null) rows.push([t("rv.f.time"), `${t.num(r.processing_ms / 1000, 1)} s`]);
  if (r.model) rows.push([t("rv.f.model"), r.model]);

  return (
    <section className="rounded-2xl bg-surface p-4">
      <h2 className="mb-3 text-lg font-semibold">{t("rv.details")}</h2>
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
