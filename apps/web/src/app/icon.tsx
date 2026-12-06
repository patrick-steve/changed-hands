import { ImageResponse } from "next/og";

// The tab icon: an ink tile with the Soter initial, in the ledger's sharp radius.
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0a0a0a",
          color: "#f8f8f8",
          borderRadius: 6,
          fontSize: 24,
          fontWeight: 600,
          lineHeight: 1,
        }}
      >
        S
      </div>
    ),
    size,
  );
}
