import { createClient } from "@/lib/supabase/server";
import { toFoodReference, type FoodReference } from "./food-reference-types";
import { FOOD_COLUMNS, normalizeFood, type Food } from "./types";

/**
 * Aliments actifs d'un foyer, triés par date limite (index partiel
 * `foods_active_by_expiry_idx`). Sert de première image au FoodsProvider ;
 * renvoie `null` en cas d'erreur (le client recharge alors lui-même).
 * À appeler sous un <Suspense> (lit les cookies).
 */
export async function getActiveFoods(householdId: string): Promise<Food[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("foods")
    .select(FOOD_COLUMNS)
    .eq("household_id", householdId)
    .eq("status", "active")
    .order("expiry_date", { ascending: true });
  if (error) return null;
  return data.map(normalizeFood);
}

/**
 * Catégories et durées de conservation visibles par le foyer (globales + les
 * siennes). `null` en cas d'erreur : le FoodReferenceProvider recharge alors
 * côté client.
 */
export async function getFoodReference(householdId: string): Promise<FoodReference | null> {
  return toFoodReference(await createClient(), householdId);
}
