"use client";

import { createContext, use, useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { useToast } from "@/components/ui/toast";
import {
  compareFoods,
  useFoods,
  useFoodActions,
  type FoodConsumption,
  type FoodWithUrgency,
  type MutationResult,
} from "@/lib/data";
import { FoodDetailSheet } from "./food-detail-sheet";

/**
 * Gestes communs à toutes les listes d'aliments (monté dans le layout (app)) :
 * consommer, jeter, annuler, ouvrir le détail.
 *
 * L'appel serveur part dès le tap, jamais à la fin de l'animation ni du toast :
 * fermer l'app pendant les 5 s ne perd rien. « Annuler » appelle `restoreFood`.
 */

type CloseAction = "consumed" | "discarded";
export type DetailMode = "view" | "edit";

export type FoodInteractions = {
  /** Retire du stock, en un seul toast « Annuler ». `quantity` : une partie seulement. */
  consume: (foods: FoodWithUrgency[], quantity?: number) => void;
  discard: (foods: FoodWithUrgency[], quantity?: number) => void;
  openDetail: (id: string, mode?: DetailMode) => void;
};

type LeavingFood = { food: FoodWithUrgency; action: CloseAction };
type Closing = { food: FoodWithUrgency; result: Promise<MutationResult<FoodConsumption>> };
type Batch = { action: CloseAction; closings: Closing[]; until: number };

/** Remplissage et barré (150 ms) puis repli (220 ms), cf. FoodCard. */
const LEAVE_MS = 380;
const UNDO_MS = 5000;

const VERBS: Record<CloseAction, { one: string; many: string }> = {
  consumed: { one: "Consommé", many: "aliments consommés" },
  discarded: { one: "Jeté", many: "aliments jetés" },
};

const InteractionsContext = createContext<FoodInteractions | null>(null);
const LeavingContext = createContext<ReadonlyMap<string, LeavingFood>>(new Map());

export function FoodInteractionsProvider({ children }: { children: ReactNode }) {
  const { byId } = useFoods();
  const { consumeFood, discardFood, restoreFood } = useFoodActions();
  const { toast } = useToast();
  const pathname = usePathname();
  const [leaving, setLeaving] = useState<ReadonlyMap<string, LeavingFood>>(() => new Map());
  // Lié à l'écran d'origine : changer d'onglet ferme la feuille.
  const [detail, setDetail] = useState<{ id: string; mode: DetailMode; pathname: string } | null>(null);
  const batch = useRef<Batch | null>(null);

  const forget = useCallback((ids: string[]) => {
    setLeaving((current) => {
      const next = new Map(current);
      ids.forEach((id) => next.delete(id));
      return next;
    });
  }, []);

  const undo = useCallback(
    async (closings: Closing[]) => {
      forget(closings.map((c) => c.food.id));
      const failed: Closing[] = [];
      let error = "";
      await Promise.all(
        closings.map(async (closing) => {
          const closed = await closing.result;
          if (!closed.ok) return; // l'aliment n'a jamais quitté le frigo
          const restored = await restoreFood(closing.food.id, {
            consumptionId: closed.data.id,
            snapshot: closing.food,
          });
          if (!restored.ok) {
            failed.push(closing);
            error = restored.error;
          }
        }),
      );
      if (failed.length) {
        toast({ tone: "error", message: error, action: { label: "Réessayer", onAction: () => void undoRef.current(failed) } });
      }
    },
    [forget, restoreFood, toast],
  );
  const undoRef = useRef(undo);

  const close = useCallback(
    (action: CloseAction, foods: FoodWithUrgency[], quantity?: number) => {
      if (foods.length === 0) return;
      const partial = quantity !== undefined;
      const mutate = action === "consumed" ? consumeFood : discardFood;

      if (!partial && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setLeaving((current) => {
          const next = new Map(current);
          foods.forEach((food) => next.set(food.id, { food, action }));
          return next;
        });
        setTimeout(() => forget(foods.map((f) => f.id)), LEAVE_MS);
      }
      navigator.vibrate?.(10);

      const closings = foods.map((food) => ({ food, result: mutate(food.id, partial ? { quantity } : {}) }));

      // Plusieurs coches rapprochées : un seul toast, une seule annulation.
      const now = Date.now();
      const previous = batch.current;
      const merged = previous && previous.action === action && now < previous.until ? previous.closings : [];
      const all = [...merged, ...closings];
      batch.current = { action, closings: all, until: now + UNDO_MS };

      toast({
        message: all.length === 1 ? `${VERBS[action].one} : ${all[0].food.name}` : `${all.length} ${VERBS[action].many}`,
        duration: UNDO_MS,
        action: {
          label: "Annuler",
          onAction: () => {
            batch.current = null;
            void undo(all);
          },
        },
      });

      void Promise.all(closings.map((c) => c.result)).then((results) => {
        const failed = foods.filter((_, i) => !results[i].ok);
        const error = results.find((r) => !r.ok);
        if (!failed.length || !error || error.ok) return;
        forget(failed.map((f) => f.id));
        batch.current = null;
        toast({
          tone: "error",
          message: error.error,
          action: { label: "Réessayer", onAction: () => closeRef.current(action, failed, quantity) },
        });
      });
    },
    [consumeFood, discardFood, forget, toast, undo],
  );
  const closeRef = useRef(close);

  const interactions = useMemo<FoodInteractions>(
    () => ({
      consume: (foods, quantity) => close("consumed", foods, quantity),
      discard: (foods, quantity) => close("discarded", foods, quantity),
      openDetail: (id, mode = "view") => setDetail({ id, mode, pathname }),
    }),
    [close, pathname],
  );

  const food = detail && detail.pathname === pathname ? (byId.get(detail.id) ?? null) : null;

  return (
    <InteractionsContext value={interactions}>
      <LeavingContext value={leaving}>{children}</LeavingContext>
      <FoodDetailSheet food={food} mode={detail?.mode ?? "view"} onClose={() => setDetail(null)} interactions={interactions} />
    </InteractionsContext>
  );
}

export function useFoodInteractions(): FoodInteractions {
  const ctx = use(InteractionsContext);
  if (!ctx) throw new Error("useFoodInteractions doit être utilisé sous <FoodInteractionsProvider> (layout (app)).");
  return ctx;
}

export function useLeavingFoods(): ReadonlyMap<string, LeavingFood> {
  return use(LeavingContext);
}

/** Aliments à afficher : ceux en stock et ceux dont la carte est en train de se replier. */
export function useVisibleFoods(): FoodWithUrgency[] {
  const { foods, byId } = useFoods();
  const leaving = useLeavingFoods();
  return useMemo(() => {
    const ghosts = [...leaving.values()].filter(({ food }) => !byId.has(food.id)).map(({ food }) => food);
    return ghosts.length ? [...foods, ...ghosts].sort(compareFoods) : foods;
  }, [foods, byId, leaving]);
}
