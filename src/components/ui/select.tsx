"use client";

import { useId, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";

export type SelectProps = ComponentProps<"select"> & {
  label: string;
  /** Aide affichée sous le champ. */
  hint?: ReactNode;
};

/** Liste déroulante native, aux mêmes proportions que <Input>. */
export function Select({ label, hint, className, ...props }: SelectProps) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-meta font-medium">
        {label}
      </label>
      <select
        id={id}
        aria-describedby={hint ? `${id}-hint` : undefined}
        className={cn(
          "h-11 w-full rounded-control border border-transparent bg-sunken px-3 text-base text-ink",
          "focus:border-accent focus:bg-surface focus:outline-none",
          className,
        )}
        {...props}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-meta text-ink-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
