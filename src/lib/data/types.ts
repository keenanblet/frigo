import type { Database } from "@/lib/database.types";
import type { IsoDate, Urgency } from "@/lib/dates";
import type { MealStorage } from "@/lib/meals/meal-type";

type Enums = Database["public"]["Enums"];

/** Ligne `foods` telle que renvoyée par PostgREST / Realtime. */
export type Food = Database["public"]["Tables"]["foods"]["Row"];
export type FoodConsumption = Database["public"]["Tables"]["food_consumptions"]["Row"];
export type ExpirySource = Enums["expiry_source"];
export type StorageLocation = Enums["storage_location"];
export type FoodStatus = Enums["food_status"];
export type MealType = Enums["prepared_meal_type"];

/** Mutation optimiste en cours sur une entrée du store. */
export type FoodPending = "insert" | "update" | "delete";

export type FoodEntry = Food & { pending?: FoodPending };

/** Aliment actif enrichi de l'urgence, calculée dans le fuseau du foyer. */
export type FoodWithUrgency = FoodEntry & {
  /** Jours restants (négatif si la date est dépassée). */
  daysLeft: number;
  urgency: Urgency;
};

/** Saisie d'un nouvel aliment (`addFoods`). L'id est généré côté client s'il manque. */
export type NewFoodInput = {
  id?: string;
  name: string;
  expiry_date: IsoDate;
  category_id?: string | null;
  quantity?: number | null;
  unit?: string | null;
  expiry_source?: ExpirySource;
  storage?: StorageLocation;
  notes?: string | null;
};

/** Plat à créer à partir d'aliments en stock (`createMeal`). */
export type NewMealInput = {
  /** Id de la future ligne `foods`, stable d'un essai à l'autre : un renvoi ne crée pas de doublon. */
  id: string;
  name: string;
  mealType: MealType;
  storage: MealStorage;
  preparedAt: IsoDate;
  /** Date choisie par l'utilisateur ; `null` : calculée par la règle de conservation. */
  expiryDate: IsoDate | null;
  /** `quantity` : partie utilisée, le reste ne bouge pas. Absente : tout est utilisé. */
  ingredients: { food: Food; quantity?: number }[];
};

/** Colonnes modifiables d'un aliment (GRANT UPDATE de la migration). */
export type FoodPatch = Partial<
  Pick<Food, "name" | "category_id" | "quantity" | "unit" | "expiry_date" | "expiry_source" | "storage" | "notes">
>;

/** Tri commun à toutes les listes : date limite puis nom. */
export function compareFoods(a: Pick<Food, "expiry_date" | "name">, b: Pick<Food, "expiry_date" | "name">): number {
  return a.expiry_date.localeCompare(b.expiry_date) || a.name.localeCompare(b.name, "fr", { sensitivity: "base" });
}

export type MutationResult<T> = { ok: true; data: T } | { ok: false; error: string };

/** Colonnes lues (toutes : la ligne sert telle quelle dans le store). */
export const FOOD_COLUMNS =
  "id, household_id, category_id, name, quantity, unit, expiry_date, expiry_source, storage, kind, status, notes, added_by, closed_at, created_at, updated_at" as const;

/** numeric Postgres → number (Realtime peut le transmettre en chaîne). */
export function normalizeFood(row: Food): Food {
  const q = row.quantity as unknown;
  return {
    ...row,
    quantity: q === null || q === undefined || q === "" ? null : Number(q),
  };
}
