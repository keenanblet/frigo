"use client";

import { useCallback } from "react";
import { useToast } from "@/components/ui/toast";
import { useFoodActions, useFoodReference, useFoods, type Food, type FoodPatch, type StorageLocation } from "@/lib/data";
import { plural } from "@/lib/plural";
import { planMove, revertPatch, type MovePlan } from "@/lib/storage/move";
import { zoneOf } from "@/lib/storage/zones";

export type Move = { food: Food; patch: FoodPatch };

export const BLOCKED_TEXT: Record<Extract<MovePlan, { ok: false }>["reason"], string> = {
  expired: "Date dépassée : le congeler n'y changerait rien.",
  thawed: "Déjà décongelé : ça ne se recongèle pas.",
};

export const MOVE_ADVICE: Record<"freeze" | "thaw", string> = {
  freeze: "Congèle tant que c'est frais. La date est une estimation, pas une garantie.",
  thaw: "Une fois décongelé, ça se mange au plus tard le lendemain et ça ne se recongèle pas.",
};

/** Ce que deviendrait la date d'un aliment dans une autre zone. */
export function usePlanMove(): (food: Food, to: StorageLocation) => MovePlan {
  const { today } = useFoods();
  const { categoryById, shelfLifeOf } = useFoodReference();
  return useCallback(
    (food, to) =>
      planMove(food, to, {
        today,
        categorySlug: (food.category_id && categoryById.get(food.category_id)?.slug) || null,
        rules: shelfLifeOf(food.category_id),
      }),
    [today, categoryById, shelfLifeOf],
  );
}

/** Enregistre des changements de zone déjà relus, avec un seul toast « Annuler ». */
export function useMoveFoods() {
  const { updateFood } = useFoodActions();
  const { toast } = useToast();

  return async function move(moves: Move[], to: StorageLocation): Promise<void> {
    const results = await Promise.all(moves.map(({ food, patch }) => updateFood(food.id, patch)));
    const done = moves.filter((_, i) => results[i].ok);
    const failed = moves.filter((_, i) => !results[i].ok);

    const undo = async (undone: Move[]) => {
      const reverted = await Promise.all(undone.map(({ food, patch }) => updateFood(food.id, revertPatch(food, patch))));
      const left = undone.filter((_, i) => !reverted[i].ok);
      const error = reverted.find((r) => !r.ok);
      if (error && !error.ok) {
        toast({ tone: "error", message: error.error, action: { label: "Réessayer", onAction: () => void undo(left) } });
      }
    };

    if (failed.length) {
      toast({
        tone: "error",
        message:
          failed.length === 1
            ? `Pas déplacé : ${failed[0].food.name}. Vérifie ta connexion.`
            : `${failed.length} aliments pas déplacés. Vérifie ta connexion.`,
        action: { label: "Réessayer", onAction: () => void move(failed, to) },
      });
      return;
    }
    toast({
      message:
        done.length === 1
          ? `Déplacé ${zoneOf(to).at} : ${done[0].food.name}`
          : `${plural(done.length, "aliment déplacé", "aliments déplacés")} ${zoneOf(to).at}`,
      action: { label: "Annuler", onAction: () => void undo(done) },
    });
  };
}
