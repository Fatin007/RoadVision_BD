"use client";

import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { useEffect } from "react";
import { CircleMarker, MapContainer, Popup, TileLayer, useMap } from "react-leaflet";

import { STATUS_STYLE, type AreaOutline, type PotholePin } from "@/lib/data";

function Outline({ outline }: { outline: AreaOutline }) {
  const map = useMap();
  useEffect(() => {
    const layer = L.geoJSON(outline.geojson, {
      style: { color: "#3b82f6", weight: 2, fillColor: "#3b82f6", fillOpacity: 0.05, dashArray: "6 4" },
      interactive: false,
    }).addTo(map);
    map.fitBounds([[outline.south, outline.west], [outline.north, outline.east]], { padding: [16, 16] });
    return () => {
      map.removeLayer(layer);
    };
  }, [map, outline]);
  return null;
}

export default function AuthorityMap({ outline, pins }: { outline: AreaOutline; pins: PotholePin[] }) {
  return (
    <MapContainer
      bounds={[[outline.south, outline.west], [outline.north, outline.east]]}
      scrollWheelZoom={false}
      className="h-80 w-full rounded-xl"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors · Boundaries: geoBoundaries (BBS, OCHA)'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <Outline outline={outline} />
      {pins.map((p) => {
        const color = STATUS_STYLE[p.status].color;
        return (
          <CircleMarker
            key={p.id}
            center={[p.lat, p.lng]}
            radius={p.report_count > 1 ? 8 : 6}
            pathOptions={{ color: "#0f1115", weight: 2, fillColor: color, fillOpacity: 1 }}
          >
            <Popup>
              <a href={`/pothole/${p.id}`}>Pothole #{p.id}</a> · {STATUS_STYLE[p.status].label} · {p.report_count} report
              {p.report_count === 1 ? "" : "s"}
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
