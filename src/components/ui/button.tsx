import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "md" | "lg" | "icon";

const base =
  "inline-flex items-center justify-center gap-2 rounded-control font-medium select-none " +
  "transition-colors duration-150 ease-out-soft disabled:pointer-events-none disabled:opacity-50 " +
  "aria-busy:cursor-progress";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent/90 active:bg-accent/85",
  secondary: "bg-surface text-ink border border-line hover:bg-sunken active:bg-sunken",
  ghost: "text-ink hover:bg-sunken active:bg-sunken",
  danger: "bg-surface text-urgent border border-line hover:bg-urgent-soft active:bg-urgent-soft",
};

const sizes: Record<ButtonSize, string> = {
  md: "h-11 px-4 text-body",
  lg: "h-12 px-5 text-base",
  icon: "size-11 shrink-0",
};

export type ButtonStyleOptions = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
};

/** Classes d'un bouton, à réutiliser sur un <Link> (ex. `<Link className={buttonStyles()} />`). */
export function buttonStyles({ variant = "primary", size = "md", fullWidth, className }: ButtonStyleOptions = {}) {
  return cn(base, variants[variant], sizes[size], fullWidth && "w-full", className);
}

export type ButtonProps = ComponentProps<"button"> &
  Omit<ButtonStyleOptions, "className"> & {
    /** Désactive le bouton et l'annonce comme occupé. */
    loading?: boolean;
  };

export function Button({
  variant,
  size,
  fullWidth,
  loading = false,
  className,
  disabled,
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonStyles({ variant, size, fullWidth, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {children}
    </button>
  );
}
