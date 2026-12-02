"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { thumbnail } from "@/lib/cloudinary";
import { myReports, REPORT_STATUS, timeAgo, type MyReport } from "@/lib/data";
import { useSession } from "@/lib/use-session";

export default function MyReportsList() {
  const { session, loading, error: configError } = useSession();
  const userId = session?.user.id;
  const [reports, setReports] = useState<MyReport[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    myReports()
      .then((r) => !cancelled && setReports(r))
      .catch((e) => !cancelled && setError((e as Error).message));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (configError) return <p className="text-sm text-red-400">{configError}</p>;
  if (loading) return <p className="text-sm text-muted">Loading…</p>;
  if (!session) {
    return (
      <div className="space-y-3 rounded-xl border border-line bg-surface p-6">
        <p className="text-sm text-muted">Sign in to see the reports you have sent.</p>
        <Link href="/signin?next=/my-reports" className="inline-block rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover">
          Sign in
        </Link>
      </div>
    );
  }
  if (error) return <p className="text-sm text-red-400">{error}</p>;
  if (!reports) return <p className="text-sm text-muted">Loading…</p>;
  if (reports.length === 0) {
    return (
      <div className="space-y-3 rounded-xl border border-line bg-surface p-6">
        <p className="text-sm text-muted">You haven&apos;t reported anything yet.</p>
        <Link href="/report/new" className="inline-block rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover">
          Report a pothole
        </Link>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-surface">
      {reports.map((r) => {
        const status = REPORT_STATUS[r.status];
        const thumb = r.detected_public_id ? thumbnail(r.detected_public_id) : null;
        const n = r.pothole_count ?? 0;
        return (
          <li key={r.id}>
            <Link href={`/report/${r.id}`} className="flex items-center gap-4 p-3 hover:bg-panel">
              {thumb ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={thumb} alt="" loading="lazy" className="h-16 w-20 shrink-0 rounded-md bg-panel object-cover" />
              ) : (
                <div className="flex h-16 w-20 shrink-0 items-center justify-center rounded-md bg-panel text-[10px] text-faint">
                  no image
                </div>
              )}
              <div className="min-w-0 flex-1 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <span className={status.tone}>{status.label}</span>
                  {r.status === "done" && (
                    <span className="text-muted">
                      {n} pothole{n === 1 ? "" : "s"}
                      {r.max_confidence != null && ` · ${Math.round(r.max_confidence * 100)}%`}
                    </span>
                  )}
                </div>
                <div className="truncate text-xs text-faint">
                  {timeAgo(r.created_at)}
                  {r.authority_name && ` · ${r.authority_name}`}
                  {r.pothole_id != null && ` · pothole #${r.pothole_id}`}
                  {r.status === "failed" && r.error && ` · ${r.error}`}
                </div>
              </div>
              <span className="text-faint">›</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
