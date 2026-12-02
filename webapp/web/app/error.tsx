"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  return (
    <main className="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
      <p className="text-sm text-muted">
        {offline
          ? "You seem to be offline. Check your connection and try again."
          : "This page couldn't be shown. Trying again usually helps; if it keeps happening, the map still works."}
      </p>
      <div className="flex flex-wrap gap-3">
        <button onClick={() => retry()} className="rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover">
          Try again
        </button>
        <Link href="/" className="rounded-lg border border-line px-4 py-2.5 hover:bg-panel">
          Back to the map
        </Link>
      </div>
      {digest && <p className="text-xs text-faint">Error code: {digest}</p>}
    </main>
  );
}
