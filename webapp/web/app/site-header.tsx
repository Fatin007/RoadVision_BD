"use client";

import { Camera, Languages, ListChecks, LogIn, LogOut, Route } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { setLang, useLang, useT } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

const navItem =
  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 text-sm text-muted transition-colors hover:bg-panel hover:text-foreground";

export function LanguageSwitch() {
  const lang = useLang();
  const t = useT();
  // Keep <html lang> in step, for screen readers and the right Bangla shaping.
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return (
    <button
      onClick={() => setLang(lang === "en" ? "bn" : "en")}
      aria-label={t("lang.switchLabel")}
      title={t("lang.switchLabel")}
      className={navItem}
    >
      <Languages className="size-4" aria-hidden />
      <span>{lang === "en" ? "বাংলা" : "EN"}</span>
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
    <header className="sticky top-0 z-[1100] border-b border-line bg-surface/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3 sm:px-5">
        <Link href="/" className="flex min-w-0 items-center gap-2.5" aria-label="RoadVision BD">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-ink">
            <Route className="size-[18px]" strokeWidth={2.25} aria-hidden />
          </span>
          <span className="truncate text-[17px] font-semibold tracking-tight [font-stretch:85%]">
            RoadVision<span className="hidden text-muted min-[380px]:inline"> BD</span>
          </span>
        </Link>

        <nav className="flex shrink-0 items-center gap-0.5 sm:gap-1">
          <LanguageSwitch />
          {/* While the session loads (or if scripts can't run), still offer Sign in. */}
          {!loading && session ? (
            <>
              <Link href="/my-reports" className={navItem} aria-label={t("nav.myReports")} title={t("nav.myReports")}>
                <ListChecks className="size-4" aria-hidden />
                <span className="hidden sm:inline">{t("nav.myReports")}</span>
              </Link>
              <button onClick={signOut} className={`${navItem} hidden sm:inline-flex`} title={session.user.email}>
                <LogOut className="size-4" aria-hidden />
                {t("nav.signOut")}
              </button>
            </>
          ) : (
            <Link href="/signin" className={navItem} aria-label={t("nav.signIn")}>
              <LogIn className="size-4" aria-hidden />
              <span className="hidden min-[400px]:inline">{t("nav.signIn")}</span>
            </Link>
          )}
          <Link
            href="/report/new"
            className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-accent px-3.5 py-1.5 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover"
          >
            <Camera className="size-4" aria-hidden />
            {t("nav.report")}
          </Link>
        </nav>
      </div>
    </header>
  );
}
