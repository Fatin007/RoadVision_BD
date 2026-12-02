import type { Metadata } from "next";

import ReportFlow from "./report-flow";
import { Tr } from "@/lib/i18n";

export const metadata: Metadata = { title: "Report a pothole" };

export default function NewReportPage() {
  return (
    <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 py-8">
      <div className="space-y-2">
        <h1 className="text-3xl sm:text-4xl"><Tr k="report.title" /></h1>
        <p className="text-muted"><Tr k="report.subtitle" /></p>
      </div>
      <ReportFlow />
    </main>
  );
}
