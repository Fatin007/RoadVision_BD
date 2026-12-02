import type { Metadata } from "next";
import { Suspense } from "react";

import ReportView from "./report-view";

/** Title and preview image (the detected stage) for links shared on social media and chat apps.
 *  Only finished reports are public, so other reports just get the generic title. */
export async function generateMetadata({ params }: PageProps<"/report/[id]">): Promise<Metadata> {
  const { id } = await params;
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
      cache: "no-store",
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

export default function ReportPage() {
  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
      {/* The report id comes from the URL, so this part renders in the browser. */}
      <Suspense fallback={<p className="text-sm text-muted">Loading…</p>}>
        <ReportView />
      </Suspense>
    </main>
  );
}
