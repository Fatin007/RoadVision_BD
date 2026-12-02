"use client"; // Replaces the root layout when it fails, so it brings its own <html>, <body> and styles.

export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#f4f6f5", color: "#1e2226", fontFamily: "system-ui, sans-serif" }}>
        <title>Something went wrong · RoadVision BD</title>
        <main style={{ maxWidth: 480, margin: "0 auto", padding: "64px 16px" }}>
          <h1 style={{ fontSize: 24, fontWeight: 600 }}>RoadVision BD couldn&apos;t load</h1>
          <p style={{ color: "#59616a", fontSize: 14 }}>Please try again in a moment.</p>
          <button
            onClick={() => retry()}
            style={{ background: "#f5c400", color: "#1e2226", border: 0, borderRadius: 999, padding: "10px 20px", fontSize: 15, fontWeight: 600 }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
