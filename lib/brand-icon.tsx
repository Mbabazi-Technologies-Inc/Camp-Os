import { ImageResponse } from "next/og";
import { logoDataUri } from "./logo";

// The app icon as a PNG, generated at build time from lib/logo.ts, so new
// colours update every icon.
export function brandIcon(size: number, { maskable = false } = {}) {
  return new ImageResponse(
    (
      // eslint-disable-next-line @next/next/no-img-element
      <img alt="" src={logoDataUri({ maskable })} width={size} height={size} />
    ),
    { width: size, height: size }
  );
}
