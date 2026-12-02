"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

export default function SiteHeader() {
  const { session, loading } = useSession();
  const router = useRouter();

  async function signOut() {
    await supabase().auth.signOut();
    router.push("/");
  }

  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4">
        <Link href="/" className="flex items-baseline gap-2">
          <span className="text-base font-semibold tracking-tight">RoadVision BD</span>
          <span className="hidden text-xs text-muted sm:inline">pothole reports</span>
        </Link>
        <nav className="flex items-center gap-3 text-sm">
          {/* While the session loads (or if scripts can't run), still offer Sign in. */}
          {!loading && session ? (
            <>
              <Link href="/my-reports" className="rounded-md px-2 py-1 text-muted hover:bg-panel hover:text-foreground">
                My reports
              </Link>
              <span className="hidden max-w-48 truncate text-muted md:inline" title={session.user.email}>
                {session.user.email}
              </span>
              <button onClick={signOut} className="rounded-md px-2 py-1 text-muted hover:bg-panel hover:text-foreground">
                Sign out
              </button>
            </>
          ) : (
            <Link href="/signin" className="rounded-md px-2 py-1 text-muted hover:bg-panel hover:text-foreground">
              Sign in
            </Link>
          )}
          <Link
            href="/report/new"
            className="rounded-md bg-accent px-3 py-1.5 font-medium text-white hover:bg-accent-hover"
          >
            Report
          </Link>
        </nav>
      </div>
    </header>
  );
}
