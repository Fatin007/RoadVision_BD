import type { Metadata } from "next";

import ReportFlow from "./report-flow";

export const metadata: Metadata = { title: "Report a pothole" };

export default function NewReportPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">Report a pothole</h1>
        <p className="text-sm text-muted">A photo or a short video, the spot on the map, and we do the rest.</p>
      </div>
      <ReportFlow />
    </main>
  );
}
