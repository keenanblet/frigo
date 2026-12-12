"use client";

import { cn } from "@/lib/cn";
import type { StorageLocation } from "@/lib/data";
import { plural } from "@/lib/plural";
import { ZONES } from "@/lib/storage/zones";
import { useRevealSelected } from "@/lib/use-reveal-selected";

/** Sélecteur de zone de « Mon frigo » ; `null` : toutes les zones. */
export function ZoneTabs({
  value,
  counts,
  onSelect,
}: {
  value: StorageLocation | null;
  counts: Record<StorageLocation, number>;
  onSelect: (storage: StorageLocation | null) => void;
}) {
  const row = useRevealSelected<HTMLDivElement>(value);
  const tabs = [
    { id: null, label: "Tout", count: counts.fridge + counts.freezer + counts.pantry },
    ...ZONES.map(({ id, label }) => ({ id, label, count: counts[id] })),
  ];
  return (
    <div
      ref={row}
      role="group"
      aria-label="Filtrer par zone de rangement"
      className="scroll-row flex justify-between gap-2 overflow-x-auto"
    >
      {tabs.map(({ id, label, count }) => {
        const selected = id === value;
        return (
          <button
            key={label}
            type="button"
            aria-pressed={selected}
            aria-label={`${label}, ${plural(count, "aliment")}`}
            onClick={() => onSelect(id)}
            className={cn(
              "inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1 border-b-2 text-meta font-medium -outline-offset-2",
              "transition-colors duration-150 ease-out-soft",
              selected ? "border-accent text-ink" : "border-transparent text-ink-muted hover:text-ink",
            )}
          >
            {label}
            <span className="font-normal tabular">{count}</span>
          </button>
        );
      })}
    </div>
  );
}
