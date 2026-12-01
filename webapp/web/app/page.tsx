import ApiStatus from "./api-status";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 bg-zinc-950 px-6 text-center text-zinc-100">
      <h1 className="text-4xl font-semibold tracking-tight">RoadVision BD</h1>
      <p className="max-w-md text-zinc-400">
        Report potholes on Bangladesh roads. Photos are analysed with image processing and
        a YOLO model, mapped, and sent to the responsible city corporation or upazila.
      </p>
      <ApiStatus />
      <p className="text-xs text-zinc-600">Sprint 0 · walking skeleton</p>
    </main>
  );
}
