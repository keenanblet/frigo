import type { StorageLocation } from "@/lib/data/types";

/** Durées en jours, par zone. */
export type ZoneDays = Partial<Record<StorageLocation, number>>;

/** Zone d'une catégorie quand l'aliment lui-même n'est pas connu. */
export function storageOfCategory(slug: string | null): StorageLocation {
  if (slug === "surgeles") return "freezer";
  return slug === "boulangerie" ? "pantry" : "fridge";
}

/**
 * Durées au congélateur par catégorie. `conservation_rules` n'en contient que
 * pour les surgelés (90 j) et les plats : ces repères de qualité, pris en bas des
 * fourchettes USDA et jamais au-dessus de 90 j, comblent le manque. Une règle en
 * base, globale ou du foyer, l'emporte toujours.
 */
export const FREEZER_DAYS: Record<string, number> = {
  surgeles: 90,
  legumes: 90,
  fruits: 90,
  viandes: 60,
  volailles: 60,
  poissons: 60,
  "fruits-de-mer": 60,
  fromages: 60,
  "sauces-condiments": 60,
  charcuterie: 30,
  traiteur: 30,
  boulangerie: 30,
  "produits-laitiers": 30,
};
/** Autres catégories, et plats déjà cuisinés dont on ne connaît pas le type ici (règle « Autre »). */
export const DEFAULT_FREEZER_DAYS = 30;

/** Un produit décongelé se mange au plus tard le lendemain. */
export const THAWED_DAYS = 1;

export type ShelfLifeInput = {
  /** Durées propres à l'aliment : catalogue, ou dernières dates choisies par le foyer. */
  food?: ZoneDays;
  categorySlug: string | null;
  /** Règles de conservation de la catégorie. */
  rules: ZoneDays;
};

export const freezerDays = ({ categorySlug, rules }: Omit<ShelfLifeInput, "food">): number =>
  rules.freezer ?? (categorySlug ? FREEZER_DAYS[categorySlug] : undefined) ?? DEFAULT_FREEZER_DAYS;

/**
 * Durée estimée (« Auto ») d'un aliment qu'on range dans une zone ; `null` si
 * rien ne permet de l'estimer.
 */
export function estimateDays(storage: StorageLocation, { food = {}, categorySlug, rules }: ShelfLifeInput): number | null {
  const own = food[storage];
  if (own !== undefined) return own;
  if (storage === "freezer") return freezerDays({ categorySlug, rules });
  // Un surgelé rangé ailleurs qu'au congélateur décongèle.
  if (categorySlug === "surgeles") return THAWED_DAYS;
  // Sans règle pour les placards, la durée au frigo reste la plus prudente.
  return storage === "fridge"
    ? (rules.fridge ?? rules.pantry ?? null)
    : (rules.pantry ?? food.fridge ?? rules.fridge ?? null);
}
