import { foodKey } from "@/lib/catalog/normalize";
import type { MealType, StorageLocation } from "@/lib/data/types";
import { addDays, type IsoDate } from "@/lib/dates";

/** Types de plat proposés, dans l'ordre de la liste déroulante. */
export const MEAL_TYPE_LABELS: Record<MealType, string> = {
  other: "Autre, ou pas sûr",
  mixed_dish: "Plat mijoté",
  cooked_meat: "Viande cuite",
  cooked_poultry: "Volaille cuite",
  cooked_fish: "Poisson cuit",
  seafood: "Fruits de mer cuits",
  cooked_vegetables: "Légumes cuits",
  soup: "Soupe",
  cooked_rice: "Riz ou céréales",
  cooked_pasta: "Pâtes",
  egg_dish: "Plat avec des œufs",
  dairy_dessert: "Dessert lacté",
  sauce: "Sauce maison",
};

export const MEAL_TYPES = Object.keys(MEAL_TYPE_LABELS) as MealType[];

/** Un plat se garde au frigo ou au congélateur, jamais dans un placard. */
export type MealStorage = Exclude<StorageLocation, "pantry">;

/**
 * Durées globales de `conservation_rules`, utilisées seulement si les règles du
 * foyer n'ont pas pu être chargées (égalité vérifiée par meal-type.test.ts).
 */
export const DEFAULT_MEAL_DAYS: Record<MealStorage, Record<MealType, number>> = {
  fridge: {
    other: 2,
    mixed_dish: 3,
    cooked_meat: 3,
    cooked_poultry: 2,
    cooked_fish: 2,
    seafood: 1,
    cooked_vegetables: 3,
    soup: 3,
    cooked_rice: 1,
    cooked_pasta: 3,
    egg_dish: 2,
    dairy_dessert: 2,
    sauce: 3,
  },
  freezer: {
    other: 30,
    mixed_dish: 90,
    cooked_meat: 60,
    cooked_poultry: 60,
    cooked_fish: 60,
    seafood: 60,
    cooked_vegetables: 60,
    soup: 90,
    cooked_rice: 30,
    cooked_pasta: 60,
    egg_dish: 30,
    dairy_dessert: 30,
    sauce: 90,
  },
};

/** Règles d'une seule zone. */
export type MealDays = Partial<Record<MealType, number>>;

export const mealDays = (type: MealType, rules: MealDays, storage: MealStorage = "fridge"): number =>
  rules[type] ?? DEFAULT_MEAL_DAYS[storage][type];

/**
 * Date limite estimée : préparation + durée de la règle (28 octobre + 2 jours =
 * 30 octobre). Les dates d'emballage des ingrédients n'entrent pas en compte.
 */
export const estimateExpiry = (
  preparedAt: IsoDate,
  type: MealType,
  rules: MealDays,
  storage: MealStorage = "fridge",
): IsoDate => addDays(preparedAt, mealDays(type, rules, storage));

export const MEAL_DATE_SHORTCUTS = [
  { days: 1, label: "Demain" },
  { days: 2, label: "+2 j" },
  { days: 3, label: "+3 j" },
] as const;

/** Raccourcis de date au congélateur, pour un plat comme pour un aliment. */
export const FREEZER_DATE_SHORTCUTS = [
  { days: 30, label: "+30 j" },
  { days: 60, label: "+60 j" },
  { days: 90, label: "+90 j" },
] as const;

// --- Type déduit ----------------------------------------------------------------

/** Mots reconnus dans le nom du plat ou d'un ingrédient. */
const WORDS: Partial<Record<MealType, readonly string[]>> = {
  seafood: ["crevette", "gambas", "moules", "fruits de mer", "paella", "calamar", "noix de saint jacques", "crabe"],
  cooked_rice: ["riz", "risotto", "paella", "semoule", "couscous", "quinoa", "boulgour", "taboulé"],
  cooked_fish: ["poisson", "saumon", "cabillaud", "thon", "colin", "truite", "maquereau", "sardine", "brandade"],
  cooked_poultry: ["poulet", "dinde", "canard", "volaille", "pintade", "coq au vin"],
  egg_dish: ["œuf", "omelette", "quiche", "tortilla", "frittata", "carbonara", "flan", "mayonnaise", "pain perdu"],
  dairy_dessert: ["panna cotta", "crème dessert", "crème anglaise", "crème brûlée", "tiramisu", "mousse au chocolat"],
  soup: ["soupe", "velouté", "potage", "bouillon", "minestrone"],
  cooked_pasta: ["pâtes", "spaghetti", "tagliatelle", "penne", "macaroni", "lasagne", "nouille", "ravioli", "gnocchi"],
  cooked_meat: ["bœuf", "porc", "veau", "agneau", "steak", "viande", "bolognaise", "hachis parmentier", "saucisse"],
  cooked_vegetables: ["légume", "ratatouille", "purée", "gratin dauphinois", "poêlée"],
  mixed_dish: ["ragoût", "pot au feu", "bourguignon", "blanquette", "tajine", "cassoulet", "chili", "mijoté", "curry"],
  sauce: ["sauce", "béchamel", "pesto"],
};
const HINTS = (Object.entries(WORDS) as [MealType, readonly string[]][]).flatMap(([type, words]) =>
  words.map((word) => ({ type, key: ` ${foodKey(word)} ` })),
);

const typesIn = (text: string): MealType[] => {
  const key = ` ${foodKey(text)} `;
  return HINTS.filter((hint) => key.includes(hint.key)).map((hint) => hint.type);
};

const TYPE_BY_CATEGORY: Record<string, MealType> = {
  viandes: "cooked_meat",
  volailles: "cooked_poultry",
  poissons: "cooked_fish",
  "fruits-de-mer": "seafood",
  oeufs: "egg_dish",
  legumes: "cooked_vegetables",
};
/** Accompagne sans définir le plat. */
const NEUTRAL_CATEGORIES = new Set(["sauces-condiments", "boissons"]);

export type MealIngredient = { name: string; categorySlug: string | null };

/**
 * Type probable d'un plat d'après son nom et ses ingrédients. Entre plusieurs
 * indices, le plus court à conserver l'emporte (soupe au poulet → volaille). Un
 * mélange que le nom n'éclaire pas reste « Autre », la règle prudente par défaut.
 * `rules` : durées au frigo, quelle que soit la zone où ira le plat.
 */
export function guessMealType(name: string, ingredients: readonly MealIngredient[], rules: MealDays): MealType {
  const shortest = (types: MealType[]) =>
    types.reduce((best, type) => (mealDays(type, rules) < mealDays(best, rules) ? type : best));

  const fromName = typesIn(name);
  const perIngredient = ingredients
    .filter((i) => !i.categorySlug || !NEUTRAL_CATEGORIES.has(i.categorySlug))
    .map((i) => {
      const byCategory = i.categorySlug ? TYPE_BY_CATEGORY[i.categorySlug] : undefined;
      if (byCategory) return byCategory;
      const byName = typesIn(i.name);
      return byName.length ? shortest(byName) : null;
    });
  const known = perIngredient.filter((type) => type !== null);

  if (fromName.length) return shortest([...fromName, ...known]);
  if (known.length && known.length === perIngredient.length && new Set(known).size === 1) return known[0];
  return shortest([...known.filter((type) => mealDays(type, rules) <= mealDays("other", rules)), "other"]);
}

// --- Quantité partielle -----------------------------------------------------------

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Réglage « il en reste » : pas, maximum utilisable (il doit rester quelque
 * chose) et valeur de départ, la moitié. `null` sans quantité connue : il n'y a
 * alors rien à soustraire.
 */
export function partialUse(
  quantity: number | null,
  unitStep: number,
): { step: number; max: number; initial: number } | null {
  if (quantity === null) return null;
  const step = quantity >= unitStep * 2 ? unitStep : round2(quantity / 4);
  if (step <= 0) return null;
  const max = round2(quantity - step);
  const half = round2(Math.round(quantity / 2 / step) * step);
  return { step, max, initial: Math.min(max, Math.max(step, half)) };
}
