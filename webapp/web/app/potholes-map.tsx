"use client";

import "leaflet/dist/leaflet.css";
import "leaflet.markercluster/dist/MarkerCluster.css";

import L from "leaflet";
import "leaflet.markercluster"; // adds L.markerClusterGroup
import { useEffect, useRef } from "react";
import { MapContainer, TileLayer, useMap } from "react-leaflet";

import { potholesInBbox, STATUS_STYLE, type AreaOutline, type PotholePin } from "@/lib/data";
import { timeAgoT, useT, type T } from "@/lib/i18n";

type Props = {
  outline: AreaOutline | null;
  onLoaded: (info: { count: number; capped: boolean; error: string | null }) => void;
};

const BANGLADESH: L.LatLngBoundsExpression = [[20.5, 88.0], [26.7, 92.7]];
const MAX_PINS = 2000; // matches potholes_in_bbox's default limit

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function pinIcon(p: PotholePin) {
  const color = STATUS_STYLE[p.status].color;
  const size = p.report_count > 1 ? 18 : 14;
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:2px solid #0f1115;box-shadow:0 0 0 1px ${color}99,0 1px 4px rgba(0,0,0,.6)"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function clusterIcon(cluster: L.MarkerCluster) {
  const n = cluster.getChildCount();
  const size = n < 10 ? 30 : n < 100 ? 38 : 46;
  return L.divIcon({
    className: "",
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#ef4444e6;color:#fff;font:600 12px system-ui;border:2px solid #0f1115;box-shadow:0 0 0 4px #ef444455">${n}</div>`,
    iconSize: [size, size],
  });
}

function popupHtml(p: PotholePin, t: T) {
  const s = STATUS_STYLE[p.status];
  const reports = t("common.reports", { n: p.report_count });
  const last = t("map.last", { when: timeAgoT(t, p.last_reported_at) });
  return `<div style="font:13px system-ui, 'Noto Sans Bengali', sans-serif;min-width:170px">
    <div style="font-weight:600;margin-bottom:2px">${esc(t("common.potholeN", { id: t.num(p.id) }))}</div>
    <div style="color:${s.color}">${esc(t(`pstatus.${p.status}`))}</div>
    <div style="color:#555;margin:2px 0 6px">${esc(reports)} · ${esc(last)}</div>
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
    const group = L.markerClusterGroup({
      iconCreateFunction: clusterIcon,
      showCoverageOnHover: false,
      maxClusterRadius: 45,
      spiderfyOnMaxZoom: true,
    });
    map.addLayer(group);

    let timer: ReturnType<typeof setTimeout>;
    let request = 0;
    const load = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const id = ++request;
        const b = map.getBounds().pad(0.2);
        try {
          const pins = await potholesInBbox(b.getWest(), b.getSouth(), b.getEast(), b.getNorth());
          if (id !== request) return; // a newer request is on its way
          group.clearLayers();
          group.addLayers(
            pins.map((p) => L.marker([p.lat, p.lng], { icon: pinIcon(p), title: t("common.potholeN", { id: p.id }) }).bindPopup(popupHtml(p, t))),
          );
          onLoadedRef.current({ count: pins.length, capped: pins.length >= MAX_PINS, error: null });
        } catch (e) {
          if (id === request) onLoadedRef.current({ count: 0, capped: false, error: (e as Error).message });
        }
      }, 300);
    };

    map.on("moveend", load);
    load();
    return () => {
      clearTimeout(timer);
      map.off("moveend", load);
      map.removeLayer(group);
    };
  }, [map, t]); // rebuilt when the language changes

  return null;
}

/** Draws the searched area's outline and zooms to it. */
function OutlineLayer({ outline }: Pick<Props, "outline">) {
  const map = useMap();
  useEffect(() => {
    if (!outline) return;
    const layer = L.geoJSON(outline.geojson, {
      style: { color: "#3b82f6", weight: 2, fillColor: "#3b82f6", fillOpacity: 0.06, dashArray: "6 4" },
      interactive: false,
    }).addTo(map);
    map.fitBounds([[outline.south, outline.west], [outline.north, outline.east]], { padding: [24, 24] });
    return () => {
      map.removeLayer(layer);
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
      <ZoomControlBottomRight />
      <PinsLayer onLoaded={onLoaded} />
      <OutlineLayer outline={outline} />
    </MapContainer>
  );
}

function ZoomControlBottomRight() {
  const map = useMap();
  useEffect(() => {
    const control = L.control.zoom({ position: "bottomright" }).addTo(map);
    return () => {
      control.remove();
    };
  }, [map]);
  return null;
}
