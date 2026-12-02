import type { Metadata } from "next";

import MyReportsList from "./my-reports-list";
import { Tr } from "@/lib/i18n";

export const metadata: Metadata = { title: "My reports" };

export default function MyReportsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8">
      <div className="space-y-2">
        <h1 className="text-3xl sm:text-4xl"><Tr k="mine.title" /></h1>
        <p className="text-muted"><Tr k="mine.subtitle" /></p>
      </div>
      <MyReportsList />
    </main>
  );
}
