import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="text-sm text-muted">This address doesn&apos;t exist on RoadVision BD. The link may be mistyped, or the report may have been removed.</p>
      <div className="flex flex-wrap gap-3">
        <Link href="/" className="rounded-lg bg-accent px-4 py-2.5 font-medium text-white hover:bg-accent-hover">
          Open the map
        </Link>
        <Link href="/report/new" className="rounded-lg border border-line px-4 py-2.5 hover:bg-panel">
          Report a pothole
        </Link>
      </div>
    </main>
  );
}
