import { brand } from "./brand";

// The logo: a tent beside a flowing stream. Used for the browser tab, home
// screen and link previews, not inside the app. Drawn on a 100-unit square.
const mark = `
  <path d="M50 18 L19 66 H81 Z" fill="${brand.colors.onPrimary}" stroke="${brand.colors.onPrimary}" stroke-width="7" stroke-linejoin="round"/>
  <path d="M50 40 L37.4 71 H62.6 Z" fill="${brand.colors.primary}"/>
  <path d="M16 82 C27 74 38 74 50 82 S73 90 84 82" fill="none" stroke="${brand.colors.accent}" stroke-width="8" stroke-linecap="round"/>`;

/** `maskable` fills the corners and keeps the drawing inside the circle Android may cut. */
export function logoSvg({ maskable = false } = {}): string {
  const drawing = maskable ? `<g transform="translate(14 13) scale(0.72)">${mark}</g>` : mark;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="${maskable ? 0 : 22}" fill="${brand.colors.primary}"/>${drawing}</svg>`;
}

export const logoDataUri = (options?: { maskable?: boolean }) =>
  `data:image/svg+xml;base64,${Buffer.from(logoSvg(options)).toString("base64")}`;
