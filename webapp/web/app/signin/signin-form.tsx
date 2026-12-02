"use client";

import { KeyRound, MailCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { useT } from "@/lib/i18n";
import { supabase } from "@/lib/supabase";
import { useSession } from "@/lib/use-session";

const GOOGLE_ENABLED = process.env.NEXT_PUBLIC_AUTH_GOOGLE === "true";

/** Only allow redirects within this site. */
function safeNext(value: string | null): string {
  return value && value.startsWith("/") && !value.startsWith("//") ? value : "/";
}

export default function SignInForm() {
  const t = useT();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const router = useRouter();
  const { session, loading, error: configError } = useSession();

  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Signed in (also right after opening the magic link): go where the user was heading.
  useEffect(() => {
    if (session) router.replace(next);
  }, [session, next, router]);

  async function sendLink(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase().auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/signin?next=${encodeURIComponent(next)}` },
    });
    setBusy(false);
    if (error) {
      setError(
        error.status === 429
          ? t("signin.tooMany")
          : error.message,
      );
    } else {
      setSentTo(email.trim());
    }
  }

  async function verifyCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase().auth.verifyOtp({ email: sentTo!, token: code.trim(), type: "email" });
    setBusy(false);
    if (error) setError(t("signin.badCode"));
  }

  async function google() {
    setError(null);
    const { error } = await supabase().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${window.location.origin}/signin?next=${encodeURIComponent(next)}` },
    });
    if (error) setError(error.message);
  }

  if (configError) {
    return <p className="rounded-2xl bg-danger-soft p-4 text-sm text-danger">{configError}</p>;
  }
  if (loading || session) {
    return <p className="text-center text-sm text-muted">{t("signin.signingIn")}</p>;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <span className="mb-3 grid size-12 place-items-center rounded-2xl bg-accent text-accent-ink">
          <KeyRound className="size-6" aria-hidden />
        </span>
        <h1 className="text-3xl">{t("signin.title")}</h1>
        <p className="text-sm text-muted">{t("signin.intro")}</p>
      </div>

      {sentTo ? (
        <div className="space-y-4">
          <p className="flex gap-3 rounded-3xl bg-surface p-5 text-sm">
            <MailCheck className="size-5 shrink-0 text-success" aria-hidden />
            {t("signin.sent", { email: sentTo })}
          </p>
          <form onSubmit={verifyCode} className="flex gap-2">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label={t("signin.code")}
              placeholder={t("signin.code")}
              maxLength={10}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3.5 py-2.5 tracking-widest outline-none transition-colors placeholder:tracking-normal placeholder:text-faint focus:border-foreground focus:ring-2 focus:ring-accent/40"
            />
            <button
              disabled={busy || code.trim().length < 6}
              className="rounded-full bg-accent px-4 font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-40"
            >
              {t("signin.verify")}
            </button>
          </form>
          <button onClick={() => setSentTo(null)} className="text-sm text-muted underline-offset-4 hover:underline">
            {t("signin.otherEmail")}
          </button>
          <p className="text-xs text-faint">{t("signin.noEmail")}</p>
        </div>
      ) : (
        <form onSubmit={sendLink} className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-sm text-muted">{t("signin.email")}</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 outline-none placeholder:text-faint focus:border-foreground"
            />
          </label>
          <button
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-accent py-3 font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-40"
          >
            {busy ? t("signin.sending") : t("signin.send")}
          </button>
        </form>
      )}

      {GOOGLE_ENABLED && !sentTo && (
        <button
          onClick={google}
          className="w-full rounded-full border border-line bg-surface py-3 font-medium hover:bg-panel"
        >
          {t("signin.google")}
        </button>
      )}

      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
