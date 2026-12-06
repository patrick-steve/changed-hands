import { ImageResponse } from "next/og";

// The share card: the Soter wordmark, the locked headline and the refusal it exists for.
// Colours are the ledger tokens from globals.css (paper, ink, refuse); next/og cannot read CSS variables.
export const alt = "Soter: names change hands. Your agent notices. A payment guard for AI agents that pay ENS names.";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const PAPER = "#f8f8f8";
const SURFACE = "#eeeeee";
const INK = "#0a0a0a";
const MUTED = "#6a6a6a";
const REFUSE = "#b5321b";
const REFUSE_TINT = "#f6e4df";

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
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ fontSize: 48, fontWeight: 600, letterSpacing: -1 }}>Soter.</div>
          <div style={{ fontSize: 22, color: MUTED }}>A payment guard for AI agents that pay ENS names</div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", fontSize: 92, lineHeight: 1.02, letterSpacing: -3 }}>
          <div>Names change hands.</div>
          <div>Your agent notices.</div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 20,
            background: SURFACE,
            border: `1px solid rgba(10,10,10,0.12)`,
            borderRadius: 8,
            padding: "20px 24px",
            fontSize: 28,
          }}
        >
          <div
            style={{
              display: "flex",
              color: REFUSE,
              background: REFUSE_TINT,
              border: `2px solid ${REFUSE}`,
              borderRadius: 4,
              padding: "6px 12px",
              fontSize: 24,
              fontWeight: 600,
              letterSpacing: 1,
            }}
          >
            REFUSED
          </div>
          <div style={{ display: "flex" }}>alice.eth changed hands 40 seconds ago. Pay the new owner?</div>
        </div>
      </div>
    ),
    size,
  );
}
