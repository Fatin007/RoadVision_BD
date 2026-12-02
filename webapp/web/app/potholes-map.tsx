"use client";

import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";

import L from "leaflet";
import "leaflet.markercluster"; // adds L.markerClusterGroup
import { useEffect, useRef } from "react";
import { MapContainer, TileLayer, useMap, ZoomControl } from "react-leaflet";

import { potholesInBbox, STATUS_STYLE, type AreaOutline, type PotholePin } from "@/lib/data";
import { timeAgoT, useT, type T } from "@/lib/i18n";

type Props = {
  outline: AreaOutline | null;
  onLoaded: (info: { count: number; capped: boolean; error: string | null }) => void;
};

const BANGLADESH: L.LatLngBoundsExpression = [[20.5, 88.0], [26.7, 92.7]];
const MAX_PINS = 2000; // matches potholes_in_bbox's default limit

/** False once Leaflet has torn the map down (React's dev double-mount, Fast Refresh, leaving the page).
 *  Adding anything to a removed map fails inside Leaflet with "reading 'appendChild'". */
const alive = (map: L.Map) => Boolean(map.getPane("markerPane"));

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function pinIcon(p: PotholePin) {
  const color = STATUS_STYLE[p.status].color;
  const size = p.report_count > 1 ? 18 : 14;
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2.5px solid #fff;box-shadow:0 1px 4px rgba(30,34,38,.45)"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function clusterIcon(cluster: L.MarkerCluster) {
  const n = cluster.getChildCount();
  const size = n < 10 ? 30 : n < 100 ? 38 : 46;
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#1e2226;color:#f5c400;font:600 13px system-ui;border:2.5px solid #fff;box-shadow:0 0 0 5px rgba(30,34,38,.18)">${n}</div>`,
    iconSize: [size, size],
  });
}

function popupHtml(p: PotholePin, t: T) {
  const s = STATUS_STYLE[p.status];
  const reports = t("common.reports", { n: p.report_count });
  const last = t("map.last", { when: timeAgoT(t, p.last_reported_at) });
  return `<div style="font:14px var(--font-anek), system-ui, sans-serif;min-width:170px">
    <div style="font-weight:600;margin-bottom:2px">${esc(t("common.potholeN", { id: t.num(p.id) }))}</div>
    <div style="color:${s.color}">${esc(t(`pstatus.${p.status}`))}</div>
    <div style="opacity:.65;margin:2px 0 6px">${esc(reports)} · ${esc(last)}</div>
    <a href="/pothole/${p.id}" style="font-weight:600">${esc(t("map.seePhotos"))}</a>
  </div>`;
}

/** Loads the potholes in view whenever the map stops moving, and draws them as clustered pins. */
function PinsLayer({ onLoaded }: Pick<Props, "onLoaded">) {
  const map = useMap();
  const t = useT();
  const onLoadedRef = useRef(onLoaded);
  useEffect(() => {
    onLoadedRef.current = onLoaded;
  });

  useEffect(() => {
    if (!alive(map)) return;
    const group = L.markerClusterGroup({
      iconCreateFunction: clusterIcon,
      showCoverageOnHover: false,
      maxClusterRadius: 45,
      spiderfyOnMaxZoom: true,
    });
    map.addLayer(group);

    let timer: ReturnType<typeof setTimeout>;
    let request = 0;
    let stopped = false;
    const load = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (stopped || !alive(map)) return;
        const id = ++request;
        const b = map.getBounds().pad(0.2);
        try {
          const pins = await potholesInBbox(b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
          if (stopped || id !== request || !alive(map)) return; // gone, or a newer request is on its way
          group.clearLayers();
          group.addLayers(
            pins.map((p) => L.marker([p.lat, p.lng], { icon: pinIcon(p), title: t("common.potholeN", { id: p.id }) }).bindPopup(popupHtml(p, t))),
          );
          onLoadedRef.current({ count: pins.length, capped: pins.length >= MAX_PINS, error: null });
        } catch (e) {
          if (!stopped && id === request) onLoadedRef.current({ count: 0, capped: false, error: (e as Error).message });
        }
      }, 300);
    };

    map.on("moveend", load);
    load();
    return () => {
      stopped = true;
      clearTimeout(timer);
      map.off("moveend", load);
      if (alive(map)) map.removeLayer(group);
    };
  }, [map, t]); // rebuilt when the language changes

  return null;
}

/** Draws the searched area's outline and zooms to it. */
function OutlineLayer({ outline }: Pick<Props, "outline">) {
  const map = useMap();
  useEffect(() => {
    if (!outline || !alive(map)) return;
    const layer = L.geoJSON(outline.geojson, {
      style: { color: "#1e2226", weight: 2.5, fillColor: "#f5c400", fillOpacity: 0.12, dashArray: "8 6" },
      interactive: false,
    }).addTo(map);
    map.fitBounds([[outline.south, outline.west], [outline.north, outline.east]], { padding: [24, 24] });
    return () => {
      if (alive(map)) map.removeLayer(layer);
    };
  }, [map, outline]);
  return null;
}

export default function PotholesMap({ outline, onLoaded }: Props) {
  return (
    <MapContainer bounds={BANGLADESH} minZoom={6} maxZoom={19} className="h-full w-full" zoomControl={false}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Boundaries: <a href="https://www.geoboundaries.org">geoBoundaries</a> (BBS, OCHA)'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <ZoomControl position="bottomright" />
      <PinsLayer onLoaded={onLoaded} />
      <OutlineLayer outline={outline} />
    </MapContainer>
  );
}
