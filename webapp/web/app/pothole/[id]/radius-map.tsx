"use client";

import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { Circle, CircleMarker, MapContainer, Marker, TileLayer, Tooltip } from "react-leaflet";

import { RADIUS_M, STATUS_STYLE, type NearbyReport, type PotholeDetail } from "@/lib/data";
import { dateT, useT } from "@/lib/i18n";

type Props = { pothole: PotholeDetail; reports: NearbyReport[] };

export default function RadiusMap({ pothole, reports }: Props) {
  const t = useT();
  const color = STATUS_STYLE[pothole.status].color;
  const centre = L.divIcon({
    className: "",
    html: `<div style="width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.6)"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });

  return (
    <MapContainer center={[pothole.lat, pothole.lng]} zoom={19} maxZoom={19} scrollWheelZoom={false} className="h-64 w-full rounded-xl">
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <Circle
        center={[pothole.lat, pothole.lng]}
        radius={RADIUS_M}
        pathOptions={{ color: "#3b82f6", weight: 2, fillOpacity: 0.12, dashArray: "4 4" }}
      >
        <Tooltip direction="top">{t("map.radius")}</Tooltip>
      </Circle>
      {reports.map((r) => (
        <CircleMarker
          key={r.id}
          center={[r.lat, r.lng]}
          radius={4}
          pathOptions={{ color: "#e8eaef", weight: 1, fillColor: "#e8eaef", fillOpacity: 0.9 }}
        >
          <Tooltip>{dateT(t, r.created_at, { dateStyle: "medium" })}</Tooltip>
        </CircleMarker>
      ))}
      <Marker position={[pothole.lat, pothole.lng]} icon={centre} />
    </MapContainer>
  );
}
