"use client";

import { Minus, Plus } from "lucide-react";
import { formatQuantity } from "@/lib/plural";

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Pas adapté à l'unité : 1 pièce, 50 g / ml, 0,25 kg / L. */
export function stepFor(unit: string | null): number {
  if (unit === "g" || unit === "ml") return 50;
  if (unit === "kg" || unit === "L") return 0.25;
  if (unit === "cl") return 5;
  return 1;
}

const button =
  "inline-flex size-11 items-center justify-center rounded-control text-ink transition-colors hover:bg-sunken disabled:opacity-35 disabled:pointer-events-none";

/** Quantité facultative : `null` = non renseignée (affichée « – »). */
export function Stepper({
  value,
  unit,
  onChange,
  label,
  max,
  step = stepFor(unit),
  allowNull = false,
}: {
  value: number | null;
  unit: string | null;
  onChange: (value: number | null) => void;
  label: string;
  max?: number;
  step?: number;
  allowNull?: boolean;
}) {
  const atMin = value === null || (value <= step && !allowNull);
  const atMax = value !== null && max !== undefined && value >= max;

  return (
    <div role="group" aria-label={label} className="inline-flex h-11 items-center rounded-control border border-line bg-surface">
      <button
        type="button"
        aria-label="Diminuer"
        disabled={atMin}
        className={button}
        onClick={() => value !== null && onChange(value <= step ? null : round2(value - step))}
      >
        <Minus size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
      <output aria-live="polite" className="min-w-14 px-1 text-center text-body font-medium tabular">
        {value === null ? <span className="text-ink-muted">–</span> : formatQuantity(value, unit)}
      </output>
      <button
        type="button"
        aria-label="Augmenter"
        disabled={atMax}
        className={button}
        onClick={() => {
          const next = round2((value ?? 0) + step);
          onChange(max === undefined ? next : Math.min(max, next));
        }}
      >
        <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
