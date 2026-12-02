"use client";

import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { useEffect } from "react";
import { Circle, MapContainer, Marker, TileLayer, useMap, useMapEvents } from "react-leaflet";

import { DHAKA } from "@/lib/photo";

type Props = {
  position: { lat: number; lng: number } | null;
  accuracy: number | null;
  onChange: (lat: number, lng: number) => void;
};

// A CSS pin instead of Leaflet's default image icon (which breaks with bundlers).
const pin = L.divIcon({
  className: "",
  html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#f5c400;border:3px solid #1e2226;transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.5)"></div>',
  iconSize: [22, 22],
  iconAnchor: [11, 22],
});

function ClickToPlace({ onChange }: { onChange: Props["onChange"] }) {
  useMapEvents({ click: (e) => onChange(e.latlng.lat, e.latlng.lng) });
  return null;
}

function FollowPosition({ position }: { position: Props["position"] }) {
  const map = useMap();
  useEffect(() => {
    if (position) map.setView([position.lat, position.lng], Math.max(map.getZoom(), 17));
  }, [map, position?.lat, position?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export default function LocationPicker({ position, accuracy, onChange }: Props) {
  const center = position ?? DHAKA;
  return (
    <MapContainer
      center={[center.lat, center.lng]}
      zoom={position ? 17 : 12}
      className="h-64 w-full rounded-lg sm:h-80"
      scrollWheelZoom={false}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <ClickToPlace onChange={onChange} />
      <FollowPosition position={position} />
      {position && accuracy != null && accuracy > 0 && (
        <Circle
          center={[position.lat, position.lng]}
          radius={accuracy}
          pathOptions={{ color: "#1e2226", weight: 1.5, fillColor: "#f5c400", fillOpacity: 0.15 }}
        />
      )}
      {position && (
        <Marker
          position={[position.lat, position.lng]}
          icon={pin}
          draggable
          eventHandlers={{
            dragend: (e) => {
              const p = (e.target as L.Marker).getLatLng();
              onChange(p.lat, p.lng);
            },
          }}
        />
      )}
    </MapContainer>
  );
}
