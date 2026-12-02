import type { Metadata } from "next";

export const metadata: Metadata = { title: "Offline" };

// Saved by the service worker (public/sw.js) and shown when a page can't load without a
// connection. Its scripts may not be available offline, so it shows both languages as plain HTML.
export default function OfflinePage() {
  return (
    <main className="mx-auto w-full max-w-lg flex-1 space-y-8 px-4 py-16">
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">You&apos;re offline</h1>
        <p className="text-sm text-muted">
          RoadVision BD needs an internet connection to show the map and send reports. Check your mobile data or Wi-Fi, then
          try again.
        </p>
      </section>
      <section className="space-y-2" lang="bn">
        <h2 className="text-2xl font-semibold tracking-tight">আপনি অফলাইনে আছেন</h2>
        <p className="text-sm text-muted">
          মানচিত্র দেখাতে ও রিপোর্ট পাঠাতে RoadVision BD-র ইন্টারনেট সংযোগ লাগে। মোবাইল ডেটা বা ওয়াই-ফাই দেখে আবার চেষ্টা করুন।
        </p>
      </section>
      {/* A plain link (not next/link), so it works without scripts. */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/" className="inline-block rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover">
        Try again · আবার চেষ্টা করুন
      </a>
    </main>
  );
}
