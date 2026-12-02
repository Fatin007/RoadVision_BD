"use client";

import { ChevronRight, ImageOff, Inbox, Trash2, UserRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { deleteMyAccount } from "@/lib/api";
import { thumbnail } from "@/lib/cloudinary";
import { myReports, REPORT_STATUS, type MyReport } from "@/lib/data";
import { timeAgoT, useT } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

export default function MyReportsList() {
  const t = useT();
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

  if (configError) return <p className="text-sm text-danger">{configError}</p>;
  if (loading) return <p className="text-sm text-muted">{t("common.loading")}</p>;
  if (!session) {
    return (
      <div className="space-y-3 rounded-2xl bg-surface p-6">
        <p className="text-sm text-muted">{t("mine.signIn")}</p>
        <Link href="/signin?next=/my-reports" className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 font-medium text-accent-ink hover:bg-accent-hover">
          {t("nav.signIn")}
        </Link>
      </div>
    );
  }
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!reports) return <p className="text-sm text-muted">{t("common.loading")}</p>;

  return (
    <div className="space-y-8">
      {reports.length === 0 ? (
        <div className="space-y-4 rounded-3xl bg-surface p-6 sm:p-8">
          <span className="grid size-12 place-items-center rounded-2xl bg-panel text-muted">
            <Inbox className="size-6" aria-hidden />
          </span>
          <p className="text-muted">{t("mine.empty")}</p>
          <Link href="/report/new" className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 font-medium text-accent-ink hover:bg-accent-hover">
            {t("common.reportPothole")}
          </Link>
        </div>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-3xl bg-surface">
          {reports.map((r) => {
            const status = REPORT_STATUS[r.status];
            const thumb = r.detected_public_id ? thumbnail(r.detected_public_id) : null;
            return (
              <li key={r.id}>
                <Link href={`/report/${r.id}`} className="flex items-center gap-4 p-3 pr-4 transition-colors hover:bg-panel">
                  {thumb ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumb} alt="" loading="lazy" className="h-16 w-20 shrink-0 rounded-2xl bg-panel object-cover" />
                  ) : (
                    <div className="grid h-16 w-20 shrink-0 place-items-center rounded-2xl bg-panel text-faint" title={t("mine.noImage")}>
                      <ImageOff className="size-5" aria-hidden />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className={`font-medium ${status.tone}`}>{t(`rstatus.${r.status}`)}</span>
                      {r.status === "done" && (
                        <span className="text-muted">
                          {t("common.potholes", { n: r.pothole_count ?? 0 })}
                          {r.max_confidence != null && ` · ${t.num(Math.round(r.max_confidence * 100))}%`}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-xs text-faint">
                      {timeAgoT(t, r.created_at)}
                      {r.authority_name && ` · ${r.authority_name}`}
                      {r.pothole_id != null && ` · ${t("common.potholeN", { id: r.pothole_id })}`}
                      {r.status === "failed" && r.error && ` · ${r.error}`}
                    </div>
                  </div>
                  <ChevronRight className="size-5 shrink-0 text-faint" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <DeleteAccount />
    </div>
  );
}

function DeleteAccount() {
  const t = useT();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase().auth.getSession();
      if (!data.session) throw new Error(t("common.sessionEnded"));
      await deleteMyAccount(data.session.access_token);
      await supabase().auth.signOut();
      router.push("/");
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-line p-5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <UserRound className="size-[18px] text-muted" aria-hidden />
          {t("mine.account")}
        </h2>
        {!open && (
          <button onClick={() => setOpen(true)} className="inline-flex items-center gap-1.5 rounded-full border border-line px-3.5 py-1.5 text-muted hover:bg-panel hover:text-foreground">
            <Trash2 className="size-4" aria-hidden />
            {t("mine.deleteAccount")}
          </button>
        )}
      </div>
      {open && (
        <div className="space-y-2">
          <p className="text-muted">{t("mine.deleteExplain")}</p>
          <input
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder={t("mine.deleteConfirm")}
            aria-label={t("mine.deleteConfirm")}
            className="w-full max-w-xs rounded-xl border border-line bg-surface px-3.5 py-2.5 outline-none placeholder:text-faint focus:border-foreground"
          />
          {error && <p className="text-danger">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={remove}
              disabled={busy || confirm.trim().toUpperCase() !== "DELETE"}
              className="rounded-full bg-danger px-5 py-2.5 font-medium text-white hover:opacity-90 disabled:opacity-40"
            >
              {busy ? t("mine.deleting") : t("mine.deleteGo")}
            </button>
            <button onClick={() => setOpen(false)} disabled={busy} className="rounded-full border border-line bg-surface px-5 py-2.5 hover:bg-panel">
              {t("common.cancel")}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
