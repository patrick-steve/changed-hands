import { ImageResponse } from "next/og";

// The share card (-77 Pass 5): "Soter" / the title / the tagline.
// Colours are the ledger tokens from globals.css (paper, ink, refuse); next/og cannot read CSS variables.
export const alt = "Soter. Don't let your agent pay a stranger. Know who you're paying.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PAPER = "#f8f8f8";
const INK = "#0a0a0a";
const MUTED = "#6a6a6a";
const REFUSE = "#b5321b";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          background: PAPER,
          color: INK,
          padding: "64px 72px",
        }}
      >
        <div style={{ display: "flex", fontSize: 48, fontWeight: 600, letterSpacing: -1 }}>Soter.</div>

        <div style={{ display: "flex", flexDirection: "column", fontSize: 96, lineHeight: 1.02, letterSpacing: -3 }}>
          <div>Don&apos;t let your agent</div>
          <div>pay a stranger.</div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 20, fontSize: 36, color: MUTED }}>
          <div style={{ display: "flex", width: 14, height: 14, borderRadius: 7, background: REFUSE }} />
          <div style={{ display: "flex" }}>Know who you&apos;re paying.</div>
        </div>
      </div>
    ),
    size,
  );
}
