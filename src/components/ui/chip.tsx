import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import {
  DEFAULT_SOON_THRESHOLD,
  isUndated,
  longDaysLabel,
  shortDaysLabel,
  urgencyOf,
  type Urgency,
} from "@/lib/dates";

export type ChipProps = ComponentProps<"button"> & {
  /** État sélectionné (exposé via aria-pressed). */
  selected?: boolean;
};

/**
 * Puce sélectionnable (raccourcis de date, filtres de catégorie).
 * 36 px visibles, zone tactile étendue à 44 px.
 */
export function Chip({ selected = false, className, type = "button", children, ...props }: ChipProps) {
  return (
    <button
      type={type}
      aria-pressed={selected}
      className={cn(
        "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-meta font-medium tabular",
        "transition-colors duration-150 ease-out-soft before:absolute before:inset-x-0 before:-inset-y-1 before:content-['']",
        "disabled:pointer-events-none disabled:opacity-50",
        selected
          ? "border-accent bg-accent text-on-accent"
          : "border-transparent bg-sunken text-ink hover:border-line",
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

const urgencyStyles: Record<Urgency, string> = {
  expired: "bg-urgent-soft text-urgent",
  today: "bg-urgent-soft text-urgent",
  soon: "bg-soon-soft text-soon",
  ok: "bg-fresh-soft text-fresh",
};

export type DateChipProps = {
  /** Jours restants (négatif si la date est dépassée), cf. `daysLeft()`. */
  days: number;
  /** Seuil « bientôt » du foyer (3 par défaut). */
  soonThreshold?: number;
  className?: string;
};

/**
 * Pastille de jours restants : « Périmé », « Auj. », « Demain », « 2 j ».
 * Couleur selon l'urgence, mais le texte suffit à lui seul ; un libellé long
 * (« Plus que 2 jours ») est fourni aux lecteurs d'écran. Rien pour un aliment sans date.
 */
export function DateChip({ days, soonThreshold = DEFAULT_SOON_THRESHOLD, className }: DateChipProps) {
  if (isUndated(days)) return null;
  const urgency = urgencyOf(days, soonThreshold);
  return (
    <span
      data-urgency={urgency}
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-full px-2 text-meta font-medium tabular whitespace-nowrap",
        urgencyStyles[urgency],
        className,
      )}
    >
      <span aria-hidden="true">{shortDaysLabel(days)}</span>
      <span className="sr-only">{longDaysLabel(days, soonThreshold)}</span>
    </span>
  );
}
