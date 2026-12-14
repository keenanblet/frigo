"use client";

import type { MouseEvent } from "react";
import { CalendarDays } from "lucide-react";
import { Chip } from "@/components/ui/chip";
import { cn } from "@/lib/cn";
import { formatExpiry, formatPickedDate, isIsoDate, NO_DATE, type IsoDate } from "@/lib/dates";

/**
 * Empêche un bouton de prendre le focus au toucher : le champ texte le garde et
 * le clavier mobile reste ouvert. Le champ date natif, lui, en a besoin.
 */
export function keepKeyboardOpen(event: MouseEvent) {
  if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
}

export type DateProposal = { label: string; date: IsoDate };

export type DateChipsProps = {
  /** Date retenue, `NO_DATE` pour « sans date », `null` si rien n'est encore choisi. */
  value: IsoDate | null;
  today: IsoDate;
  /** `exact` : date choisie dans le calendrier (donc lue sur l'emballage). */
  onSelect: (date: IsoDate, exact: boolean) => void;
  /** Date estimée : présélectionnée, ou proposée en puce quand on s'en est écarté. */
  proposal?: DateProposal | null;
  proposalSelected?: boolean;
  onSelectProposal?: () => void;
  /** Propose « Sans date ». */
  allowNone?: boolean;
  label?: string;
  /** Première date proposée par le calendrier. */
  min?: IsoDate;
  className?: string;
};

/** Le calendrier, en un tap et avec la date écrite en entier ; « Sans date » à côté. */
export function DateChips({
  value,
  today,
  onSelect,
  proposal,
  proposalSelected = false,
  onSelectProposal,
  allowNone = false,
  label = "Date limite",
  min,
  className,
}: DateChipsProps) {
  const none = value === NO_DATE;
  const picked = value !== null && !none;

  return (
    <div
      role="group"
      aria-label={label}
      onMouseDown={keepKeyboardOpen}
      className={cn("flex flex-wrap items-center gap-2 py-1", className)}
    >
      <DatePicker
        value={picked ? value : null}
        min={min}
        active={picked}
        text={picked ? formatPickedDate(value, today) : "Choisir une date"}
        label={label}
        onSelect={(date) => onSelect(date, true)}
        className="h-11 flex-1 justify-center whitespace-nowrap"
      />
      {allowNone ? (
        <Chip selected={none} onClick={() => onSelect(NO_DATE, false)} className="h-11 before:inset-y-0">
          Sans date
        </Chip>
      ) : null}
      {proposal && !proposalSelected ? (
        <Chip onClick={onSelectProposal} className="h-11 before:inset-y-0">
          {proposal.label} · {formatExpiry(proposal.date, today)}
        </Chip>
      ) : null}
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
  className,
}: {
  value: IsoDate | null;
  min?: IsoDate;
  active: boolean;
  text: string;
  label: string;
  onSelect: (date: IsoDate) => void;
  className?: string;
}) {
  return (
    <span
      data-active={active || undefined}
      className={cn(
        "relative inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-meta font-medium tabular",
        "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent",
        active ? "bg-accent text-on-accent" : "bg-sunken text-ink",
        className,
      )}
    >
      <CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" />
      <span aria-hidden="true">{text}</span>
      <input
        type="date"
        aria-label={`${label} : choisir dans le calendrier`}
        value={value ?? ""}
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
