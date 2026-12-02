"use client";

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
import { clock, inBangladesh } from "@/lib/data";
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

const SOURCE_LABEL: Record<LocationSource, string> = {
  exif: "From the photo's GPS",
  device: "From your device",
  manual: "Set on the map",
};

async function freshToken(): Promise<string> {
  const { data } = await supabase().auth.getSession();
  if (!data.session) throw new ApiError("Your session ended. Sign in again.", 401);
  return data.session.access_token;
}

export default function ReportFlow() {
  const { session, loading, error: configError } = useSession();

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
        setError(`That video is ${Math.round(file.size / 1024 / 1024)} MB. Videos can be at most ${MAX_VIDEO_MB} MB: record a shorter clip.`);
        return;
      }
      const seconds = await videoDuration(file);
      if (seconds !== null && seconds > MAX_VIDEO_SECONDS + 0.5) {
        setError(`That video is ${clock(seconds)} long. Videos can be at most ${MAX_VIDEO_SECONDS} seconds: trim it or record a shorter clip.`);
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
        await freshToken(),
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
        const r = await getReport(id, await freshToken());
        if (r.status !== "processing") return r;
      } catch (e) {
        if (e instanceof ApiError && e.status !== 0 && e.status < 500) throw e; // real error, not a blip
      }
    }
    throw new Error("This is taking longer than expected. Your report was saved; check My reports later.");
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
  if (loading) return <p className="text-sm text-muted">Loading…</p>;
  if (!session) {
    return (
      <div className="space-y-4 rounded-xl border border-line bg-surface p-6">
        <h2 className="text-lg font-medium">Sign in to report a pothole</h2>
        <p className="text-sm text-muted">It takes one email. Your reports are linked to your account so you can follow them.</p>
        <Link
          href="/signin?next=/report/new"
          className="inline-block rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover"
        >
          Sign in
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
      <div className="space-y-4">
        {inputs}
        {limitReached ? (
          <Notice tone="warn">
            You&apos;ve sent {quota.used} reports today, the daily limit. You can send more after midnight (Bangladesh time).
            Thank you for helping!
          </Notice>
        ) : (
          <div className="grid gap-3 sm:grid-cols-3">
            <BigButton onClick={() => openCamera(photoCamera.current)} title="Take photo" text="Opens your camera. Uses your current location." primary />
            <BigButton onClick={() => openCamera(videoCamera.current)} title="Record video" text={`Walk past the pothole, up to ${MAX_VIDEO_SECONDS} s. We pick the best frame.`} />
            <BigButton onClick={uploadFile} title="Upload" text="A photo or video you already took. Uses its GPS if it has one." />
          </div>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <p className="text-xs text-faint">
          Stand close enough that the pothole fills part of the frame. Videos: up to {MAX_VIDEO_SECONDS} seconds and {MAX_VIDEO_MB} MB; only the
          best frame is kept, never the video.
          {quota && !limitReached && ` You can send ${quota.remaining} more report${quota.remaining === 1 ? "" : "s"} today.`}
        </p>
      </div>
    );
  }

  if (step === "review" && media) {
    const weak = loc?.accuracy != null && loc.accuracy > WEAK_ACCURACY_M;
    const isVideo = media.kind === "video";
    return (
      <div className="space-y-5">
        {inputs}
        {isVideo ? (
          <video src={media.url} controls muted playsInline className="max-h-80 w-full rounded-lg bg-panel" />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={media.url} alt="Your photo" className="max-h-80 w-full rounded-lg bg-panel object-contain" />
        )}
        {isVideo && media.seconds !== null && (
          <p className="-mt-3 text-xs text-faint">{clock(media.seconds)} video · {Math.round(media.file.size / 1024 / 1024)} MB</p>
        )}

        <section className="space-y-3 rounded-xl border border-line bg-surface p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-medium">Where is the pothole?</h2>
            {loc && (
              <span className="text-sm text-muted">
                {SOURCE_LABEL[loc.source]}
                {loc.accuracy != null && ` · ±${Math.round(loc.accuracy)} m`}
              </span>
            )}
          </div>

          {locating && <p className="text-sm text-muted">Getting your location…</p>}
          {locError && <Notice tone="warn">{locError}</Notice>}
          {!loc && !locating && (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-muted">
                {isVideo ? "If the video has GPS we'll use it. Otherwise:" : "This photo has no location."}
              </span>
              <button onClick={() => locateDevice()} className="rounded-md border border-line px-3 py-1.5 hover:bg-panel">
                Use my current location
              </button>
              <span className="text-faint">or tap the map where the pothole is.</span>
            </div>
          )}
          {isVideo && loc && <p className="text-xs text-faint">GPS stored in the video, if any, is used instead.</p>}
          {weak && (
            <Notice tone="warn">
              Your location may be off by about {Math.round(loc!.accuracy!)} m. Drag the pin onto the pothole if it&apos;s in the wrong place.
            </Notice>
          )}
          {outside && (
            <Notice tone="error">
              This spot is outside Bangladesh. RoadVision only covers roads in Bangladesh: move the pin if it&apos;s in the wrong place.
            </Notice>
          )}

          <LocationPicker
            position={loc}
            accuracy={loc?.accuracy ?? null}
            onChange={(lat, lng) => updateLoc({ lat, lng, source: "manual", accuracy: null })}
          />
          <p className="text-xs text-faint">Tap the map or drag the pin to correct the spot.</p>
        </section>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex flex-wrap gap-3">
          <button
            onClick={submit}
            disabled={(!loc && !isVideo) || locating || outside}
            className="rounded-lg bg-accent px-5 py-3 font-medium text-white hover:bg-accent-hover disabled:opacity-40"
          >
            {error ? "Try again" : "Send report"}
          </button>
          <button onClick={reset} className="rounded-lg border border-line px-5 py-3 hover:bg-panel">
            Choose another {isVideo ? "video" : "photo"}
          </button>
        </div>
      </div>
    );
  }

  if (step === "uploading" || step === "processing") {
    const isVideo = media?.kind === "video";
    return (
      <div className="space-y-4 rounded-xl border border-line bg-surface p-6">
        <h2 className="text-lg font-medium">
          {step === "uploading" ? `Uploading your ${isVideo ? "video" : "photo"}…` : `Checking your ${isVideo ? "video" : "photo"}…`}
        </h2>
        <div className="h-2 overflow-hidden rounded-full bg-panel">
          <div
            className={`h-full rounded-full bg-accent transition-all ${step === "processing" ? "animate-pulse" : ""}`}
            style={{ width: step === "uploading" ? `${Math.max(5, progress * 100)}%` : "100%" }}
          />
        </div>
        <p className="text-sm text-muted">
          {step === "uploading"
            ? `${Math.round(progress * 100)}%${isVideo ? " · keep this page open" : ""}`
            : isVideo
              ? "Looking for potholes in up to 30 frames, then running every processing step on the best one. This can take up to a minute."
              : "Running the image processing steps and pothole detection. This usually takes a few seconds."}
        </p>
        {accepted?.authority && (
          <p className="text-sm text-muted">
            Location is in <span className="text-foreground">{accepted.authority.name}</span>.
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
  const again = (
    <button onClick={onAnother} className="rounded-lg bg-accent px-5 py-3 font-medium text-white hover:bg-accent-hover">
      Report another pothole
    </button>
  );
  const isVideo = report.media_type === "video";

  if (report.status === "no_pothole") {
    return (
      <div className="space-y-4">
        <Notice tone="warn">
          No pothole was found in this {isVideo ? "video" : "photo"}, so nothing was reported. Try again from closer, with the
          pothole in the middle of the frame and in daylight.
        </Notice>
        {again}
      </div>
    );
  }
  if (report.status !== "done") {
    return (
      <div className="space-y-4">
        <Notice tone="error">{report.error ?? "Processing failed. Please try again."}</Notice>
        {again}
      </div>
    );
  }

  const detected = report.stages.detected?.url;
  const n = report.pothole_count ?? 0;
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">Thank you. Your report was recorded.</h2>
        <p className="text-sm text-muted">
          {n} pothole{n === 1 ? "" : "s"} found
          {isVideo && report.video_frame_s != null && ` at ${clock(report.video_frame_s)} in your video`}
          {report.max_confidence != null && ` · best match ${Math.round(report.max_confidence * 100)}%`}
          {report.pothole_id != null && ` · pothole #${report.pothole_id}`}
        </p>
      </div>
      {detected && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={detected} alt="Detected potholes" className="w-full rounded-lg bg-panel" />
      )}
      {report.authority_name && (
        <div className="rounded-xl border border-line bg-surface p-4 text-sm">
          <div className="text-faint">Responsible authority</div>
          <div className="mt-0.5 font-medium">{report.authority_name}</div>
          {report.authority_name_bn && <div className="text-muted">{report.authority_name_bn}</div>}
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href={`/report/${report.id}`} className="rounded-lg bg-accent px-5 py-3 font-medium text-white hover:bg-accent-hover">
          See every processing step
        </Link>
        {report.pothole_id != null && (
          <Link href={`/pothole/${report.pothole_id}`} className="rounded-lg border border-line px-5 py-3 hover:bg-panel">
            See this pothole
          </Link>
        )}
        <Link href="/" className="rounded-lg border border-line px-5 py-3 hover:bg-panel">
          Open the map
        </Link>
      </div>
      <button onClick={onAnother} className="text-sm text-muted underline-offset-4 hover:underline">
        Report another pothole
      </button>
    </div>
  );
}

function BigButton({ onClick, title, text, primary }: { onClick: () => void; title: string; text: string; primary?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-xl border p-5 text-left transition-colors ${
        primary ? "border-accent bg-accent/10 hover:bg-accent/20" : "border-line bg-surface hover:bg-panel"
      }`}
    >
      <div className="text-lg font-medium">{title}</div>
      <div className="mt-1 text-sm text-muted">{text}</div>
    </button>
  );
}

function Notice({ tone, children }: { tone: "warn" | "error"; children: React.ReactNode }) {
  const style =
    tone === "error" ? "border-red-900 bg-red-950/40 text-red-300" : "border-amber-900 bg-amber-950/30 text-amber-200";
  return <div className={`rounded-lg border p-3 text-sm ${style}`}>{children}</div>;
}
