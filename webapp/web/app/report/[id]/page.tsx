import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import { connection } from "next/server";
import { Suspense } from "react";

import ReportView from "./report-view";
import { Tr } from "@/lib/i18n";

/** Title and preview image (the detected stage) for links shared on social media and chat apps.
 *  Only finished reports are public, so other reports just get the generic title. */
export async function generateMetadata({ params }: PageProps<"/report/[id]">): Promise<Metadata> {
  const { id } = await params;
  return reportMetadata(id);
}

/** Cached for a few minutes per report, so link previews don't hit the database on every view
 *  (and the page itself can still be prerendered). */
async function reportMetadata(id: string): Promise<Metadata> {
  "use cache";
  cacheLife("minutes");
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const fallback: Metadata = { title: "Pothole report" };
  if (!base || !key || !/^[0-9a-f-]{36}$/i.test(id)) return fallback;

  try {
    const res = await fetch(`${base}/rest/v1/rpc/report_detail`, {
      method: "POST",
      headers: { apikey: key, "Content-Type": "application/json" },
      body: JSON.stringify({ p_id: id }),
    });
    const [r] = (await res.json()) as {
      status: string;
      pothole_count: number | null;
      authority_name: string | null;
      stages: { detected?: { public_id: string } };
    }[];
    if (!r || r.status !== "done") return fallback;

    const n = r.pothole_count ?? 0;
    const title = `${n} pothole${n === 1 ? "" : "s"}${r.authority_name ? ` · ${r.authority_name}` : ""}`;
    const description = "Reported on RoadVision BD: the photo, each image-processing step and the detected potholes.";
    const detected = r.stages.detected?.public_id;
    const image =
      cloud && detected ? `https://res.cloudinary.com/${cloud}/image/upload/w_1200,h_630,c_fill,g_auto,f_jpg,q_auto/${detected}` : undefined;
    return {
      title,
      description,
      openGraph: { title, description, type: "article", images: image ? [{ url: image, width: 1200, height: 630 }] : [] },
      twitter: { card: image ? "summary_large_image" : "summary", title, description, images: image ? [image] : [] },
    };
  } catch {
    return fallback;
  }
}

/** Renders nothing. It tells Next.js this page is meant to be rendered per request, because its
 *  metadata depends on the report id; everything outside it still prerenders and prefetches. */
async function Connection() {
  await connection();
  return null;
}

export default function ReportPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
      <Suspense>
        <Connection />
      </Suspense>
      {/* The report id comes from the URL, so this part renders in the browser. */}
      <Suspense fallback={<p className="text-sm text-muted"><Tr k="common.loading" /></p>}>
        <ReportView />
      </Suspense>
    </main>
  );
}
