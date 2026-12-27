import { ImageResponse } from "next/og";
import { brand } from "@/lib/brand";
import { logoDataUri } from "@/lib/logo";

export const alt = `${brand.name}: ${brand.tagline}`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// The picture shown when someone shares a link to the app.
export default function LinkPreview() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          gap: 56,
          padding: "0 88px",
          background: brand.colors.background,
          color: brand.colors.primary,
        }}
      >
        <img alt="" src={logoDataUri()} width={300} height={300} />
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ fontSize: 104, letterSpacing: "-0.04em" }}>{brand.name}</div>
          <div style={{ fontSize: 42, marginTop: 16 }}>{brand.tagline}</div>
        </div>
      </div>
    ),
    size
  );
}
