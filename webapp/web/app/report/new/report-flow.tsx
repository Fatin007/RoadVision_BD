"use client";

import {
  Building2,
  Camera,
  CircleCheck,
  Clapperboard,
  Hand,
  Image as ImageIcon,
  Layers,
  LoaderCircle,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  RotateCcw,
  Send,
  Smartphone,
  Upload,
  Video,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import {
  ApiError,
  getQuota,
  getReport,
  uploadReport,
  type LocationSource,
  type MediaType,
  type Quota,
  type Report,
  type UploadResponse,
} from "@/lib/api";
import { inBangladesh } from "@/lib/data";
import { clockT, useT, type Key, type T } from "@/lib/i18n";
import {
  downscalePhoto,
  getDeviceLocation,
  isVideoFile,
  MAX_VIDEO_MB,
  MAX_VIDEO_SECONDS,
  readPhotoMeta,
  videoDuration,
  type DeviceFix,
} from "@/lib/photo";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

import { btnPrimary, btnSecondary, Notice } from "../../ui";

const LocationPicker = dynamic(() => import("./location-picker"), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse rounded-lg bg-panel sm:h-80" />,
});

type Loc = { lat: number; lng: number; source: LocationSource; accuracy: number | null };
type Step = "pick" | "review" | "uploading" | "processing" | "result";
type Media = { file: File; kind: MediaType; url: string; seconds: number | null };

const POLL_MS = 1500;
const POLL_LIMIT_MS = 5 * 60 * 1000;
const WEAK_ACCURACY_M = 30;

async function freshToken(t: T): Promise<string> {
  const { data } = await supabase().auth.getSession();
  if (!data.session) throw new ApiError(t("common.sessionEnded"), 401);
  return data.session.access_token;
}

export default function ReportFlow() {
  const { session, loading, error: configError } = useSession();
  const t = useT();

  const [step, setStep] = useState<Step>("pick");
  const [media, setMedia] = useState<Media | null>(null);
  const [capturedAt, setCapturedAt] = useState<Date | null>(null);
  const [loc, setLoc] = useState<Loc | null>(null);
  const [outside, setOutside] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [accepted, setAccepted] = useState<UploadResponse | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [quota, setQuota] = useState<Quota | null>(null);

  const photoCamera = useRef<HTMLInputElement>(null);
  const videoCamera = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingFix = useRef<Promise<DeviceFix> | null>(null);
  const locCheck = useRef(0);

  useEffect(() => () => void (media && URL.revokeObjectURL(media.url)), [media]);

  // How many reports are left today (shown on the first screen).
  const token = session?.access_token;
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    getQuota(token)
      .then((q) => !cancelled && setQuota(q))
      .catch(() => {}); // the limit is still enforced by the server
    return () => {
      cancelled = true;
    };
  }, [token, step]);

  // --- Location ---------------------------------------------------------------------------

  function updateLoc(next: Loc | null) {
    setLoc(next);
    setOutside(false);
    if (!next) return;
    const check = ++locCheck.current;
    inBangladesh(next.lat, next.lng).then((ok) => {
      if (check === locCheck.current) setOutside(ok === false);
    });
  }

  async function locateDevice(fix: Promise<DeviceFix> = getDeviceLocation()) {
    setLocating(true);
    setLocError(null);
    try {
      const f = await fix;
      updateLoc({ lat: f.lat, lng: f.lng, source: "device", accuracy: f.accuracy });
    } catch (e) {
      setLocError((e as Error).message);
    } finally {
      setLocating(false);
    }
  }

  // --- Choosing a photo or video -------------------------------------------------------------

  function openCamera(input: HTMLInputElement | null) {
    // Ask for the location now, while the user is standing at the pothole.
    pendingFix.current = getDeviceLocation();
    pendingFix.current.catch(() => {}); // handled when the file arrives
    input?.click();
  }

  function uploadFile() {
    pendingFix.current = null;
    fileInput.current?.click();
  }

  async function onFile(file: File | undefined, fromCamera: boolean) {
    if (!file) return;
    setError(null);
    setLocError(null);
    updateLoc(null);
    const kind: MediaType = isVideoFile(file) ? "video" : "image";

    if (kind === "video") {
      if (file.size > MAX_VIDEO_MB * 1024 * 1024) {
        setError(t("report.videoTooBig", { mb: Math.round(file.size / 1024 / 1024), max: MAX_VIDEO_MB }));
        return;
      }
      const seconds = await videoDuration(file);
      if (seconds !== null && seconds > MAX_VIDEO_SECONDS + 0.5) {
        setError(t("report.videoTooLong", { len: clockT(t, seconds), max: MAX_VIDEO_SECONDS }));
        return;
      }
      setMedia({ file, kind, url: URL.createObjectURL(file), seconds });
      setCapturedAt(null);
      setStep("review");
      if (fromCamera && pendingFix.current) await locateDevice(pendingFix.current);
      return;
    }

    setMedia({ file, kind, url: URL.createObjectURL(file), seconds: null });
    setStep("review");
    const meta = await readPhotoMeta(file);
    setCapturedAt(meta.capturedAt);
    if (meta.lat !== null && meta.lng !== null) {
      updateLoc({ lat: meta.lat, lng: meta.lng, source: "exif", accuracy: null });
      return;
    }
    if (fromCamera && pendingFix.current) await locateDevice(pendingFix.current);
  }

  // --- Sending ------------------------------------------------------------------------

  async function submit() {
    if (!media || (!loc && media.kind === "image")) return;
    setError(null);
    setProgress(0);
    setStep("uploading");
    try {
      const body = media.kind === "video" ? media.file : await downscalePhoto(media.file);
      const name = media.kind === "video" ? media.file.name || "video.mp4" : "photo.jpg";
      const resp = await uploadReport(
        body,
        name,
        loc
          ? { lat: loc.lat, lng: loc.lng, source: loc.source, accuracy: loc.accuracy, capturedAt }
          : { capturedAt },
        await freshToken(t),
        setProgress,
      );
      setAccepted(resp);
      setStep("processing");
      setReport(await waitForResult(resp.id));
      setStep("result");
    } catch (e) {
      setError((e as Error).message);
      setStep("review");
    }
  }

  async function waitForResult(id: string): Promise<Report> {
    const started = Date.now();
    while (Date.now() - started < POLL_LIMIT_MS) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      try {
        const r = await getReport(id, await freshToken(t));
        if (r.status !== "processing") return r;
      } catch (e) {
        if (e instanceof ApiError && e.status !== 0 && e.status < 500) throw e; // real error, not a blip
      }
    }
    throw new Error(t("report.slow"));
  }

  function reset() {
    setStep("pick");
    setMedia(null);
    updateLoc(null);
    setAccepted(null);
    setReport(null);
    setError(null);
    setLocError(null);
  }

  // --- Rendering ----------------------------------------------------------------------

  if (configError) {
    return <Notice tone="error">{configError}</Notice>;
  }
  if (loading) return <p className="text-sm text-muted">{t("common.loading")}</p>;
  if (!session) {
    return (
      <div className="space-y-4 rounded-3xl bg-surface p-6 shadow-float sm:p-8">
        <span className="grid size-12 place-items-center rounded-2xl bg-accent text-accent-ink">
          <Camera className="size-6" aria-hidden />
        </span>
        <h2 className="text-xl font-semibold">{t("report.signInTitle")}</h2>
        <p className="max-w-prose text-muted">{t("report.signInText")}</p>
        <Link href="/signin?next=/report/new" className={btnPrimary}>
          {t("nav.signIn")}
        </Link>
      </div>
    );
  }

  const inputs = (
    <>
      <input ref={photoCamera} type="file" accept="image/*" capture="environment" hidden
        onChange={(e) => onFile(e.target.files?.[0], true)} />
      <input ref={videoCamera} type="file" accept="video/*" capture="environment" hidden
        onChange={(e) => onFile(e.target.files?.[0], true)} />
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,video/3gpp,video/webm,.mov,.mp4"
        hidden
        onChange={(e) => onFile(e.target.files?.[0], false)}
      />
    </>
  );

  if (step === "pick") {
    const limitReached = quota !== null && quota.remaining <= 0;
    return (
      <div className="space-y-5">
        {inputs}
        {limitReached ? (
          <Notice tone="warn">{t("report.limitReached", { n: quota.used })}</Notice>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {/* The usual way: one big yellow target */}
            <button
              onClick={() => openCamera(photoCamera.current)}
              className="group flex items-center gap-4 rounded-3xl bg-accent p-5 text-left text-accent-ink transition-colors hover:bg-accent-hover sm:col-span-2 sm:p-6"
            >
              <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-accent-ink text-accent">
                <Camera className="size-7" aria-hidden />
              </span>
              <span>
                <span className="block text-xl font-semibold [font-stretch:85%]">{t("report.takePhoto")}</span>
                <span className="mt-0.5 block text-sm opacity-75">{t("report.takePhotoText")}</span>
              </span>
            </button>
            <Choice icon={Video} onClick={() => openCamera(videoCamera.current)} title={t("report.recordVideo")}
              text={t("report.recordVideoText", { s: MAX_VIDEO_SECONDS })} />
            <Choice icon={Upload} onClick={uploadFile} title={t("report.upload")} text={t("report.uploadText")} />
          </div>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <p className="max-w-prose text-sm text-faint">
          {t("report.tips", { s: MAX_VIDEO_SECONDS, mb: MAX_VIDEO_MB })}
          {quota && !limitReached && t("report.left", { n: quota.remaining })}
        </p>
      </div>
    );
  }

  if (step === "review" && media) {
    const weak = loc?.accuracy != null && loc.accuracy > WEAK_ACCURACY_M;
    const isVideo = media.kind === "video";
    const SourceIcon = loc ? { exif: ImageIcon, device: Smartphone, manual: Hand }[loc.source] : MapPin;
    return (
      <div className="space-y-6">
        {inputs}
        <div className="overflow-hidden rounded-3xl bg-panel">
          {isVideo ? (
            <video src={media.url} controls muted playsInline className="mx-auto max-h-80 w-full" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={media.url} alt={t("report.yourPhoto")} className="mx-auto max-h-80 w-full object-contain" />
          )}
        </div>
        {isVideo && media.seconds !== null && (
          <p className="-mt-4 flex items-center gap-1.5 text-sm text-faint">
            <Clapperboard className="size-4" aria-hidden />
            {t("report.videoInfo", { len: clockT(t, media.seconds), mb: Math.round(media.file.size / 1024 / 1024) })}
          </p>
        )}

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-lg font-semibold">
              <MapPin className="size-[18px] text-muted" aria-hidden />
              {t("report.where")}
            </h2>
            {loc && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-panel px-3 py-1 text-sm text-muted">
                <SourceIcon className="size-3.5" aria-hidden />
                {t(`report.src.${loc.source}` as Key)}
                {loc.accuracy != null && `, ±${t.num(Math.round(loc.accuracy))} m`}
              </span>
            )}
          </div>

          {locating && (
            <p className="flex items-center gap-2 text-sm text-muted">
              <LoaderCircle className="size-4 animate-spin" aria-hidden />
              {t("report.locating")}
            </p>
          )}
          {locError && <Notice tone="warn">{locError}</Notice>}
          {!loc && !locating && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
              <span className="text-muted">{isVideo ? t("report.noLocVideo") : t("report.noLocPhoto")}</span>
              <button onClick={() => locateDevice()} className={`${btnSecondary} py-2 text-sm`}>
                <LocateFixed className="size-4" aria-hidden />
                {t("report.useMyLocation")}
              </button>
              <span className="text-faint">{t("report.orTap")}</span>
            </div>
          )}
          {isVideo && loc && <p className="text-sm text-faint">{t("report.videoGpsWins")}</p>}
          {weak && <Notice tone="warn">{t("report.weak", { m: Math.round(loc!.accuracy!) })}</Notice>}
          {outside && <Notice tone="error">{t("report.outside")}</Notice>}

          <div className="overflow-hidden rounded-3xl">
            <LocationPicker
              position={loc}
              accuracy={loc?.accuracy ?? null}
              onChange={(lat, lng) => updateLoc({ lat, lng, source: "manual", accuracy: null })}
            />
          </div>
          <p className="text-sm text-faint">{t("report.tapHint")}</p>
        </section>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex flex-wrap gap-3">
          <button onClick={submit} disabled={(!loc && !isVideo) || locating || outside} className={`${btnPrimary} px-6 py-3`}>
            <Send className="size-4" aria-hidden />
            {error ? t("common.tryAgain") : t("report.send")}
          </button>
          <button onClick={reset} className={`${btnSecondary} py-3`}>
            <RotateCcw className="size-4" aria-hidden />
            {isVideo ? t("report.anotherVideo") : t("report.anotherPhoto")}
          </button>
        </div>
      </div>
    );
  }

  if (step === "uploading" || step === "processing") {
    const isVideo = media?.kind === "video";
    return (
      <div className="space-y-5 rounded-3xl bg-surface p-6 shadow-float sm:p-8" aria-live="polite">
        <div className="flex items-center gap-3">
          <LoaderCircle className="size-6 animate-spin text-muted" aria-hidden />
          <h2 className="text-xl font-semibold">
            {step === "uploading"
              ? t(isVideo ? "report.uploadingVideo" : "report.uploadingPhoto")
              : t(isVideo ? "report.checkingVideo" : "report.checkingPhoto")}
          </h2>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-panel">
          <div
            className={`h-full rounded-full bg-accent transition-all ${step === "processing" ? "animate-pulse" : ""}`}
            style={{ width: step === "uploading" ? `${Math.max(5, progress * 100)}%` : "100%" }}
          />
        </div>
        <p className="text-muted">
          {step === "uploading"
            ? `${t.num(Math.round(progress * 100))}%${isVideo ? t("report.keepOpen") : ""}`
            : t(isVideo ? "report.workingVideo" : "report.workingPhoto")}
        </p>
        {accepted?.authority && (
          <p className="flex items-center gap-2 text-sm text-muted">
            <Building2 className="size-4" aria-hidden />
            {t("report.locationIn", { name: t.lang === "bn" && accepted.authority.name_bn ? accepted.authority.name_bn : accepted.authority.name })}
          </p>
        )}
      </div>
    );
  }

  if (step === "result" && report) {
    return <Result report={report} onAnother={reset} />;
  }

  return null;
}

function Result({ report, onAnother }: { report: Report; onAnother: () => void }) {
  const t = useT();
  const again = (
    <button onClick={onAnother} className={btnPrimary}>
      <Camera className="size-4" aria-hidden />
      {t("report.another")}
    </button>
  );
  const isVideo = report.media_type === "video";

  if (report.status === "no_pothole") {
    return (
      <div className="space-y-4">
        <Notice tone="warn">{t(isVideo ? "report.noPotholeVideo" : "report.noPotholePhoto")}</Notice>
        {again}
      </div>
    );
  }
  if (report.status !== "done") {
    return (
      <div className="space-y-4">
        <Notice tone="error">{report.error ?? t("report.failed")}</Notice>
        {again}
      </div>
    );
  }

  const detected = report.stages.detected?.url;
  const n = report.pothole_count ?? 0;
  return (
    <div className="space-y-6">
      <div className="flex items-start gap-3">
        <CircleCheck className="mt-0.5 size-7 shrink-0 text-success" aria-hidden />
        <div className="space-y-1">
          <h2 className="text-2xl font-semibold">{t("report.thanks")}</h2>
          <p className="text-muted">
            {t("report.found", { n })}
            {isVideo && report.video_frame_s != null && t("report.atInVideo", { t: clockT(t, report.video_frame_s) })}
            {report.max_confidence != null && t("report.bestMatch", { p: Math.round(report.max_confidence * 100) })}
            {report.pothole_id != null && t("report.potholeRef", { id: report.pothole_id })}
          </p>
        </div>
      </div>
      {detected && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={detected} alt={t("ph.detectedAlt")} className="w-full rounded-3xl bg-panel" />
      )}
      {report.authority_name && (
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-panel text-muted">
            <Building2 className="size-5" aria-hidden />
          </span>
          <div className="text-sm">
            <div className="text-faint">{t("common.responsibleAuthority")}</div>
            <div className="font-medium">
              {report.authority_name}
              {report.authority_name_bn && <span className="ml-1.5 font-normal text-muted">{report.authority_name_bn}</span>}
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href={`/report/${report.id}`} className={btnPrimary}>
          <Layers className="size-4" aria-hidden />
          {t("report.seeSteps")}
        </Link>
        {report.pothole_id != null && (
          <Link href={`/pothole/${report.pothole_id}`} className={btnSecondary}>
            <MapPin className="size-4" aria-hidden />
            {t("report.seePothole")}
          </Link>
        )}
        <Link href="/" className={btnSecondary}>
          <MapIcon className="size-4" aria-hidden />
          {t("common.openMap")}
        </Link>
      </div>
      <button onClick={onAnother} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-foreground">
        <Camera className="size-4" aria-hidden />
        {t("report.another")}
      </button>
    </div>
  );
}

function Choice({ icon: Icon, onClick, title, text }: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  onClick: () => void;
  title: string;
  text: string;
}) {
  return (
    <button onClick={onClick} className="flex items-start gap-4 rounded-3xl bg-surface p-5 text-left shadow-float transition-colors hover:bg-panel">
      <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-panel">
        <Icon className="size-5" aria-hidden />
      </span>
      <span>
        <span className="block text-lg font-semibold [font-stretch:85%]">{title}</span>
        <span className="mt-0.5 block text-sm text-muted">{text}</span>
      </span>
    </button>
  );
}
