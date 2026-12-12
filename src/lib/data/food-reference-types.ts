import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import type { MealDays } from "@/lib/meals/meal-type";
import type { ZoneDays } from "@/lib/storage/shelf-life";
import type { StorageLocation } from "./types";

export type FoodCategory = { id: string; slug: string; name: string };

/** Données de référence du foyer, sérialisables (serveur → client). */
export type FoodReference = {
  /** Triées par `sort_order`. */
  categories: FoodCategory[];
  /** Durées de conservation par id de catégorie et par zone ; la règle du foyer prime sur la globale. */
  shelfLife: Record<string, ZoneDays>;
  /** Durées après préparation, par zone et par type de plat ; même priorité au foyer. */
  mealShelfLife: Partial<Record<StorageLocation, MealDays>>;
};

/** Lecture commune au serveur (première image) et au client (reprise sur erreur). */
export async function toFoodReference(
  supabase: SupabaseClient<Database>,
  householdId: string,
): Promise<FoodReference | null> {
  // L'utilisateur peut appartenir à plusieurs foyers : la RLS seule ne suffit pas à filtrer.
  const scope = `household_id.is.null,household_id.eq.${householdId}`;
  const [categories, rules] = await Promise.all([
    supabase.from("food_categories").select("id, slug, name").or(scope).order("sort_order").order("name"),
    supabase
      .from("conservation_rules")
      .select("category_id, meal_type, household_id, storage, shelf_life_days")
      .or(scope),
  ]);
  if (categories.error || rules.error) return null;

  const shelfLife: FoodReference["shelfLife"] = {};
  const mealShelfLife: FoodReference["mealShelfLife"] = {};
  // Jamais d'une zone à l'autre : une durée au congélateur serait dangereuse au frigo.
  for (const rule of [...rules.data].sort((a, b) => Number(Boolean(a.household_id)) - Number(Boolean(b.household_id)))) {
    if (rule.category_id) (shelfLife[rule.category_id] ??= {})[rule.storage] = rule.shelf_life_days;
    if (rule.meal_type) (mealShelfLife[rule.storage] ??= {})[rule.meal_type] = rule.shelf_life_days;
  }
  return { categories: categories.data, shelfLife, mealShelfLife };
}
