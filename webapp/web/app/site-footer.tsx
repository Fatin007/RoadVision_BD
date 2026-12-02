"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { sendFeedback } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

import InstallApp from "./install-app";

export default function SiteFooter() {
  const t = useT();
  const { session } = useSession();
  const router = useRouter();
  const [feedback, setFeedback] = useState(false);

  return (
    <footer className="border-t border-line bg-surface text-sm">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-muted">
        <span className="text-faint">RoadVision BD · beta</span>
        <Link href="/privacy" className="hover:text-foreground">{t("nav.privacy")}</Link>
        <button onClick={() => setFeedback(true)} className="hover:text-foreground">{t("nav.feedback")}</button>
        <InstallApp />
        {session && (
          <button
            onClick={async () => {
              await supabase().auth.signOut();
              router.push("/");
            }}
            className="hover:text-foreground sm:hidden"
          >
            {t("nav.signOut")}
          </button>
        )}
      </div>
      {feedback && <FeedbackDialog onClose={() => setFeedback(false)} />}
    </footer>
  );
}

function FeedbackDialog({ onClose }: { onClose: () => void }) {
  const t = useT();
  const page = usePathname();
  const { session } = useSession();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    box.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await sendFeedback(message.trim(), page, t.lang, session?.access_token);
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[3000] flex items-end justify-center bg-black/60 p-3 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={t("fb.title")}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-3 rounded-xl border border-line bg-surface p-5 shadow-2xl"
      >
        <h2 className="text-lg font-medium">{t("fb.title")}</h2>
        {sent ? (
          <>
            <p className="text-sm text-green-400">{t("fb.thanks")}</p>
            <button onClick={onClose} className="rounded-lg border border-line px-4 py-2 hover:bg-panel">{t("rv.close")}</button>
          </>
        ) : (
          <form onSubmit={send} className="space-y-3">
            <p className="text-sm text-muted">{t("fb.intro")}</p>
            <textarea
              ref={box}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              maxLength={2000}
              rows={5}
              placeholder={t("fb.placeholder")}
              className="w-full rounded-lg border border-line bg-panel px-3 py-2 text-sm outline-none focus:border-accent"
            />
            {!session && <p className="text-xs text-faint">{t("fb.anon")}</p>}
            {error && <p className="text-sm text-red-400">{error}</p>}
            <div className="flex gap-2">
              <button
                disabled={busy || !message.trim()}
                className="rounded-lg bg-accent px-4 py-2 font-medium text-white hover:bg-accent-hover disabled:opacity-40"
              >
                {busy ? t("fb.sending") : t("fb.send")}
              </button>
              <button type="button" onClick={onClose} className="rounded-lg border border-line px-4 py-2 hover:bg-panel">
                {t("common.cancel")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
