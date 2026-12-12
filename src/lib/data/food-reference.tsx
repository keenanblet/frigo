"use client";

import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { useHousehold } from "@/components/household/household-provider";
import { createClient } from "@/lib/supabase/client";
import type { ZoneDays } from "@/lib/storage/shelf-life";
import { toFoodReference, type FoodCategory, type FoodReference } from "./food-reference-types";

type FoodReferenceValue = {
  categories: FoodCategory[];
  categoryById: ReadonlyMap<string, FoodCategory>;
  categoryBySlug: ReadonlyMap<string, FoodCategory>;
  /** Durées de conservation de la catégorie, en jours par zone ; vide si inconnues. */
  shelfLifeOf: (categoryId: string | null) => ZoneDays;
  /** Durées par zone et par type de plat ; vide tant que les règles ne sont pas chargées. */
  mealShelfLife: FoodReference["mealShelfLife"];
};

const NO_RULES: ZoneDays = {};

const FoodReferenceContext = createContext<FoodReferenceValue | null>(null);

/** Catégories et règles de conservation du foyer actif (montées dans le layout (app)). */
export function FoodReferenceProvider({ initial, children }: { initial: FoodReference | null; children: ReactNode }) {
  const { household } = useHousehold();
  const [reference, setReference] = useState(initial);

  useEffect(() => {
    if (reference) return;
    let cancelled = false;
    const load = () => {
      toFoodReference(createClient(), household.id).then(
        (data) => {
          if (data && !cancelled) setReference(data);
        },
        () => {}, // hors ligne : nouvel essai au retour du réseau
      );
    };
    load();
    window.addEventListener("online", load);
    return () => {
      cancelled = true;
      window.removeEventListener("online", load);
    };
  }, [reference, household.id]);

  const value = useMemo<FoodReferenceValue>(() => {
    const categories = reference?.categories ?? [];
    return {
      categories,
      categoryById: new Map(categories.map((c) => [c.id, c])),
      categoryBySlug: new Map(categories.map((c) => [c.slug, c])),
      shelfLifeOf: (categoryId) => (categoryId ? (reference?.shelfLife[categoryId] ?? NO_RULES) : NO_RULES),
      mealShelfLife: reference?.mealShelfLife ?? {},
    };
  }, [reference]);

  return <FoodReferenceContext value={value}>{children}</FoodReferenceContext>;
}

export function useFoodReference(): FoodReferenceValue {
  const ctx = use(FoodReferenceContext);
  if (!ctx) throw new Error("useFoodReference doit être utilisé sous <FoodReferenceProvider> (layout (app)).");
  return ctx;
}
