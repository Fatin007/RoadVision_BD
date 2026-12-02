"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import {
  areaBoundary,
  AUTHORITY_KIND_LABEL,
  authoritySummary,
  potholesInArea,
  STATUS_STYLE,
  timeAgo,
  type AreaOutline,
  type AuthoritySummary,
  type PotholePin,
} from "@/lib/data";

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
        <h1 className="text-xl font-semibold">Authority not found</h1>
        <Link href="/" className="text-sm text-accent hover:underline">← Back to the map</Link>
      </div>
    );
  }
  if (load.kind === "error") return <p className="text-sm text-red-400">{load.message}</p>;
  if (load.kind !== "ready") return <p className="text-sm text-muted">Loading…</p>;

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
      <Link href="/" className="text-sm text-muted hover:text-foreground">← Map</Link>

      <header className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{a.name}</h1>
        {a.name_bn && <div className="text-lg text-muted">{a.name_bn}</div>}
        <p className="text-sm text-faint">
          {AUTHORITY_KIND_LABEL[a.kind] ?? a.kind}
          {a.district_name && ` · ${a.district_name} district`}
          {a.website && (
            <>
              {" · "}
              <a href={a.website} target="_blank" rel="noreferrer" className="text-accent hover:underline">website</a>
            </>
          )}
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {counts.map(([status, count]) => (
          <div key={status} className="rounded-xl border border-line bg-surface p-4">
            <div className="text-2xl font-semibold" style={{ color: STATUS_STYLE[status].color }}>{count}</div>
            <div className="text-xs text-muted">{STATUS_STYLE[status].label}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 text-sm">
        {a.last_notified_at ? (
          <>Last summary emailed to this authority {timeAgo(a.last_notified_at)} ({new Date(a.last_notified_at).toLocaleDateString()}).</>
        ) : a.notifications_enabled ? (
          <>No summary has been emailed yet. New potholes are included in the next daily summary.</>
        ) : (
          <span className="text-muted">
            Email summaries to this authority aren&apos;t switched on yet: its contact details still have to be checked.
          </span>
        )}
        <div className="mt-1 text-xs text-faint">{a.report_count} report{a.report_count === 1 ? "" : "s"} in total.</div>
      </div>

      {outline && <AuthorityMap outline={outline} pins={pins} />}
      {a.boundary_quality === "approximate" && (
        <p className="text-xs text-faint">The boundary is approximate: it is built from the BBS thanas / upazilas that make up this area.</p>
      )}

      <section className="space-y-2">
        <h2 className="font-medium">Most recent potholes</h2>
        {recent.length === 0 ? (
          <p className="text-sm text-muted">No potholes reported here yet.</p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
            {recent.map((p) => (
              <li key={p.id}>
                <Link href={`/pothole/${p.id}`} className="flex items-center justify-between gap-3 p-3 text-sm hover:bg-panel">
                  <span>
                    Pothole #{p.id}
                    <span className="ml-2 text-xs" style={{ color: STATUS_STYLE[p.status].color }}>{STATUS_STYLE[p.status].label}</span>
                  </span>
                  <span className="text-xs text-faint">
                    {p.report_count} report{p.report_count === 1 ? "" : "s"} · {timeAgo(p.last_reported_at)}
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
