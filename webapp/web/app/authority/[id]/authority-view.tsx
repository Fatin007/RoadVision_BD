"use client";

import { Building2, Mail } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import {
  areaBoundary,
  authoritySummary,
  potholesInArea,
  STATUS_STYLE,
  type AreaOutline,
  type AuthoritySummary,
  type PotholePin,
} from "@/lib/data";
import { dateT, timeAgoT, useT, type Key } from "@/lib/i18n";

import { BackLink } from "../../ui";

const AuthorityMap = dynamic(() => import("./authority-map"), {
  ssr: false,
  loading: () => <div className="h-80 w-full animate-pulse rounded-xl bg-panel" />,
});

type Load =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "ready"; a: AuthoritySummary; outline: AreaOutline | null; pins: PotholePin[] };

export default function AuthorityView() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const n = Number(id);
  const valid = Number.isInteger(n) && n > 0;
  const [load, setLoad] = useState<Load>({ kind: "loading" });

  useEffect(() => {
    if (!valid) return;
    let cancelled = false;
    (async () => {
      try {
        const a = await authoritySummary(n);
        if (!a) return !cancelled && setLoad({ kind: "missing" });
        const [outline, pins] = await Promise.all([areaBoundary("authority", n), potholesInArea("authority", n)]);
        if (!cancelled) setLoad({ kind: "ready", a, outline, pins });
      } catch (e) {
        if (!cancelled) setLoad({ kind: "error", message: (e as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [n, valid]);

  if (!valid || load.kind === "missing") {
    return (
      <div className="space-y-3">
        <h1 className="text-xl font-semibold">{t("auth.notFound")}</h1>
        <BackLink>{t("common.backToMap")}</BackLink>
      </div>
    );
  }
  if (load.kind === "error") return <p className="text-sm text-danger">{load.message}</p>;
  if (load.kind !== "ready") return <p className="text-sm text-muted">{t("common.loading")}</p>;

  const { a, outline, pins } = load;
  const counts: [keyof typeof STATUS_STYLE, number][] = [
    ["open", a.open_count],
    ["notified", a.notified_count],
    ["acknowledged", a.acknowledged_count],
    ["fixed", a.fixed_count],
  ];
  const recent = [...pins].sort((x, y) => y.last_reported_at.localeCompare(x.last_reported_at)).slice(0, 20);

  return (
    <div className="space-y-6">
      <BackLink>{t("common.map")}</BackLink>

      <header className="space-y-1">
        <h1 className="flex items-start gap-3 text-3xl sm:text-4xl">
          <Building2 className="mt-1 size-7 shrink-0 text-muted" aria-hidden />
          {a.name}
        </h1>
        {a.name_bn && <div className="text-lg text-muted">{a.name_bn}</div>}
        <p className="text-sm text-faint">
          {t(`kind.${a.kind}` as Key)}
          {a.district_name && ` · ${t("auth.districtSuffix", { name: a.district_name })}`}
          {a.website && (
            <>
              {" · "}
              <a href={a.website} target="_blank" rel="noreferrer" className="text-link hover:underline">{t("auth.website")}</a>
            </>
          )}
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {counts.map(([status, count]) => (
          <div key={status} className="rounded-3xl bg-surface p-5">
            <div className="text-4xl font-semibold [font-stretch:80%]">{t.num(count)}</div>
            <div className="mt-1 flex items-center gap-1.5 text-sm text-muted">
              <span className="size-2 rounded-full" style={{ background: STATUS_STYLE[status].color }} aria-hidden />
              {t(`pstatus.${status}`)}
            </div>
          </div>
        ))}
      </div>

      <div className="flex gap-3 rounded-3xl bg-surface p-5 text-sm">
        <Mail className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />
        <div>
        {a.last_notified_at ? (
          <>{t("auth.lastSummary", { ago: timeAgoT(t, a.last_notified_at), date: dateT(t, a.last_notified_at, { dateStyle: "medium" }) })}</>
        ) : a.notifications_enabled ? (
          <>{t("auth.noSummaryYet")}</>
        ) : (
          <span className="text-muted">{t("auth.notOn")}</span>
        )}
        <div className="mt-1 text-xs text-faint">{t("auth.total", { n: a.report_count })}</div>
        </div>
      </div>

      {outline && (
        <div className="overflow-hidden rounded-3xl">
          <AuthorityMap outline={outline} pins={pins} />
        </div>
      )}
      {a.boundary_quality === "approximate" && (
        <p className="text-xs text-faint">{t("auth.approx")}</p>
      )}

      <section className="space-y-2">
        <h2 className="text-xl">{t("auth.recent")}</h2>
        {recent.length === 0 ? (
          <p className="text-sm text-muted">{t("auth.none")}</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-3xl bg-surface">
            {recent.map((p) => (
              <li key={p.id}>
                <Link href={`/pothole/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-3.5 text-sm transition-colors hover:bg-panel">
                  <span>
                    {t("common.potholeN", { id: p.id })}
                    <span className="ml-2 text-xs" style={{ color: STATUS_STYLE[p.status].color }}>{t(`pstatus.${p.status}`)}</span>
                  </span>
                  <span className="text-xs text-faint">
                    {t("common.reports", { n: p.report_count })} · {timeAgoT(t, p.last_reported_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
