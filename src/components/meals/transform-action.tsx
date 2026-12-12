"use client";

import { useId, useLayoutEffect, useState } from "react";
import { ChefHat } from "lucide-react";
import { useFridgeSelection } from "@/components/fridge/fridge-selection";
import { Button } from "@/components/ui/button";
import type { FoodWithUrgency } from "@/lib/data";
import { MealSheet } from "./meal-sheet";

const MIN_INGREDIENTS = 2;
/** Limite de la RPC `create_prepared_meal`. */
const MAX_INGREDIENTS = 50;

/** « Transformer en plat », dans la barre de sélection de « Mon frigo ». */
export function TransformAction() {
  const { selected, clear } = useFridgeSelection();
  const hintId = useId();
  // Copie figée : les ingrédients quittent la sélection dès que le plat est créé.
  const [ingredients, setIngredients] = useState<FoodWithUrgency[] | null>(null);

  // Changement d'onglet : la page est conservée masquée, la feuille doit se fermer.
  useLayoutEffect(() => () => setIngredients(null), []);

  const hint =
    selected.length < MIN_INGREDIENTS
      ? "Sélectionne au moins 2 aliments pour en faire un plat."
      : selected.length > MAX_INGREDIENTS
        ? "50 ingrédients au maximum par plat."
        : null;

  return (
    <div className="flex flex-col gap-1">
      <Button
        fullWidth
        disabled={hint !== null}
        aria-describedby={hint ? hintId : undefined}
        aria-haspopup="dialog"
        onClick={() => setIngredients(selected)}
      >
        <ChefHat size={20} strokeWidth={1.75} aria-hidden="true" />
        Transformer en plat
      </Button>
      {hint ? (
        <p id={hintId} className="text-center text-meta text-ink-muted">
          {hint}
        </p>
      ) : null}
      <MealSheet ingredients={ingredients} onClose={() => setIngredients(null)} onCreated={clear} />
    </div>
  );
}
