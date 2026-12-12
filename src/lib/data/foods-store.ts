import { normalizeFood, type Food, type FoodEntry, type FoodPending } from "./types";

/**
 * Store externe des aliments actifs d'un foyer (normalisé par id), consommé via
 * useSyncExternalStore. `dispatch` est synchrone : les mutations peuvent lire
 * l'état courant (instantané pour rollback) sans attendre un rendu.
 */

export type FoodsStatus = "loading" | "ready" | "error";

export type FoodsState = {
  entries: Readonly<Record<string, FoodEntry>>;
  status: FoodsStatus;
  /** Dernière erreur de chargement (message utilisateur). */
  error: string | null;
};

export type FoodsAction =
  | { type: "load_start" }
  | { type: "load_success"; rows: Food[] }
  | { type: "load_error"; error: string }
  /** Ligne serveur (écho Realtime, ou réponse d'une mutation si `confirm`). */
  | { type: "server_upsert"; row: Food; confirm?: boolean }
  | { type: "server_delete"; id: string }
  | { type: "optimistic_insert"; entries: FoodEntry[] }
  | { type: "optimistic_patch"; id: string; patch: Partial<Food>; pending: FoodPending }
  /** Rollback : remet l'instantané (ou retire l'entrée si `snapshot` est null). */
  | { type: "rollback"; id: string; snapshot: FoodEntry | null };

function time(iso: string) {
  const t = Date.parse(iso);
  return Number.isNaN(t) ? 0 : t;
}

function without(entries: Readonly<Record<string, FoodEntry>>, id: string) {
  if (!(id in entries)) return entries;
  const next = { ...entries };
  delete next[id];
  return next;
}

export function foodsReducer(state: FoodsState, action: FoodsAction): FoodsState {
  switch (action.type) {
    case "load_start":
      // On garde les données affichées pendant un rechargement.
      return state.status === "ready" ? state : { ...state, status: "loading", error: null };

    case "load_error":
      return { ...state, status: state.status === "ready" ? "ready" : "error", error: action.error };

    case "load_success": {
      const entries: Record<string, FoodEntry> = {};
      for (const raw of action.rows) {
        const row = normalizeFood(raw);
        const local = state.entries[row.id];
        // Une mutation locale en vol prime sur l'instantané serveur.
        entries[row.id] = local?.pending === "update" || local?.pending === "delete" ? local : row;
      }
      for (const local of Object.values(state.entries)) {
        // Insertion pas encore confirmée : on la conserve.
        if (local.pending === "insert" && !entries[local.id]) entries[local.id] = local;
      }
      return { entries, status: "ready", error: null };
    }

    case "server_upsert": {
      const row = normalizeFood(action.row);
      const current = state.entries[row.id];
      if (row.status !== "active") {
        // Écho tardif d'une consommation déjà annulée : l'entrée restaurée l'emporte.
        const restored =
          !action.confirm && current && (current.pending === "insert" || time(row.updated_at) < time(current.updated_at));
        return restored ? state : { ...state, entries: without(state.entries, row.id) };
      }
      if (action.confirm) return { ...state, entries: { ...state.entries, [row.id]: row } };
      if (current?.pending === "update") return state; // la réponse de la mutation réconciliera
      if (current?.pending === "delete") {
        return { ...state, entries: { ...state.entries, [row.id]: { ...row, pending: "delete" } } };
      }
      if (current && !current.pending && time(row.updated_at) < time(current.updated_at)) return state;
      return { ...state, entries: { ...state.entries, [row.id]: row } };
    }

    case "server_delete":
      return { ...state, entries: without(state.entries, action.id) };

    case "optimistic_insert": {
      const entries = { ...state.entries };
      for (const e of action.entries) entries[e.id] = e;
      return { ...state, entries };
    }

    case "optimistic_patch": {
      const current = state.entries[action.id];
      if (!current) return state;
      return {
        ...state,
        entries: { ...state.entries, [action.id]: { ...current, ...action.patch, pending: action.pending } },
      };
    }

    case "rollback":
      return action.snapshot
        ? { ...state, entries: { ...state.entries, [action.id]: action.snapshot } }
        : { ...state, entries: without(state.entries, action.id) };
  }
}

export class FoodsStore {
  private state: FoodsState;
  private readonly listeners = new Set<() => void>();

  constructor(initialRows: Food[] | null) {
    this.state = initialRows
      ? foodsReducer({ entries: {}, status: "loading", error: null }, { type: "load_success", rows: initialRows })
      : { entries: {}, status: "loading", error: null };
  }

  getState = (): FoodsState => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  dispatch = (action: FoodsAction) => {
    const next = foodsReducer(this.state, action);
    if (next === this.state) return;
    this.state = next;
    this.listeners.forEach((l) => l());
  };
}
