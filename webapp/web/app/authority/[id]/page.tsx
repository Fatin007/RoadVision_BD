import type { Metadata } from "next";
import { Suspense } from "react";

import AuthorityView from "./authority-view";

export const metadata: Metadata = { title: "Authority" };

export default function AuthorityPage() {
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <AuthorityView />
      </Suspense>
    </main>
  );
}
