"use client";

/**
 * Couche de données « aliments » du foyer actif (client).
 * ============================================================================
 *
 * Montage (déjà fait dans `src/app/(app)/layout.tsx`) :
 *
 *   <HouseholdProvider value={current}>
 *     <FoodsProvider initialFoods={rowsFromServer}>…</FoodsProvider>
 *   </HouseholdProvider>
 *
 * Lecture — `useFoods()` :
 *
 *   const { foods, byId, counts, status, error, today, timezone, soonThreshold } = useFoods();
 *
 *   - `foods: FoodWithUrgency[]` aliments ACTIFS (status = 'active') du foyer,
 *     triés par date limite puis par nom. Chaque entrée = ligne `foods` +
 *     `daysLeft` (négatif si dépassé) + `urgency` ('expired' | 'today' | 'soon' |
 *     'ok', cf. `urgencyOf` de lib/dates, seuil = household_settings.soon_threshold_days)
 *     + `pending?: 'insert' | 'update' | 'delete'` pendant une mutation optimiste
 *     (les entrées en suppression sont déjà masquées de `foods`).
 *   - `byId: ReadonlyMap<string, FoodWithUrgency>`
 *   - `counts: Record<Urgency, number>`
 *   - `status: 'loading' | 'ready' | 'error'`, `error: string | null` (message FR)
 *   - `today` (YYYY-MM-DD dans le fuseau du foyer, recalculé à minuit), `timezone`,
 *     `soonThreshold`.
 *
 * Écriture — exposée aussi par `useFoods()` ; `useFoodActions()` ne renvoie que
 * les mutations (références stables : un composant qui n'affiche pas la liste
 * ne se re-rend pas à chaque changement d'aliment) :
 *
 *   addFoods(items: NewFoodInput[])                        → MutationResult<Food[]>
 *       Insertion en bloc, UUID générés côté client (`item.id` facultatif),
 *       apparition immédiate (pending 'insert'), rollback complet si échec.
 *       Rejouable : un id déjà enregistré (réponse perdue en route) est ignoré.
 *   updateFood(id, patch: FoodPatch)                       → MutationResult<Food>
 *       Colonnes autorisées : name, category_id, quantity, unit, expiry_date,
 *       expiry_source, storage, notes. Une date « estimated_rule » modifiée passe
 *       en « manual » (comme le trigger SQL), sauf si le patch demande explicitement
 *       « estimated_rule » (changement de zone, nouvelle estimation).
 *   consumeFood(id, { quantity? })                         → MutationResult<FoodConsumption>
 *   discardFood(id, { quantity? })                         → MutationResult<FoodConsumption>
 *       RPC `consume_food` (action 'consumed' | 'discarded'), totale ou partielle :
 *       retrait optimiste (ou décrément de quantité), historisé côté serveur.
 *   createMeal(meal: NewMealInput)                         → MutationResult<Food | null>
 *       RPC `create_prepared_meal` : crée le plat et retire ses ingrédients en une
 *       transaction. Pas d'optimisme (le formulaire affiche l'attente) ; rejouable
 *       avec le même `meal.id`. `data` = ligne du plat, `null` si elle n'a pas pu
 *       être relue (le plat existe et la liste se recharge).
 *   deleteFood(id)                                         → MutationResult<null>
 *       Suppression définitive (erreur de saisie, aucune trace dans l'historique).
 *   reload()                                               → Promise<void>
 *
 *   Aucune mutation ne lève d'exception : tester `result.ok`, sinon afficher
 *   `result.error` (message utilisateur) — typiquement via useToast().
 *
 *   restoreFood(foodId, { consumptionId?, snapshot? })     → MutationResult<Food>
 *       RPC `restore_food` (migration 20261212000300) : annule une consommation
 *       totale ou partielle (« Annuler », « Remettre en stock ») et efface sa
 *       ligne d'historique. `consumptionId` = `id` renvoyé par consumeFood /
 *       discardFood ; `snapshot` (la ligne avant consommation) la fait réapparaître
 *       sans attendre le serveur. Refusé pour un aliment 'used_in_meal'.
 *
 * Temps réel : un canal Supabase Realtime par foyer (`postgres_changes` sur
 * `foods`, filtre household_id). Rechargement complet à chaque (ré)abonnement,
 * au retour au premier plan et au retour du réseau (Realtime ne rejoue pas les
 * événements manqués). Les DELETE ne portent que l'id : on retire l'entrée si
 * elle est connue. En cas de conflit, la version au `updated_at` le plus récent
 * l'emporte ; une mutation locale en vol prime sur les échos.
 */

import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useHousehold } from "@/components/household/household-provider";
import { daysLeft, isIsoDate, urgencyOf, type IsoDate, type Urgency } from "@/lib/dates";
import { toUserMessage } from "@/lib/errors";
import { createClient } from "@/lib/supabase/client";
import { uuid } from "@/lib/uuid";
import { FoodsStore, type FoodsStatus } from "./foods-store";
import { useToday } from "./use-today";
import {
  compareFoods,
  FOOD_COLUMNS,
  normalizeFood,
  type Food,
  type FoodConsumption,
  type FoodEntry,
  type FoodPatch,
  type FoodWithUrgency,
  type MutationResult,
  type NewFoodInput,
  type NewMealInput,
} from "./types";

export type FoodsContextValue = {
  foods: FoodWithUrgency[];
  byId: ReadonlyMap<string, FoodWithUrgency>;
  counts: Record<Urgency, number>;
  status: FoodsStatus;
  error: string | null;
  today: IsoDate;
  timezone: string;
  soonThreshold: number;
};

export type ConsumeOptions = {
  /** Quantité consommée ; absente ou ≥ quantité restante = aliment entièrement retiré. */
  quantity?: number;
};

export type RestoreOptions = {
  /** Consommation à annuler (`id` renvoyé par consumeFood / discardFood). */
  consumptionId?: string;
  /** Ligne avant consommation, réaffichée immédiatement. */
  snapshot?: Food;
};

export type FoodActions = {
  reload: () => Promise<void>;
  addFoods: (items: NewFoodInput[]) => Promise<MutationResult<Food[]>>;
  updateFood: (id: string, patch: FoodPatch) => Promise<MutationResult<Food>>;
  consumeFood: (id: string, options?: ConsumeOptions) => Promise<MutationResult<FoodConsumption>>;
  discardFood: (id: string, options?: ConsumeOptions) => Promise<MutationResult<FoodConsumption>>;
  restoreFood: (id: string, options?: RestoreOptions) => Promise<MutationResult<Food>>;
  createMeal: (meal: NewMealInput) => Promise<MutationResult<Food | null>>;
  deleteFood: (id: string) => Promise<MutationResult<null>>;
};

const FoodsContext = createContext<FoodsContextValue | null>(null);
const FoodActionsContext = createContext<FoodActions | null>(null);

const RELOAD_THROTTLE_MS = 3000;
const UNIQUE_VIOLATION = "23505";
const PATCHABLE_KEYS = [
  "name",
  "category_id",
  "quantity",
  "unit",
  "expiry_date",
  "expiry_source",
  "storage",
  "notes",
] as const satisfies readonly (keyof FoodPatch)[];

const round2 = (n: number) => Math.round(n * 100) / 100;

function validateNewFood(item: NewFoodInput): string | null {
  const name = item.name.trim();
  if (name.length < 1 || name.length > 120) return "Le nom doit faire entre 1 et 120 caractères.";
  if (!isIsoDate(item.expiry_date)) return "Date limite invalide.";
  if (item.quantity != null && !(item.quantity > 0)) return "La quantité doit être positive.";
  if (item.unit != null && item.unit.length > 20) return "Unité trop longue (20 caractères au maximum).";
  if (item.notes != null && item.notes.length > 500) return "Note trop longue (500 caractères au maximum).";
  return null;
}

function validatePatch(patch: FoodPatch): string | null {
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (name.length < 1 || name.length > 120) return "Le nom doit faire entre 1 et 120 caractères.";
  }
  if (patch.expiry_date !== undefined && !isIsoDate(patch.expiry_date)) return "Date limite invalide.";
  if (patch.quantity != null && !(patch.quantity > 0)) return "La quantité doit être positive.";
  return null;
}

export function FoodsProvider({
  initialFoods = null,
  children,
}: {
  /** Première image rendue côté serveur (`getActiveFoods`) ; `null` = chargement client. */
  initialFoods?: Food[] | null;
  children: ReactNode;
}) {
  const { household, user, settings, timezone } = useHousehold();
  const householdId = household.id;
  const userId = user.id;
  const soonThreshold = settings.soonThresholdDays;

  const [store] = useState(() => new FoodsStore(initialFoods));
  const state = useSyncExternalStore(store.subscribe, store.getState, store.getState);
  const today = useToday(timezone);

  // --- Chargement --------------------------------------------------------------
  const loadSeq = useRef(0);
  const lastReloadAt = useRef(0);

  const reload = useCallback(async () => {
    const seq = ++loadSeq.current;
    lastReloadAt.current = Date.now();
    store.dispatch({ type: "load_start" });
    try {
      const { data, error } = await createClient()
        .from("foods")
        .select(FOOD_COLUMNS)
        .eq("household_id", householdId)
        .eq("status", "active")
        .order("expiry_date", { ascending: true });
      if (seq !== loadSeq.current) return; // une requête plus récente est partie
      if (error) store.dispatch({ type: "load_error", error: toUserMessage(error, "Impossible de charger le frigo.") });
      else store.dispatch({ type: "load_success", rows: data });
    } catch (e) {
      if (seq === loadSeq.current) {
        store.dispatch({ type: "load_error", error: toUserMessage(e, "Impossible de charger le frigo.") });
      }
    }
  }, [store, householdId]);

  // --- Temps réel + reprise ------------------------------------------------------
  useEffect(() => {
    const supabase = createClient();
    const onUpsert = (row: Food) => {
      if (row.household_id === householdId) store.dispatch({ type: "server_upsert", row });
    };
    const channel = supabase
      .channel(`household:${householdId}:foods`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "foods", filter: `household_id=eq.${householdId}` },
        (payload) => onUpsert(payload.new as Food),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "foods", filter: `household_id=eq.${householdId}` },
        (payload) => onUpsert(payload.new as Food),
      )
      // Un DELETE ne porte que l'id : filtré sur household_id, il n'arriverait jamais.
      // Les id des autres foyers, inconnus du store, sont ignorés.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "foods" }, (payload) => {
        const id = (payload.old as Partial<Food>).id;
        if (id && store.getState().entries[id]) store.dispatch({ type: "server_delete", id });
      })
      .subscribe((status) => {
        // Premier abonnement et chaque reconnexion : on rattrape les événements manqués.
        if (status === "SUBSCRIBED") void reload();
      });

    const resync = () => {
      if (Date.now() - lastReloadAt.current < RELOAD_THROTTLE_MS) return;
      void reload();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") resync();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", resync);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", resync);
      void supabase.removeChannel(channel);
    };
  }, [store, householdId, reload]);

  // --- Mutations ---------------------------------------------------------------
  const actions = useMemo<FoodActions>(() => {
    const getEntry = (id: string): FoodEntry | null => store.getState().entries[id] ?? null;

    const addFoods: FoodActions["addFoods"] = async (items) => {
      if (items.length === 0) return { ok: true, data: [] };
      for (const item of items) {
        const invalid = validateNewFood(item);
        if (invalid) return { ok: false, error: invalid };
      }
      const now = new Date().toISOString();
      const rows: Food[] = items.map((item) => ({
        id: item.id ?? uuid(),
        household_id: householdId,
        category_id: item.category_id ?? null,
        name: item.name.trim(),
        quantity: item.quantity ?? null,
        unit: item.unit?.trim() || null,
        expiry_date: item.expiry_date,
        expiry_source: item.expiry_source ?? "package_dlc",
        storage: item.storage ?? "fridge",
        kind: "item",
        status: "active",
        notes: item.notes?.trim() || null,
        added_by: userId,
        closed_at: null,
        created_at: now,
        updated_at: now,
      }));

      store.dispatch({ type: "optimistic_insert", entries: rows.map((r) => ({ ...r, pending: "insert" })) });

      try {
        const { data, error } = await createClient()
          .from("foods")
          .upsert(
            rows.map((r) => ({
              id: r.id,
              household_id: r.household_id,
              category_id: r.category_id,
              name: r.name,
              quantity: r.quantity,
              unit: r.unit,
              expiry_date: r.expiry_date,
              expiry_source: r.expiry_source,
              storage: r.storage,
              notes: r.notes,
            })),
            // Nouvel essai après une réponse perdue : les lignes déjà là sont ignorées.
            { onConflict: "id", ignoreDuplicates: true },
          )
          .select(FOOD_COLUMNS);
        if (error) throw error;
        data.forEach((row) => store.dispatch({ type: "server_upsert", row, confirm: true }));
        if (data.length < rows.length) {
          const inserted = new Set(data.map((row) => row.id));
          rows.forEach((r) => {
            if (!inserted.has(r.id)) store.dispatch({ type: "rollback", id: r.id, snapshot: null });
          });
          void reload();
        }
        return { ok: true, data: data.map(normalizeFood) };
      } catch (e) {
        rows.forEach((r) => store.dispatch({ type: "rollback", id: r.id, snapshot: null }));
        return { ok: false, error: toUserMessage(e, "Impossible d'enregistrer. Vérifie ta connexion.") };
      }
    };

    const updateFood: FoodActions["updateFood"] = async (id, rawPatch) => {
      const snapshot = getEntry(id);
      if (!snapshot || snapshot.pending === "delete") return { ok: false, error: "Cet aliment n'existe plus." };
      const invalid = validatePatch(rawPatch);
      if (invalid) return { ok: false, error: invalid };

      const patch: FoodPatch = {};
      for (const key of PATCHABLE_KEYS) {
        if (rawPatch[key] !== undefined) Object.assign(patch, { [key]: rawPatch[key] });
      }
      if (patch.name !== undefined) patch.name = patch.name.trim();
      if (Object.keys(patch).length === 0) return { ok: true, data: snapshot };

      const optimistic: Partial<Food> = { ...patch };
      if (
        patch.expiry_date !== undefined &&
        patch.expiry_date !== snapshot.expiry_date &&
        patch.expiry_source === undefined &&
        snapshot.expiry_source === "estimated_rule"
      ) {
        optimistic.expiry_source = "manual"; // miroir du trigger foods_before_update
      }
      store.dispatch({ type: "optimistic_patch", id, patch: optimistic, pending: "update" });

      const save = (values: FoodPatch) =>
        createClient()
          .from("foods")
          .update(values)
          .eq("id", id)
          .eq("household_id", householdId)
          .select(FOOD_COLUMNS)
          .single();
      // Le trigger foods_before_update fait passer en « manual » toute date estimée qui
      // change. Remplacer une estimation par une autre demande donc de passer par
      // « manual » d'abord : sinon la nouvelle date passerait pour un choix de l'utilisateur.
      const reestimated =
        patch.expiry_source === "estimated_rule" &&
        snapshot.expiry_source === "estimated_rule" &&
        patch.expiry_date !== undefined &&
        patch.expiry_date !== snapshot.expiry_date;

      try {
        if (reestimated) {
          const { error } = await save({ expiry_source: "manual" });
          if (error) throw error;
        }
        const { data, error } = await save(patch);
        if (error) {
          if (reestimated) await save({ expiry_source: "estimated_rule" });
          throw error;
        }
        store.dispatch({ type: "server_upsert", row: data, confirm: true });
        return { ok: true, data: normalizeFood(data) };
      } catch (e) {
        store.dispatch({ type: "rollback", id, snapshot });
        return { ok: false, error: toUserMessage(e, "Impossible d'enregistrer la modification.") };
      }
    };

    const closeFood = async (
      id: string,
      action: "consumed" | "discarded",
      options: ConsumeOptions = {},
    ): Promise<MutationResult<FoodConsumption>> => {
      const snapshot = getEntry(id);
      if (!snapshot || snapshot.pending === "delete") return { ok: false, error: "Cet aliment a déjà été retiré." };
      const { quantity } = options;
      if (quantity !== undefined && !(quantity > 0)) return { ok: false, error: "Quantité invalide." };

      const full = quantity === undefined || snapshot.quantity === null || quantity >= snapshot.quantity;
      if (full) {
        store.dispatch({ type: "optimistic_patch", id, patch: {}, pending: "delete" });
      } else {
        store.dispatch({
          type: "optimistic_patch",
          id,
          patch: { quantity: round2((snapshot.quantity ?? 0) - quantity) },
          pending: "update",
        });
      }

      try {
        const supabase = createClient();
        const { data, error } = await supabase.rpc("consume_food", {
          p_food_id: id,
          p_action: action,
          ...(quantity !== undefined ? { p_quantity: quantity } : {}),
        });
        if (error) throw error;

        if (full) {
          store.dispatch({ type: "server_delete", id });
        } else {
          const { data: row } = await supabase.from("foods").select(FOOD_COLUMNS).eq("id", id).maybeSingle();
          if (row) store.dispatch({ type: "server_upsert", row, confirm: true });
          else store.dispatch({ type: "server_delete", id });
        }
        return { ok: true, data };
      } catch (e) {
        store.dispatch({ type: "rollback", id, snapshot });
        return { ok: false, error: toUserMessage(e, "Action impossible. Vérifie ta connexion.") };
      }
    };

    const restoreFood: FoodActions["restoreFood"] = async (id, { consumptionId, snapshot } = {}) => {
      // Consommation partielle : l'aliment est encore affiché, la réponse corrigera la quantité.
      const optimistic = snapshot && !getEntry(id);
      if (optimistic) {
        store.dispatch({ type: "optimistic_insert", entries: [{ ...snapshot, pending: "insert" }] });
      }
      try {
        const { data, error } = await createClient().rpc("restore_food", {
          p_food_id: id,
          ...(consumptionId ? { p_consumption_id: consumptionId } : {}),
        });
        if (error) throw error;
        store.dispatch({ type: "server_upsert", row: data, confirm: true });
        return { ok: true, data: normalizeFood(data) };
      } catch (e) {
        if (optimistic) store.dispatch({ type: "rollback", id, snapshot: null });
        return { ok: false, error: toUserMessage(e, "Annulation impossible. Vérifie ta connexion.") };
      }
    };

    const createMeal: FoodActions["createMeal"] = async (meal) => {
      try {
        const supabase = createClient();
        const { error } = await supabase.rpc("create_prepared_meal", {
          p_household_id: householdId,
          p_name: meal.name.trim(),
          p_meal_type: meal.mealType,
          p_ingredients: meal.ingredients.map(({ food, quantity }) => ({
            food_id: food.id,
            ...(quantity !== undefined ? { quantity } : {}),
          })),
          p_prepared_at: meal.preparedAt,
          p_storage: meal.storage,
          p_meal_id: meal.id,
          ...(meal.expiryDate ? { p_expiry_date: meal.expiryDate } : {}),
        });
        // Id déjà pris : un essai précédent avait abouti, seule sa réponse s'est perdue.
        if (error && error.code !== UNIQUE_VIOLATION) throw error;
      } catch (e) {
        void reload(); // l'échec peut ne concerner que la réponse
        return { ok: false, error: toUserMessage(e, "Impossible de créer le plat. Vérifie ta connexion.") };
      }

      const ids = [meal.id, ...meal.ingredients.map(({ food }) => food.id)];
      const { data } = await createClient().from("foods").select(FOOD_COLUMNS).eq("household_id", householdId).in("id", ids);
      if (!data) {
        void reload();
        return { ok: true, data: null };
      }
      // Les ingrédients entièrement utilisés ne sont plus actifs : le store les retire.
      data.forEach((row) => store.dispatch({ type: "server_upsert", row, confirm: true }));
      const row = data.find((r) => r.id === meal.id);
      return { ok: true, data: row ? normalizeFood(row) : null };
    };

    const deleteFood: FoodActions["deleteFood"] = async (id) => {
      const snapshot = getEntry(id);
      if (!snapshot || snapshot.pending === "delete") return { ok: false, error: "Cet aliment n'existe plus." };
      store.dispatch({ type: "optimistic_patch", id, patch: {}, pending: "delete" });
      try {
        const { data, error } = await createClient()
          .from("foods")
          .delete()
          .eq("id", id)
          .eq("household_id", householdId)
          .select("id");
        if (error) throw error;
        if (data.length === 0) throw new Error("permission denied");
        store.dispatch({ type: "server_delete", id });
        return { ok: true, data: null };
      } catch (e) {
        store.dispatch({ type: "rollback", id, snapshot });
        return { ok: false, error: toUserMessage(e, "Suppression impossible.") };
      }
    };

    return {
      reload,
      addFoods,
      updateFood,
      consumeFood: (id, options) => closeFood(id, "consumed", options),
      discardFood: (id, options) => closeFood(id, "discarded", options),
      restoreFood,
      createMeal,
      deleteFood,
    };
  }, [store, householdId, userId, reload]);

  // --- Vue dérivée (urgence) ------------------------------------------------------
  const value = useMemo<FoodsContextValue>(() => {
    const counts: Record<Urgency, number> = { expired: 0, today: 0, soon: 0, ok: 0 };
    const foods: FoodWithUrgency[] = [];
    for (const entry of Object.values(state.entries)) {
      if (entry.pending === "delete") continue;
      const days = daysLeft(entry.expiry_date, today);
      const urgency = urgencyOf(days, soonThreshold);
      counts[urgency] += 1;
      foods.push({ ...entry, daysLeft: days, urgency });
    }
    foods.sort(compareFoods);
    return {
      foods,
      byId: new Map(foods.map((f) => [f.id, f])),
      counts,
      status: state.status,
      error: state.error,
      today,
      timezone,
      soonThreshold,
    };
  }, [state, today, timezone, soonThreshold]);

  return (
    <FoodActionsContext value={actions}>
      <FoodsContext value={value}>{children}</FoodsContext>
    </FoodActionsContext>
  );
}

/** Aliments actifs du foyer + urgence + état de chargement + mutations. */
export function useFoods(): FoodsContextValue & FoodActions {
  const ctx = use(FoodsContext);
  const actions = use(FoodActionsContext);
  if (!ctx || !actions) throw new Error("useFoods doit être utilisé sous <FoodsProvider> (layout (app)).");
  return { ...ctx, ...actions };
}

/** Mutations optimistes (références stables). */
export function useFoodActions(): FoodActions {
  const ctx = use(FoodActionsContext);
  if (!ctx) throw new Error("useFoodActions doit être utilisé sous <FoodsProvider> (layout (app)).");
  return ctx;
}
