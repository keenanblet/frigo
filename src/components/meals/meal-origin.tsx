"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { MEAL_TYPE_LABELS } from "@/lib/meals/meal-type";
import { formatLongDate, type IsoDate } from "@/lib/dates";
import { formatQuantity, plural } from "@/lib/plural";
import { createClient } from "@/lib/supabase/client";
import { IngredientDate } from "./ingredient-date";

const fetchOrigin = async (foodId: string) => {
  const { data, error } = await createClient()
    .from("prepared_meals")
    .select(
      "prepared_at, meal_type, rule_shelf_life_days, computed_expiry_date, prepared_meal_ingredients!prepared_meal_ingredients_meal_fk(id, food_name, quantity_used, unit, ingredient_expiry_date, ingredient_expiry_source)",
    )
    .eq("food_id", foodId)
    .maybeSingle();
  if (error) throw error;
  return data;
};

type Origin = NonNullable<Awaited<ReturnType<typeof fetchOrigin>>>;

/** Fiche d'un plat : préparation, durée estimée et ingrédients avec leur date d'emballage. */
export function MealOrigin({ foodId, today }: { foodId: string; today: IsoDate }) {
  const [origin, setOrigin] = useState<Origin | "error" | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetchOrigin(foodId).then(
      (data) => !cancelled && setOrigin(data ?? "error"),
      () => !cancelled && setOrigin("error"),
    );
    return () => {
      cancelled = true;
    };
  }, [foodId, attempt]);

  if (origin === "error") {
    return (
      <p role="status" className="flex items-center justify-between gap-3 border-t border-line pt-3 text-body text-ink-muted">
        Ingrédients indisponibles pour le moment.
        <button
          type="button"
          onClick={() => {
            setOrigin(null);
            setAttempt((n) => n + 1);
          }}
          className="inline-flex h-11 shrink-0 items-center font-medium text-ink underline underline-offset-4"
        >
          Réessayer
        </button>
      </p>
    );
  }

  if (!origin) {
    return (
      <div role="status" className="flex flex-col gap-2 border-t border-line pt-4">
        <span className="sr-only">Chargement des ingrédients…</span>
        <Skeleton className="h-4 w-3/5" />
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-4 w-1/2" />
      </div>
    );
  }

  const ingredients = [...origin.prepared_meal_ingredients].sort((a, b) => a.food_name.localeCompare(b.food_name, "fr"));

  return (
    <section aria-label="Préparation" className="flex flex-col gap-3 border-t border-line pt-4">
      <div className="border-l-[3px] border-meal pl-3">
        <p className="text-body">
          Préparé le <span className="font-medium">{formatLongDate(origin.prepared_at)}</span>
        </p>
        {origin.computed_expiry_date && origin.rule_shelf_life_days !== null ? (
          <p className="text-meta text-ink-muted">
            {MEAL_TYPE_LABELS[origin.meal_type]} : {plural(origin.rule_shelf_life_days, "jour")} après préparation, soit{" "}
            {formatLongDate(origin.computed_expiry_date)}. C&apos;est une estimation, pas une garantie.
          </p>
        ) : null}
      </div>
      <div>
        <h3 className="section-title">Ingrédients d&apos;origine</h3>
        <ul className="divide-y divide-line">
          {ingredients.map((item) => (
            <li key={item.id} className="py-2">
              <p className="flex items-baseline gap-2">
                <span className="min-w-0 truncate text-body font-medium">{item.food_name}</span>
                {item.quantity_used !== null ? (
                  <span className="shrink-0 text-meta text-ink-muted tabular">
                    {formatQuantity(item.quantity_used, item.unit)}
                  </span>
                ) : null}
              </p>
              {item.ingredient_expiry_date ? (
                <IngredientDate date={item.ingredient_expiry_date} source={item.ingredient_expiry_source} today={today} />
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
