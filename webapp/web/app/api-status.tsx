"use client";

import { useEffect, useState } from "react";

import { API_BASE } from "@/lib/api";

type Health = { status: string; model: string; task: string | null; error: string | null; database?: string; storage?: string };

export default function ApiStatus() {
  const [health, setHealth] = useState<Health | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    // Keep polling until the model reports ready (it loads for a few seconds after a restart).
    const check = async () => {
      try {
        const res = await fetch(`${API_BASE}/health`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const data: Health = await res.json();
        if (cancelled) return;
        setHealth(data);
        setFailed(false);
        if (data.model === "loading") timer = setTimeout(check, 3000);
      } catch {
        if (cancelled) return;
        setFailed(true);
        timer = setTimeout(check, 5000);
      }
    };
    check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  let dot = "bg-amber-400";
  let text = "Connecting to the processing server…";
  if (failed) {
    dot = "bg-red-500";
    text = "Processing server not running (python webapp/run_api.py), retrying…";
  } else if (health?.model === "ready") {
    dot = "bg-green-500";
    text = `Processing server ready · ${health.task ?? "model"} model loaded`;
  } else if (health?.model === "error") {
    dot = "bg-red-500";
    text = `Model failed to load: ${health.error}`;
  } else if (health?.model === "loading") {
    text = "Processing server up · loading model…";
  }

  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-4 py-1.5 text-sm text-muted">
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
      <span role="status">{text}</span>
    </div>
  );
}
