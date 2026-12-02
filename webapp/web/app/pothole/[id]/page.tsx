import type { Metadata } from "next";
import { Suspense } from "react";

import PotholeView from "./pothole-view";

export const metadata: Metadata = { title: "Pothole" };

export default function PotholePage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      {/* The id comes from the URL, so this part renders in the browser. */}
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <PotholeView />
      </Suspense>
    </main>
  );
}
