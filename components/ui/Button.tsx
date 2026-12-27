import { type ButtonHTMLAttributes, forwardRef } from "react";
import Link from "next/link";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "main";
type Size = "lg" | "md" | "sm";

const variantStyles: Record<Variant, string> = {
  // The one yellow button on a screen: the thing to do next.
  main: "bg-accent text-foreground hover:bg-[#f5b81f] active:scale-[0.98] disabled:opacity-60",
  primary:
    "bg-primary text-white hover:bg-primary-hover active:scale-[0.98] disabled:bg-primary/50",
  secondary:
    "bg-surface text-foreground border border-primary/30 hover:bg-surface-muted active:scale-[0.98] disabled:opacity-50",
  ghost: "text-foreground hover:bg-surface-muted active:scale-[0.98] disabled:opacity-50",
  danger:
    "bg-danger text-white hover:bg-danger/90 active:scale-[0.98] disabled:opacity-50",
};

const sizeStyles: Record<Size, string> = {
  lg: "min-h-14 px-7 text-lg",
  md: "h-11 px-5 text-[15px]",
  sm: "h-10 px-4 text-sm",
};

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-all duration-150 disabled:cursor-not-allowed whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "primary", size = "md", className = "", ...props }, ref) => (
    <button
      ref={ref}
      className={`${base} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
      {...props}
    />
  )
);
Button.displayName = "Button";

export function LinkButton({
  href,
  variant = "primary",
  size = "md",
  className = "",
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`${base} ${variantStyles[variant]} ${sizeStyles[size]} ${className}`}
    >
      {children}
    </Link>
  );
}
