import { brandIcon } from "@/lib/brand-icon";

export const size = { width: 96, height: 96 };
export const contentType = "image/png";

// Browser tab icon, large enough to stay sharp on any screen.
export default function Icon() {
  return brandIcon(96);
}
