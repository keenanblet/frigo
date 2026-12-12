"use client";

import { useState, useSyncExternalStore } from "react";
import { useToast } from "@/components/ui/toast";
import { useHousehold } from "@/components/household/household-provider";
import { useFoodActions, useFoodReference } from "@/lib/data";
import { plural } from "@/lib/plural";
import { basketStorage, getBasketStore } from "./basket-store";

/** Panier d'ajout du foyer actif et son enregistrement en bloc (« Ranger »). */
export function useBasket() {
  const { household } = useHousehold();
  const { addFoods } = useFoodActions();
  const { categoryById } = useFoodReference();
  const { toast } = useToast();
  const store = getBasketStore(household.id);
  const items = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Range tout le panier en une requête ; en cas d'échec il est conservé intact. */
  const putAway = async (): Promise<boolean> => {
    if (saving || items.length === 0) return false;
    setSaving(true);
    setError(null);
    const result = await addFoods(
      items.map((item) => ({
        id: item.id,
        name: item.name,
        category_id: item.categoryId,
        expiry_date: item.expiryDate,
        expiry_source: item.expirySource,
        quantity: item.quantity,
        unit: item.unit,
        storage: basketStorage(item, (item.categoryId && categoryById.get(item.categoryId)?.slug) || null),
      })),
    );
    setSaving(false);
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    store.remove(items.map((item) => item.id));
    toast({ message: plural(items.length, "aliment rangé", "aliments rangés") });
    return true;
  };

  return { items, store, saving, error, putAway };
}
