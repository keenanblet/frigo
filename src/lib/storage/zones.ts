import { Refrigerator, ShelvingUnit, Snowflake, type LucideIcon } from "lucide-react";
import type { StorageLocation } from "@/lib/data/types";

export type Zone = {
  id: StorageLocation;
  label: string;
  /** Complément de lieu : « au frigo », « dans les placards ». */
  at: string;
  icon: LucideIcon;
  /** Valeur lisible dans l'URL (`/ajouter?zone=congelateur`). */
  slug: string;
};

/** Les trois zones de rangement, dans l'ordre d'affichage. */
export const ZONES: readonly Zone[] = [
  { id: "fridge", label: "Frigo", at: "au frigo", icon: Refrigerator, slug: "frigo" },
  { id: "freezer", label: "Congélateur", at: "au congélateur", icon: Snowflake, slug: "congelateur" },
  { id: "pantry", label: "Placards", at: "dans les placards", icon: ShelvingUnit, slug: "placards" },
];

const BY_ID = new Map(ZONES.map((zone) => [zone.id, zone]));

export const zoneOf = (storage: StorageLocation): Zone => BY_ID.get(storage) ?? ZONES[0];

export const zoneFromSlug = (slug: string | null): StorageLocation | null =>
  ZONES.find((zone) => zone.slug === slug)?.id ?? null;

export const addToZoneHref = (storage: StorageLocation): string => `/ajouter?zone=${zoneOf(storage).slug}`;
