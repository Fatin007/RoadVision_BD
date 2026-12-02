"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";

import { useT } from "@/lib/i18n";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useT();
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  const offline = typeof navigator !== "undefined" && navigator.onLine === false;

  return (
    <main className="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">{t("err.title")}</h1>
      <p className="text-sm text-muted">{offline ? t("err.offline") : t("err.text")}</p>
      <div className="flex flex-wrap gap-3">
        <button onClick={() => retry()} className="rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover">
          {t("common.tryAgain")}
        </button>
        <Link href="/" className="rounded-lg border border-line px-4 py-2.5 hover:bg-panel">
          {t("common.backToMap")}
        </Link>
      </div>
      {digest && <p className="text-xs text-faint">{t("err.code", { code: digest })}</p>}
    </main>
  );
}
