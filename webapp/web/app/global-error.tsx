"use client"; // Replaces the root layout when it fails, so it brings its own <html>, <body> and styles.

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#0f1115", color: "#e5e7eb", fontFamily: "system-ui, sans-serif" }}>
        <title>Something went wrong · RoadVision BD</title>
        <main style={{ maxWidth: 480, margin: "0 auto", padding: "64px 16px" }}>
          <h1 style={{ fontSize: 24, fontWeight: 600 }}>RoadVision BD couldn&apos;t load</h1>
          <p style={{ color: "#9ca3af", fontSize: 14 }}>Please try again in a moment.</p>
          <button
            onClick={() => retry()}
            style={{ background: "#3b82f6", color: "white", border: 0, borderRadius: 8, padding: "10px 16px", fontSize: 15 }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
