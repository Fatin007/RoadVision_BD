"use client";

import { LogOut, MessageSquareText, Send, ShieldCheck, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { sendFeedback } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

import InstallApp from "./install-app";
import { btnPrimary, btnSecondary } from "./ui";

const footItem = "inline-flex items-center gap-1.5 rounded-full px-2 py-1 transition-colors hover:bg-panel hover:text-foreground";

export default function SiteFooter() {
  const t = useT();
  const { session } = useSession();
  const router = useRouter();
  const [feedback, setFeedback] = useState(false);

  return (
    <footer className="border-t border-line bg-surface text-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-1 gap-y-1 px-3 py-2.5 text-muted sm:px-5">
        <span className="mr-2 rounded-full bg-panel px-2 py-0.5 text-xs text-faint">beta</span>
        <Link href="/privacy" className={footItem}>
          <ShieldCheck className="size-4" aria-hidden />
          {t("nav.privacy")}
        </Link>
        <button onClick={() => setFeedback(true)} className={footItem}>
          <MessageSquareText className="size-4" aria-hidden />
          {t("nav.feedback")}
        </button>
        <InstallApp className={footItem} />
        {session && (
          <button
            onClick={async () => {
              await supabase().auth.signOut();
              router.push("/");
            }}
            className={`${footItem} sm:hidden`}
          >
            <LogOut className="size-4" aria-hidden />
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
    <div className="fixed inset-0 z-[3000] flex items-end justify-center bg-foreground/40 p-3 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-label={t("fb.title")}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md space-y-4 rounded-3xl bg-surface p-6 shadow-float"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-xl font-semibold">{t("fb.title")}</h2>
          <button onClick={onClose} aria-label={t("common.cancel")} className="-m-1.5 rounded-full p-1.5 text-muted hover:bg-panel">
            <X className="size-5" aria-hidden />
          </button>
        </div>
        {sent ? (
          <>
            <p className="text-sm text-success">{t("fb.thanks")}</p>
            <button onClick={onClose} className={btnSecondary}>{t("rv.close")}</button>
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
              className="w-full rounded-2xl border border-line bg-background px-3.5 py-3 text-sm outline-none placeholder:text-faint focus:border-foreground"
            />
            {!session && <p className="text-xs text-faint">{t("fb.anon")}</p>}
            {error && <p className="text-sm text-danger">{error}</p>}
            <div className="flex gap-2">
              <button disabled={busy || !message.trim()} className={btnPrimary}>
                <Send className="size-4" aria-hidden />
                {busy ? t("fb.sending") : t("fb.send")}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
