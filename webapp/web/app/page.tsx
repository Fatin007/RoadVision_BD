import Link from "next/link";

import ApiStatus from "./api-status";

const STEPS = [
  ["Take a photo", "Use your phone camera, or upload a photo you already have."],
  ["We check it", "Image processing and a YOLO model find and outline each pothole."],
  ["It reaches the right office", "The location decides the authority: city corporation, cantonment or upazila."],
];

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center gap-10 px-4 py-12">
      <section className="max-w-xl space-y-4">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Report a pothole in Bangladesh</h1>
        <p className="text-muted">
          Photograph a damaged road. RoadVision finds the pothole, maps it, and groups it with other reports of the
          same spot so the responsible authority can fix it.
        </p>
        <div className="flex flex-wrap items-center gap-3 pt-2">
          <Link
            href="/report/new"
            className="rounded-lg bg-accent px-5 py-3 font-medium text-white hover:bg-accent-hover"
          >
            Report a pothole
          </Link>
          <span className="text-sm text-faint">The map of all reports arrives in the next update.</span>
        </div>
      </section>

      <ol className="grid gap-3 sm:grid-cols-3">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="rounded-xl border border-line bg-surface p-4">
            <div className="mb-2 text-xs font-medium text-faint">Step {i + 1}</div>
            <div className="font-medium">{title}</div>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </li>
        ))}
      </ol>

      <div>
        <ApiStatus />
      </div>
    </main>
  );
}
