import type { Metadata } from "next";

import MyReportsList from "./my-reports-list";

export const metadata: Metadata = { title: "My reports" };

export default function MyReportsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-6 px-4 py-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">My reports</h1>
        <p className="text-sm text-muted">Everything you have reported, newest first, including photos where no pothole was found.</p>
      </div>
      <MyReportsList />
    </main>
  );
}
