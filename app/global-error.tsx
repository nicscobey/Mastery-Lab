"use client";

/** The last resort: the frame around every page failed, so this draws its own (no site styles here). */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", textAlign: "center", padding: "4rem 1rem", color: "#0b1b2e", background: "#ffffff" }}>
        <title>STEMwise</title>
        <h1 style={{ fontSize: "1.25rem" }}>STEMwise didn&rsquo;t load</h1>
        <p>Check your connection, then try again.</p>
        <button type="button" onClick={() => retry()} style={{ minHeight: 44, border: 0, borderRadius: 8, padding: "0.5rem 1.25rem", fontSize: "1rem", fontWeight: 600, color: "#ffffff", background: "#003260" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
