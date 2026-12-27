/**
 * Where to go after signing in: only ever a page in this app. Anything else
 * ("https://…", "//evil.example", "/\\evil.example") goes to the fallback.
 */
export function safePath(raw: string | null | undefined, fallback = "/dashboard"): string {
  if (!raw || !raw.startsWith("/")) return fallback;
  try {
    const url = new URL(raw, "https://app.invalid");
    return url.origin === "https://app.invalid" ? url.pathname + url.search + url.hash : fallback;
  } catch {
    return fallback;
  }
}
