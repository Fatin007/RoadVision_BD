import Link from "next/link";

import { Tr } from "@/lib/i18n";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight"><Tr k="nf.title" /></h1>
      <p className="text-sm text-muted"><Tr k="nf.text" /></p>
      <div className="flex flex-wrap gap-3">
        <Link href="/" className="rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover">
          <Tr k="common.openMap" />
        </Link>
        <Link href="/report/new" className="rounded-lg border border-line px-4 py-2.5 hover:bg-panel">
          <Tr k="common.reportPothole" />
        </Link>
      </div>
    </main>
  );
}
