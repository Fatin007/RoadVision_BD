"use client";

import { Building2, Camera, ChevronRight, LoaderCircle, MapPin, Search, X } from "lucide-react";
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
      <div className="pointer-events-none absolute inset-x-3 top-3 z-[1000] sm:left-5 sm:right-auto sm:top-5 sm:w-[23rem]">
        <div className="pointer-events-auto rounded-2xl bg-surface/95 p-2 shadow-float backdrop-blur">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-faint" aria-hidden />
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
              className="w-full rounded-xl bg-panel py-3 pl-10 pr-10 text-[15px] outline-none placeholder:text-faint focus:bg-background focus:ring-2 focus:ring-foreground/15"
            />
            {searching ? (
              <LoaderCircle className="absolute right-3.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-faint" aria-hidden />
            ) : (
              query && (
                <button
                  onClick={clear}
                  aria-label={t("home.clear")}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-muted hover:bg-line hover:text-foreground"
                >
                  <X className="size-4" aria-hidden />
                </button>
              )
            )}

            {open && query.trim().length >= 2 && !selected && (
              <ul className="absolute inset-x-0 top-full mt-2 max-h-80 overflow-auto rounded-2xl bg-surface p-1.5 shadow-float">
                {hits.length === 0 && (
                  <li className="px-3 py-2.5 text-sm text-muted">{searching ? t("home.searching") : t("home.noArea")}</li>
                )}
                {hits.map((h) => {
                  const Icon = h.area_type === "authority" ? Building2 : MapPin;
                  return (
                    <li key={`${h.area_type}-${h.id}`}>
                      <button
                        onClick={() => choose(h)}
                        className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-panel"
                      >
                        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-panel text-muted">
                          <Icon className="size-4" aria-hidden />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate">
                            {h.name}
                            {h.name_bn && <span className="ml-1.5 text-muted">{h.name_bn}</span>}
                          </span>
                          <span className="block truncate text-xs text-faint">
                            {t(`kind.${h.subtype}` as Key) ?? h.subtype}
                            {h.parent_name && `, ${h.parent_name}`}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="px-2 pb-1 pt-2.5">
            {selected ? (
              <div className="space-y-1 text-sm">
                <div className="font-semibold">
                  {selected.hit.name}
                  {selected.hit.name_bn && <span className="ml-1.5 font-normal text-muted">{selected.hit.name_bn}</span>}
                </div>
                <div className="text-muted">
                  {selected.count === null ? t("home.counting") : t("home.inArea", { n: selected.count })}
                </div>
                {selected.hit.subtype === "city_corporation" && <div className="text-xs text-faint">{t("home.ccApprox")}</div>}
                {selected.hit.area_type === "authority" && (
                  <Link
                    href={`/authority/${selected.hit.id}`}
                    className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-link hover:underline"
                  >
                    <Building2 className="size-4" aria-hidden />
                    {t("home.authorityPage")}
                    <ChevronRight className="size-4" aria-hidden />
                  </Link>
                )}
              </div>
            ) : (
              inView &&
              !inView.error && (
                <div className="text-xs text-muted">
                  {inView.count === 0
                    ? t("home.noneInView")
                    : inView.capped
                      ? t("home.latestInView", { n: inView.count })
                      : t("home.inView", { n: inView.count })}
                </div>
              )
            )}
            {(error || inView?.error) && <div className="mt-1 text-xs text-danger">{error ?? inView?.error}</div>}
            <Legend className="mt-2 flex flex-wrap gap-x-3 gap-y-1 sm:hidden" />
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="absolute bottom-5 left-5 z-[1000] hidden rounded-2xl bg-surface/95 px-3.5 py-3 shadow-float backdrop-blur sm:block">
        <Legend className="space-y-1.5" />
      </div>

      {/* Report button */}
      <Link
        href="/report/new"
        className="absolute bottom-6 left-1/2 z-[1000] inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-accent py-3.5 pl-4 pr-6 text-[15px] font-semibold text-accent-ink shadow-float transition-colors hover:bg-accent-hover"
      >
        <span className="grid size-7 place-items-center rounded-full bg-accent-ink/10">
          <Camera className="size-[18px]" aria-hidden />
        </span>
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
          <span className="size-2.5 rounded-full ring-2 ring-surface" style={{ background: STATUS_STYLE[k].color }} />
          <span className="text-muted">{t(`pstatus.${k}`)}</span>
        </div>
      ))}
    </div>
  );
}
