"use client";

import { createContext, use } from "react";
import type { FoodWithUrgency } from "@/lib/data";

export type FridgeSelection = {
  /** Aliments sélectionnés, encore en stock, triés par date limite. */
  selected: FoodWithUrgency[];
  /** Vide la sélection et quitte le mode sélection. À appeler une fois l'action faite. */
  clear: () => void;
};

export const FridgeSelectionContext = createContext<FridgeSelection | null>(null);

/**
 * Sélection en cours dans « Mon frigo », pour un composant passé à
 * `<FridgeView selectionActions={…} />`.
 */
export function useFridgeSelection(): FridgeSelection {
  const ctx = use(FridgeSelectionContext);
  if (!ctx) throw new Error("useFridgeSelection doit être utilisé dans `selectionActions` de <FridgeView>.");
  return ctx;
}
