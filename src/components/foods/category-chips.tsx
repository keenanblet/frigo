"use client";

import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/cn";
import type { FoodCategory } from "@/lib/data";
import { useRevealSelected } from "@/lib/use-reveal-selected";
import { keepKeyboardOpen } from "./date-chips";

/** Catégories sur une ligne défilante, choix unique. */
export function CategoryChips({
  categories,
  value,
  onSelect,
  allLabel,
  label = "Catégorie",
  className,
}: {
  categories: FoodCategory[];
  value: string | null;
  onSelect: (id: string | null) => void;
  /** Ajoute une première puce qui vaut `null` (« Tout »). */
  allLabel?: string;
  label?: string;
  className?: string;
}) {
  const row = useRevealSelected<HTMLDivElement>(value);

  return (
    <div
      ref={row}
      role="group"
      aria-label={label}
      onMouseDown={keepKeyboardOpen}
      className={cn("scroll-row flex items-center gap-2 overflow-x-auto py-1", className)}
    >
      {allLabel ? (
        <Chip selected={value === null} onClick={() => onSelect(null)}>
          {allLabel}
        </Chip>
      ) : null}
      {categories.map((c) => (
        <Chip key={c.id} selected={c.id === value} onClick={() => onSelect(c.id)}>
          {c.name}
        </Chip>
      ))}
    </div>
  );
}
