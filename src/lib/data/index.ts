// Point d'entrée client de la couche de données (voir la documentation en tête de ./foods.tsx).
// Pour le serveur : `getActiveFoods` depuis "@/lib/data/server".
export {
  FoodsProvider,
  useFoods,
  useFoodActions,
  type FoodsContextValue,
  type FoodActions,
  type ConsumeOptions,
  type RestoreOptions,
} from "./foods";
export { FoodReferenceProvider, useFoodReference } from "./food-reference";
export type { FoodCategory, FoodReference } from "./food-reference-types";
export { compareFoods } from "./types";
export { useToday } from "./use-today";
export type {
  Food,
  FoodConsumption,
  FoodEntry,
  FoodPatch,
  FoodPending,
  FoodWithUrgency,
  NewFoodInput,
  MutationResult,
  ExpirySource,
  StorageLocation,
  FoodStatus,
  MealType,
  NewMealInput,
} from "./types";
export type { FoodsStatus } from "./foods-store";
