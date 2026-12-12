import type { StorageLocation } from "@/lib/data/types";
import { estimateDays, storageOfCategory, THAWED_DAYS, type ZoneDays } from "@/lib/storage/shelf-life";
import { foodKey } from "./normalize";
import { guessFood, type FoodSuggestion } from "./suggest";

const FROZEN_NAME = /\b(?:sur|con)gelee?\b/;
const CANNED_NAME = /\b(?:conserve|en boite)\b/;
const CANNED_DAYS = 365;

export type InferInput = {
  name: string;
  /** Aliment reconnu dans la saisie (suggestion acceptée ou déduite). */
  food: FoodSuggestion | null;
  categorySlug: string | null;
  /** Catégorie choisie à la main : « Surgelés » l'emporte alors sur l'aliment reconnu. */
  categoryChosen?: boolean;
};

export type Inference = {
  storage: StorageLocation;
  /** Durée estimée dans une zone, `null` si inconnue. */
  daysIn: (storage: StorageLocation, rules: ZoneDays) => number | null;
};

/** Où se range un aliment, et combien de temps il s'y garde, d'après son nom et sa catégorie. */
export function inferFood({ name, food, categorySlug, categoryChosen = false }: InferInput): Inference {
  // L'historique du foyer ne connaît pas toutes les zones : le catalogue complète.
  const known = food?.source === "catalog" ? food : guessFood(food?.name ?? name, []);
  const key = foodKey(name);
  const frozen = FROZEN_NAME.test(key) || (categoryChosen && categorySlug === "surgeles");
  const canned = CANNED_NAME.test(key);
  const days: ZoneDays = { ...(canned ? { pantry: CANNED_DAYS } : {}), ...known?.days, ...food?.days };

  const storage = frozen
    ? "freezer"
    : canned
      ? "pantry"
      : (food?.storage ?? known?.storage ?? storageOfCategory(categorySlug));

  return {
    storage,
    daysIn: (zone, rules) =>
      // « Haricots verts surgelés » au frigo : ils décongèlent, la durée du frais ne vaut plus.
      frozen && zone !== "freezer" ? THAWED_DAYS : estimateDays(zone, { food: days, categorySlug, rules }),
  };
}
