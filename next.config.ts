import type { NextConfig } from "next";

const exfat = process.env.EXFAT_DRIVE === "1";

const nextConfig: NextConfig = {
  // Lets the e2e rename check build a second copy (NEXT_PUBLIC_PRODUCT_NAME is
  // baked in at build time) without overwriting the main .next build.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Dev-only: allow the dev server's internal requests when the app is opened
  // from a phone on the LAN or through a forwarded port in a cloud dev
  // environment (GitHub Codespaces, Gitpod). Without these, Next warns about
  // the cross-origin request and will eventually block it.
  allowedDevOrigins: [
    "*.app.github.dev",
    "*.githubpreview.dev",
    "*.gitpod.io",
    "*.gitpod.dev",
  ],
  // EXFAT_DRIVE=1 is set by .claude/launch.json when the project sits on an
  // exFAT drive. macOS writes "._" sidecar files beside everything in .next
  // there: Turbopack's dev cache fails to reopen with them, and the image
  // optimizer serves them instead of the photos.
  experimental: {
    // A parent handbook PDF can be up to 4 MB (lib/pdf-import.ts); the default is 1 MB.
    serverActions: { bodySizeLimit: "4.5mb" },
    turbopackFileSystemCacheForDev: !exfat,
  },
  images: {
    unoptimized: exfat,
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // No other website may show the app inside its own page.
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ];
  },
};

export default nextConfig;
