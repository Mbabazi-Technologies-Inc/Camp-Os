"use client";

import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/Button";

export function SubmitButton({
  children,
  pendingText,
  className = "",
  variant,
  size,
  "aria-label": ariaLabel,
}: {
  children: React.ReactNode;
  pendingText: string;
  className?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "main";
  size?: "lg" | "md" | "sm";
  "aria-label"?: string;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className={className} variant={variant} size={size} aria-label={ariaLabel}>
      {pending ? pendingText : children}
    </Button>
  );
}
