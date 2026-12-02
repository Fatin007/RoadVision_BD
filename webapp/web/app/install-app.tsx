"use client";

import { Download } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useT } from "@/lib/i18n";

// Chrome / Edge / Samsung Internet fire this when the site can be installed.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const noop = () => () => {};
const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

/** Registers the service worker (offline page) and offers "Install app" where the browser allows it. */
export default function InstallApp({ className = "" }: { className?: string }) {
  const t = useT();
  const [prompt, setPrompt] = useState<InstallEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const standalone = useSyncExternalStore(noop, isStandalone, () => true);
  const ios = useSyncExternalStore(noop, isIos, () => false);

  useEffect(() => {
    if ("serviceWorker" in navigator && window.isSecureContext) {
      navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch(() => {});
    }
    const onPrompt = (e: Event) => {
      e.preventDefault(); // show our own button instead of the browser's mini bar
      setPrompt(e as InstallEvent);
    };
    const onInstalled = () => setPrompt(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (standalone) return null; // already running as an installed app

  if (prompt) {
    return (
      <button
        onClick={async () => {
          await prompt.prompt();
          await prompt.userChoice;
          setPrompt(null);
        }}
        className={className}
      >
        <Download className="size-4" aria-hidden />
        {t("pwa.install")}
      </button>
    );
  }
  if (ios) {
    return (
      <>
        <button onClick={() => setIosHint((v) => !v)} className={className}>
          <Download className="size-4" aria-hidden />
          {t("pwa.install")}
        </button>
        {iosHint && <span className="basis-full text-xs text-faint">{t("pwa.iosHint")}</span>}
      </>
    );
  }
  return null;
}
