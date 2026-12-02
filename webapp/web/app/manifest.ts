import type { MetadataRoute } from "next";

// Lets phones install the site as an app ("Add to home screen"). Served at /manifest.webmanifest.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RoadVision BD: pothole reports",
    short_name: "RoadVision",
    description: "Report potholes on Bangladesh roads. রাস্তার গর্তের রিপোর্ট করুন।",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0f1115",
    theme_color: "#0f1115",
    lang: "en",
    categories: ["utilities", "navigation"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Report a pothole", short_name: "Report", url: "/report/new", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
      { name: "My reports", url: "/my-reports" },
    ],
  };
}
