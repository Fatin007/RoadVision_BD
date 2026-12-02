"use client";

import { Building2, ExternalLink, Images, MapPin, Video } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { thumbnail } from "@/lib/cloudinary";
import { potholeDetail, reportsNear, STATUS_STYLE, type NearbyReport, type PotholeDetail } from "@/lib/data";
import { dateT, timeAgoT, useT, type Key } from "@/lib/i18n";

import { BackLink } from "../../ui";

const RadiusMap = dynamic(() => import("./radius-map"), {
  ssr: false,
  loading: () => <div className="h-64 w-full animate-pulse rounded-xl bg-panel" />,
});

type State =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "ready"; pothole: PotholeDetail; reports: NearbyReport[] };

export default function PotholeView() {
  const t = useT();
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

  if (validId && state.kind === "loading") return <p className="text-sm text-muted">{t("common.loading")}</p>;
  if (!validId || state.kind === "missing") {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">{t("ph.notFound")}</h1>
        <p className="text-sm text-muted">{t("ph.notFoundText")}</p>
        <BackLink>{t("common.backToMap")}</BackLink>
      </div>
    );
  }
  if (state.kind === "error") return <p className="text-sm text-danger">{state.message}</p>;
  if (state.kind !== "ready") return <p className="text-sm text-muted">{t("common.loading")}</p>;

  const { pothole: p, reports } = state;
  const status = STATUS_STYLE[p.status];
  const mapsLink = `https://www.google.com/maps?q=${p.lat},${p.lng}`;

  return (
    <div className="space-y-6">
      <BackLink>{t("common.map")}</BackLink>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-3xl sm:text-4xl">{t("common.potholeN", { id: p.id })}</h1>
          <p className="text-muted">
            {t("common.reports", { n: p.report_count })} ·{" "}
            {t("ph.firstLatest", { first: timeAgoT(t, p.first_reported_at), latest: timeAgoT(t, p.last_reported_at) })}
          </p>
        </div>
        <span
          className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-medium"
          style={{ color: status.color, background: `${status.color}1f` }}
        >
          <span className="size-2 rounded-full bg-current" aria-hidden />
          {t(`pstatus.${p.status}`)}
        </span>
      </header>

      <div className="grid gap-4 md:grid-cols-[1fr_18rem]">
        <div className="overflow-hidden rounded-3xl">
          <RadiusMap pothole={p} reports={reports} />
        </div>
        <aside className="space-y-3">
          {p.authority_name && (
            <div className="rounded-3xl bg-surface p-5 text-sm">
              <div className="flex items-center gap-1.5 text-faint">
                <Building2 className="size-4" aria-hidden />
                {t("common.responsibleAuthority")}
              </div>
              <div className="mt-0.5 font-medium">
                {p.authority_id != null ? (
                  <Link href={`/authority/${p.authority_id}`} className="hover:text-link hover:underline">{p.authority_name}</Link>
                ) : (
                  p.authority_name
                )}
              </div>
              {p.authority_name_bn && <div className="text-muted">{p.authority_name_bn}</div>}
              {p.authority_kind && <div className="mt-1 text-xs text-faint">{t(`kind.${p.authority_kind}` as Key)}</div>}
              {p.boundary_quality === "approximate" && (
                <div className="mt-1 text-xs text-faint">{t("ph.approx")}</div>
              )}
            </div>
          )}
          <div className="rounded-3xl bg-surface p-5 text-sm">
            <div className="flex items-center gap-1.5 text-faint">
              <MapPin className="size-4" aria-hidden />
              {t("ph.location")}
            </div>
            <div className="mt-1 text-sm">
              {p.lat.toFixed(6)}, {p.lng.toFixed(6)}
            </div>
            <a href={mapsLink} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1.5 font-medium text-link hover:underline">
              <ExternalLink className="size-4" aria-hidden />
              {t("ph.gmaps")}
            </a>
          </div>
        </aside>
      </div>

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-xl">
          <Images className="size-5 text-muted" aria-hidden />
          {t("ph.photos")}
          <span className="rounded-full bg-panel px-2 py-0.5 text-sm font-normal text-muted">{t.num(reports.length)}</span>
        </h2>
        {reports.length === 0 ? (
          <p className="text-sm text-muted">{t("ph.noPhotos")}</p>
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
          {t("ph.offNote")}
        </p>
      </section>
    </div>
  );
}

function ReportCard({ report: r }: { report: NearbyReport }) {
  const t = useT();
  const id = r.detected_public_id ?? r.original_public_id;
  const thumb = id ? thumbnail(id) : null;
  const when = new Date(r.captured_at ?? r.created_at);
  return (
    <Link href={`/report/${r.id}`} className="group relative block overflow-hidden rounded-3xl bg-surface ring-accent transition hover:ring-2">
      {thumb ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={thumb} alt={t("ph.detectedAlt")} loading="lazy" className="aspect-[4/3] w-full bg-panel object-cover" />
      ) : (
        <div className="flex aspect-[4/3] items-center justify-center bg-panel text-xs text-faint">{t("common.noImage")}</div>
      )}
      {r.media_type === "video" && (
        <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-foreground/75 px-2 py-1 text-xs text-background">
          <Video className="size-3.5" aria-hidden />
          {t("ph.fromVideo")}
        </span>
      )}
      <div className="space-y-1 p-4 text-sm">
        <div className="flex justify-between gap-2">
          <span>{dateT(t, when, { day: "numeric", month: "short", year: "numeric" })}</span>
          {r.max_confidence != null && <span className="text-muted">{t("ph.match", { p: Math.round(r.max_confidence * 100) })}</span>}
        </div>
        <div className="text-xs text-faint">
          {t(`source.${r.location_source}` as Key)}
          {r.accuracy_m != null && ` ±${t.num(Math.round(r.accuracy_m))} m`} · {t("ph.fromCentre", { m: t.num(r.distance_m, 1) })}
        </div>
      </div>
    </Link>
  );
}
