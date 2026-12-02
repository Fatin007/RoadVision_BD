"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { setLang, useLang, useT } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

export function LanguageSwitch({ className = "" }: { className?: string }) {
  const lang = useLang();
  const t = useT();
  // Keep <html lang> in step, for screen readers and the right Bangla font.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <button
      onClick={() => setLang(lang === "en" ? "bn" : "en")}
      aria-label={t("lang.switchLabel")}
      title={t("lang.switchLabel")}
      className={`rounded-md border border-line px-2 py-1 text-xs text-muted hover:bg-panel hover:text-foreground ${className}`}
    >
      {t("lang.switch")}
    </button>
  );
}

export default function SiteHeader() {
  const { session, loading } = useSession();
  const router = useRouter();
  const t = useT();

  async function signOut() {
    await supabase().auth.signOut();
    router.push("/");
  }

  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-2 px-3 sm:px-4">
        <Link href="/" className="flex min-w-0 shrink items-baseline gap-2">
          <span className="truncate text-base font-semibold tracking-tight">
            RoadVision<span className="hidden min-[380px]:inline"> BD</span>
          </span>
          <span className="hidden truncate text-xs text-muted sm:inline">{t("site.tagline")}</span>
        </Link>
        <nav className="flex shrink-0 items-center gap-1 text-sm sm:gap-3">
          <LanguageSwitch />
          {/* While the session loads (or if scripts can't run), still offer Sign in. */}
          {!loading && session ? (
            <>
              <Link href="/my-reports" className="whitespace-nowrap rounded-md px-1.5 py-1 text-muted hover:bg-panel hover:text-foreground sm:px-2">
                {t("nav.myReports")}
              </Link>
              <span className="hidden max-w-48 truncate text-muted md:inline" title={session.user.email}>
                {session.user.email}
              </span>
              <button onClick={signOut} className="hidden rounded-md px-2 py-1 text-muted hover:bg-panel hover:text-foreground sm:inline">
                {t("nav.signOut")}
              </button>
            </>
          ) : (
            <Link href="/signin" className="whitespace-nowrap rounded-md px-1.5 py-1 text-muted hover:bg-panel hover:text-foreground sm:px-2">
              {t("nav.signIn")}
            </Link>
          )}
          <Link href="/report/new" className="whitespace-nowrap rounded-md bg-accent px-2.5 py-1.5 font-medium text-white hover:bg-accent-hover sm:px-3">
            {t("nav.report")}
          </Link>
        </nav>
      </div>
    </header>
  );
}
