"use client";

import type { MouseEvent } from "react";
import { CalendarDays } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/cn";
import { useRevealSelected } from "@/lib/use-reveal-selected";
import { DATE_SHORTCUTS, formatExpiry, isIsoDate, shortcutDate, type IsoDate } from "@/lib/dates";

/**
 * Empêche un bouton de prendre le focus au toucher : le champ texte le garde et
 * le clavier mobile reste ouvert. Le champ date natif, lui, en a besoin.
 */
export function keepKeyboardOpen(event: MouseEvent) {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
}

export type DateShortcut = { days: number; label: string };
export type DateProposal = { label: string; date: IsoDate };

export type DateChipsProps = {
  /** Date retenue. */
  value: IsoDate;
  today: IsoDate;
  /** `exact` : date choisie dans le calendrier (donc lue sur l'emballage). */
  onSelect: (date: IsoDate, exact: boolean) => void;
  /** Puce de tête (« Auto ») et son état. */
  proposal?: DateProposal | null;
  proposalSelected?: boolean;
  onSelectProposal?: () => void;
  label?: string;
  shortcuts?: readonly DateShortcut[];
  /** Première date proposée par le calendrier. */
  min?: IsoDate;
  className?: string;
};

/** Raccourcis de date sur une ligne défilante, terminés par le calendrier natif. */
export function DateChips({
  value,
  today,
  onSelect,
  proposal,
  proposalSelected = false,
  onSelectProposal,
  label = "Date limite",
  shortcuts = DATE_SHORTCUTS,
  min,
  className,
}: DateChipsProps) {
  const custom = !proposalSelected && !shortcuts.some((s) => shortcutDate(today, s.days) === value);

  const row = useRevealSelected<HTMLDivElement>(`${value}|${proposalSelected}`);

  return (
    <div
      ref={row}
      role="group"
      aria-label={label}
      onMouseDown={keepKeyboardOpen}
      className={cn("scroll-row flex items-center gap-2 overflow-x-auto py-1", className)}
    >
      {proposal ? (
        <Chip selected={proposalSelected} onClick={onSelectProposal}>
          {proposal.label} · {formatExpiry(proposal.date, today)}
        </Chip>
      ) : null}
      {shortcuts.map(({ days, label: text }) => {
        const date = shortcutDate(today, days);
        return (
          <Chip key={days} selected={!proposalSelected && date === value} onClick={() => onSelect(date, false)}>
            {text}
          </Chip>
        );
      })}
      <DatePicker
        value={value}
        min={min}
        active={custom}
        text={custom ? formatExpiry(value, today) : "Choisir"}
        label={label}
        onSelect={(date) => onSelect(date, true)}
      />
    </div>
  );
}

/** Puce qui ouvre le calendrier natif du téléphone. */
export function DatePicker({
  value,
  min,
  active,
  text,
  label,
  onSelect,
}: {
  value: IsoDate;
  min?: IsoDate;
  active: boolean;
  text: string;
  label: string;
  onSelect: (date: IsoDate) => void;
}) {
  return (
    <span
      data-active={active || undefined}
      className={cn(
        "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-meta font-medium tabular",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
        active ? "bg-accent text-on-accent" : "bg-sunken text-ink",
      )}
    >
      <CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" />
      <span aria-hidden="true">{text}</span>
      <input
        type="date"
        aria-label={`${label} : choisir dans le calendrier`}
        value={value}
        min={min}
        onChange={(e) => {
          if (isIsoDate(e.target.value)) onSelect(e.target.value);
        }}
        onClick={(e) => {
          try {
            e.currentTarget.showPicker();
          } catch {
            // Non pris en charge : le navigateur ouvre son sélecteur lui-même.
          }
        }}
        className="absolute inset-x-0 -inset-y-1 w-full cursor-pointer appearance-none text-base opacity-0"
      />
    </span>
  );
}
