"use client";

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
    return <p className="rounded-lg border border-red-900 bg-red-950/40 p-4 text-sm text-red-300">{configError}</p>;
  }
  if (loading || session) {
    return <p className="text-center text-sm text-muted">{t("signin.signingIn")}</p>;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{t("signin.title")}</h1>
        <p className="text-sm text-muted">{t("signin.intro")}</p>
      </div>

      {sentTo ? (
        <div className="space-y-4">
          <p className="rounded-lg border border-line bg-surface p-4 text-sm">{t("signin.sent", { email: sentTo })}</p>
          <form onSubmit={verifyCode} className="flex gap-2">
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={t("signin.code")}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 py-2.5 tracking-widest outline-none focus:border-accent"
            />
            <button
              disabled={busy || code.trim().length < 6}
              className="rounded-lg bg-accent px-4 font-medium text-white hover:bg-accent-hover disabled:opacity-40"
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
              className="w-full rounded-lg border border-line bg-panel px-3 py-2.5 outline-none focus:border-accent"
            />
          </label>
          <button
            disabled={busy}
            className="w-full rounded-lg bg-accent py-2.5 font-medium text-white hover:bg-accent-hover disabled:opacity-40"
          >
            {busy ? t("signin.sending") : t("signin.send")}
          </button>
        </form>
      )}

      {GOOGLE_ENABLED && !sentTo && (
        <button
          onClick={google}
          className="w-full rounded-lg border border-line bg-surface py-2.5 font-medium hover:bg-panel"
        >
          {t("signin.google")}
        </button>
      )}

      {error && <p className="text-sm text-red-400">{error}</p>}
    </div>
  );
}
