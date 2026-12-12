"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type InputProps = ComponentProps<"input"> & {
  label?: ReactNode;
  /** Aide affichée sous le champ. */
  hint?: ReactNode;
  /** Message d'erreur (ex. `errors.name?.message` de React Hook Form). */
  error?: ReactNode;
  /** Masque visuellement le libellé (reste lu par les lecteurs d'écran). */
  hideLabel?: boolean;
  containerClassName?: string;
};

/**
 * Champ texte (16 px minimum : pas de zoom automatique sur iOS).
 * Compatible React Hook Form : `<Input label="Nom" {...register("name")} error={errors.name?.message} />`
 * (React 19 : `ref` est une prop ordinaire).
 */
export function Input({
  label,
  hint,
  error,
  hideLabel,
  id,
  className,
  containerClassName,
  ...props
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [props["aria-describedby"], hintId, errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div className={cn("flex flex-col gap-1.5", containerClassName)}>
      {label ? (
        <label htmlFor={inputId} className={cn("text-meta font-medium text-ink", hideLabel && "sr-only")}>
          {label}
        </label>
      ) : null}
      <input
        id={inputId}
        className={cn(
          "h-11 w-full rounded-control border bg-sunken px-3 text-base text-ink",
          "placeholder:text-ink-muted transition-colors duration-150 ease-out-soft",
          "focus:bg-surface focus:outline-none focus-visible:outline-none",
          error ? "border-urgent focus:border-urgent" : "border-transparent focus:border-accent",
          "disabled:opacity-50",
          className,
        )}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        {...props}
      />
      {hint && !error ? (
        <p id={hintId} className="text-meta text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-meta text-urgent">
          {error}
        </p>
      ) : null}
    </div>
  );
}
