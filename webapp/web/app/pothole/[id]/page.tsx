import type { Metadata } from "next";
import { Suspense } from "react";

import PotholeView from "./pothole-view";
import { Tr } from "@/lib/i18n";

export const metadata: Metadata = { title: "Pothole" };

export default function PotholePage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      {/* The id comes from the URL, so this part renders in the browser. */}
      <Suspense fallback={<p className="text-sm text-muted"><Tr k="common.loading" /></p>}>
        <PotholeView />
      </Suspense>
    </main>
  );
}
