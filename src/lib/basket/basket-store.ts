import { z } from "zod";
import type { StorageLocation } from "@/lib/data/types";
import { isIsoDate } from "@/lib/dates";
import { storageOfCategory } from "@/lib/storage/shelf-life";

/**
 * Panier de l'ajout en série, conservé dans localStorage par foyer : il survit à
 * la fermeture de l'app, au verrouillage et au rechargement, jusqu'à « Ranger ».
 */

const basketItemSchema = z.object({
  /** Futur `foods.id` : « Ranger » peut être rejoué sans créer de doublon. */
  id: z.uuid(),
  name: z.string().trim().min(1).max(120),
  categoryId: z.uuid().nullable(),
  expiryDate: z.string().refine(isIsoDate),
  expirySource: z.enum(["package_dlc", "estimated_rule", "manual"]),
  quantity: z.number().positive().nullable(),
  unit: z.string().max(20).nullable(),
  /** Absente des paniers enregistrés avant les zones : voir `basketStorage`. */
  storage: z.enum(["fridge", "freezer", "pantry"]).optional().catch(undefined),
});

export type BasketItem = z.infer<typeof basketItemSchema>;

/** Zone d'une ligne du panier ; sans zone enregistrée, celle de sa catégorie. */
export const basketStorage = (item: BasketItem, categorySlug: string | null): StorageLocation =>
  item.storage ?? storageOfCategory(categorySlug);

/** Panier relu depuis localStorage : une ligne illisible ne fait pas perdre le reste. */
export function parseBasket(raw: string): BasketItem[] {
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) return [];
  return data.flatMap((item) => {
    const parsed = basketItemSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

const EMPTY: readonly BasketItem[] = [];

export class BasketStore {
  private items: readonly BasketItem[] | null = null;
  private draft = "";
  private readonly listeners = new Set<() => void>();
  private readonly key: string;

  constructor(householdId: string) {
    this.key = `frigo:basket:${householdId}`;
  }

  getSnapshot = (): readonly BasketItem[] => (this.items ??= this.read());

  getServerSnapshot = (): readonly BasketItem[] => EMPTY;

  subscribe = (listener: () => void) => {
    if (this.listeners.size === 0) window.addEventListener("storage", this.onStorage);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) window.removeEventListener("storage", this.onStorage);
    };
  };

  /** Texte en cours de saisie (non persisté) ; un autre écran peut le préremplir. */
  getDraft = (): string => this.draft;

  setDraft(text: string) {
    if (text === this.draft) return;
    this.draft = text;
    this.emit();
  }

  /** Le plus récent en tête. */
  add(item: BasketItem, index = 0) {
    const items = this.getSnapshot().filter((i) => i.id !== item.id);
    this.write([...items.slice(0, index), item, ...items.slice(index)]);
  }

  update(id: string, patch: Partial<Omit<BasketItem, "id">>) {
    this.write(this.getSnapshot().map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  remove(ids: readonly string[]) {
    this.write(this.getSnapshot().filter((item) => !ids.includes(item.id)));
  }

  /** Remplace tout le panier (annulation de « Vider »). */
  replace(items: readonly BasketItem[]) {
    this.write(items);
  }

  private emit() {
    this.listeners.forEach((listener) => listener());
  }

  private read(): readonly BasketItem[] {
    try {
      const raw = window.localStorage.getItem(this.key);
      return raw ? parseBasket(raw) : EMPTY;
    } catch {
      return EMPTY;
    }
  }

  private write(items: readonly BasketItem[]) {
    this.items = items;
    try {
      if (items.length) window.localStorage.setItem(this.key, JSON.stringify(items));
      else window.localStorage.removeItem(this.key);
    } catch {
      // Stockage indisponible (navigation privée) : le panier reste en mémoire.
    }
    this.emit();
  }

  private onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== this.key) return;
    this.items = this.read();
    this.emit();
  };
}

const stores = new Map<string, BasketStore>();

export function getBasketStore(householdId: string): BasketStore {
  let store = stores.get(householdId);
  if (!store) {
    store = new BasketStore(householdId);
    stores.set(householdId, store);
  }
  return store;
}
