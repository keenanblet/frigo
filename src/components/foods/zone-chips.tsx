"use client";

import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/cn";
import type { StorageLocation } from "@/lib/data";
import { ZONES } from "@/lib/storage/zones";
import { useRevealSelected } from "@/lib/use-reveal-selected";
import { keepKeyboardOpen } from "./date-chips";

/** Les zones de rangement sur une ligne, choix unique. */
export function ZoneChips<T extends StorageLocation>({
  value,
  onSelect,
  only,
  label = "Rangement",
  className,
}: {
  /** `null` : rien de choisi. */
  value: T | null;
  onSelect: (storage: T) => void;
  /** Zones proposées (toutes par défaut). */
  only?: readonly T[];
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
      {ZONES.filter((zone) => !only || only.some((id) => id === zone.id)).map(({ id, label: text, icon: Icon }) => (
        <Chip key={id} selected={id === value} onClick={() => onSelect(id as T)}>
          <Icon size={16} strokeWidth={1.75} aria-hidden="true" className="max-[359px]:hidden" />
          {text}
        </Chip>
      ))}
    </div>
  );
}
