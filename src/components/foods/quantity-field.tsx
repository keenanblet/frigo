"use client";

import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/cn";
import { FOOD_UNITS } from "@/lib/schemas/food";
import { keepKeyboardOpen } from "./date-chips";
import { stepFor } from "./stepper";

const MAX_QUANTITY = 99_999;
const round2 = (n: number) => Math.round(n * 100) / 100;
const toText = (n: number | null) => (n === null ? "" : String(n).replace(".", ","));

const button =
  "inline-flex size-11 shrink-0 items-center justify-center text-ink transition-colors hover:bg-sunken disabled:pointer-events-none disabled:opacity-35";

export type Quantity = { quantity: number | null; unit: string | null };

/** Quantité facultative : − / + pour compter, ou le nombre écrit directement, et l'unité à côté. */
export function QuantityField({
  quantity,
  unit,
  onChange,
  onEnter,
  className,
}: Quantity & {
  onChange: (value: Quantity) => void;
  /** Touche Entrée dans le nombre. */
  onEnter?: () => void;
  className?: string;
}) {
  /** Texte en cours de frappe (« 1, »), sinon le nombre retenu. */
  const [draft, setDraft] = useState<string | null>(null);
  const step = stepFor(unit);

  const set = (next: number | null) => {
    setDraft(null);
    onChange({ quantity: next, unit });
  };

  return (
    <div role="group" aria-label="Quantité" className={cn("flex items-center gap-2", className)}>
      <span aria-hidden="true" className="mr-auto text-meta font-medium">
        Quantité
      </span>
      <div className="inline-flex h-11 shrink-0 items-center overflow-hidden rounded-control border border-line bg-surface focus-within:border-accent">
        <button
          type="button"
          aria-label="Diminuer"
          disabled={quantity === null}
          onMouseDown={keepKeyboardOpen}
          onClick={() => quantity !== null && set(quantity <= step ? null : round2(quantity - step))}
          className={button}
        >
          <Minus size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <input
          type="text"
          inputMode="decimal"
          aria-label="Nombre"
          placeholder="–"
          autoComplete="off"
          enterKeyHint="done"
          value={draft ?? toText(quantity)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            const text = e.target.value.trim();
            if (!/^(\d{1,5}([.,]\d{0,2})?)?$/.test(text)) return;
            setDraft(text);
            onChange({ quantity: Number(text.replace(",", ".")) || null, unit });
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            setDraft(null);
            if (onEnter) onEnter();
            else e.currentTarget.blur();
          }}
          className="h-full w-12 bg-transparent text-center text-base font-medium tabular placeholder:text-ink-muted focus:outline-none"
        />
        <button
          type="button"
          aria-label="Augmenter"
          disabled={quantity !== null && quantity >= MAX_QUANTITY}
          onMouseDown={keepKeyboardOpen}
          onClick={() => set(Math.min(MAX_QUANTITY, round2((quantity ?? 0) + step)))}
          className={button}
        >
          <Plus size={18} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      <select
        aria-label="Unité"
        value={unit ?? ""}
        onChange={(e) => onChange({ quantity, unit: e.target.value || null })}
        className="h-11 min-w-0 rounded-control border border-line bg-surface px-1.5 text-base focus:border-accent focus:outline-none"
      >
        <option value="">pièce</option>
        {unit && !FOOD_UNITS.some((u) => u === unit) ? <option>{unit}</option> : null}
        {FOOD_UNITS.map((u) => (
          <option key={u}>{u}</option>
        ))}
      </select>
    </div>
  );
}
