"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import {
  areaBoundary,
  potholesInArea,
  searchAreas,
  STATUS_STYLE,
  type AreaHit,
  type AreaOutline,
} from "@/lib/data";
import { useT, type Key } from "@/lib/i18n";

const PotholesMap = dynamic(() => import("./potholes-map"), {
  ssr: false,
  loading: () => <div className="h-full w-full animate-pulse bg-panel" />,
});

type Selected = { hit: AreaHit; outline: AreaOutline | null; count: number | null };

export default function MapHome() {
  const t = useT();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<AreaHit[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<Selected | null>(null);
  const [inView, setInView] = useState<{ count: number; capped: boolean; error: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latestQuery = useRef("");

  // Typeahead: search 250 ms after the user stops typing.
  useEffect(() => {
    const q = query.trim();
    latestQuery.current = q;
    if (q.length < 2 || (selected && q === selected.hit.name)) return;
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const result = await searchAreas(q);
        if (latestQuery.current === q) {
          setHits(result);
          setOpen(true);
        }
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, selected]);

  async function choose(hit: AreaHit) {
    setOpen(false);
    setQuery(hit.name);
    setError(null);
    setSelected({ hit, outline: null, count: null });
    try {
      const [outline, pins] = await Promise.all([areaBoundary(hit.area_type, hit.id), potholesInArea(hit.area_type, hit.id)]);
      setSelected({ hit, outline, count: pins.length });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function clear() {
    setSelected(null);
    setQuery("");
    setHits([]);
  }

  return (
    <main className="relative h-[calc(100dvh-3.5rem)] w-full">
      <PotholesMap outline={selected?.outline ?? null} onLoaded={setInView} />

      {/* Search panel */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-[1000] sm:right-auto sm:w-96">
        <div className="pointer-events-auto rounded-xl border border-line bg-surface/95 p-3 shadow-xl backdrop-blur">
          <div className="relative">
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (selected && e.target.value !== selected.hit.name) setSelected(null);
                if (e.target.value.trim().length < 2) setHits([]);
              }}
              onFocus={() => hits.length && setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && hits[0]) choose(hits[0]);
                if (e.key === "Escape") setOpen(false);
              }}
              placeholder={t("home.search")}
              aria-label={t("home.searchLabel")}
              className="w-full rounded-lg border border-line bg-panel px-3 py-2.5 pr-9 text-sm outline-none focus:border-accent"
            />
            {query && (
              <button
                onClick={clear}
                aria-label={t("home.clear")}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-1.5 text-muted hover:text-foreground"
              >
                ×
              </button>
            )}

            {open && query.trim().length >= 2 && !selected && (
              <ul className="absolute inset-x-0 top-full mt-1 max-h-72 overflow-auto rounded-lg border border-line bg-surface py-1 shadow-xl">
                {hits.length === 0 && (
                  <li className="px-3 py-2 text-sm text-muted">{searching ? t("home.searching") : t("home.noArea")}</li>
                )}
                {hits.map((h) => (
                  <li key={`${h.area_type}-${h.id}`}>
                    <button
                      onClick={() => choose(h)}
                      className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-panel"
                    >
                      <span>
                        {h.name}
                        {h.name_bn && <span className="ml-1.5 text-muted">{h.name_bn}</span>}
                      </span>
                      <span className="shrink-0 text-xs text-faint">
                        {t(`kind.${h.subtype}` as Key) ?? h.subtype}
                        {h.parent_name && ` · ${h.parent_name}`}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {selected && (
            <div className="mt-3 space-y-0.5 text-sm">
              <div className="font-medium">
                {selected.hit.name}
                {selected.hit.name_bn && <span className="ml-1.5 font-normal text-muted">{selected.hit.name_bn}</span>}
              </div>
              <div className="text-muted">
                {selected.count === null ? t("home.counting") : t("home.inArea", { n: selected.count })}
              </div>
              {selected.hit.area_type === "authority" && (
                <Link href={`/authority/${selected.hit.id}`} className="inline-block text-xs text-accent hover:underline">
                  {t("home.authorityPage")}
                </Link>
              )}
              {selected.hit.subtype === "city_corporation" && (
                <div className="text-xs text-faint">{t("home.ccApprox")}</div>
              )}
            </div>
          )}
          {!selected && inView && !inView.error && (
            <div className="mt-2 text-xs text-faint">
              {inView.count === 0
                ? t("home.noneInView")
                : inView.capped
                  ? t("home.latestInView", { n: inView.count })
                  : t("home.inView", { n: inView.count })}
            </div>
          )}
          {(error || inView?.error) && <div className="mt-2 text-xs text-red-400">{error ?? inView?.error}</div>}
          <Legend className="mt-2 flex flex-wrap gap-x-3 gap-y-1 sm:hidden" />
        </div>
      </div>

      {/* Legend */}
      <div className="absolute bottom-6 left-3 z-[1000] hidden rounded-lg border border-line bg-surface/95 px-3 py-2 shadow-lg backdrop-blur sm:block">
        <Legend className="space-y-1" />
      </div>

      {/* Report button */}
      <Link
        href="/report/new"
        className="absolute bottom-6 left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-accent px-5 py-3 font-medium text-white shadow-xl hover:bg-accent-hover"
      >
        {t("common.reportPothole")}
      </Link>
    </main>
  );
}

function Legend({ className }: { className: string }) {
  const t = useT();
  return (
    <div className={`text-xs ${className}`}>
      {(Object.keys(STATUS_STYLE) as (keyof typeof STATUS_STYLE)[]).map((k) => (
        <div key={k} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_STYLE[k].color }} />
          <span className="text-muted">{t(`pstatus.${k}`)}</span>
        </div>
      ))}
    </div>
  );
}
