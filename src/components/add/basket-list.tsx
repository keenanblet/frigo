"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { CategoryChips } from "@/components/foods/category-chips";
import { DateChips, keepKeyboardOpen } from "@/components/foods/date-chips";
import { Stepper } from "@/components/foods/stepper";
import { ZoneChips } from "@/components/foods/zone-chips";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { basketStorage, type BasketItem, type BasketStore } from "@/lib/basket/basket-store";
import { inferFood } from "@/lib/catalog/infer";
import { guessFood } from "@/lib/catalog/suggest";
import { useFoodReference, type StorageLocation } from "@/lib/data";
import { addDays, formatExpiry, type IsoDate } from "@/lib/dates";
import { FREEZER_DATE_SHORTCUTS } from "@/lib/meals/meal-type";
import { formatQuantity } from "@/lib/plural";
import { zoneOf } from "@/lib/storage/zones";

/** Aliments pas encore rangés ; un tap déplie la ligne pour la corriger sur place. */
export function BasketList({
  items,
  store,
  today,
}: {
  items: readonly BasketItem[];
  store: BasketStore;
  today: IsoDate;
}) {
  const { toast } = useToast();
  const { categoryById } = useFoodReference();
  const [openId, setOpenId] = useState<string | null>(null);

  const remove = (item: BasketItem, index: number) => {
    store.remove([item.id]);
    toast({
      message: `Retiré du panier : ${item.name}`,
      action: { label: "Annuler", onAction: () => store.add(item, index) },
    });
  };

  return (
    <ul className="flex flex-col">
      {items.map((item, index) => {
        const open = openId === item.id;
        const panelId = `basket-${item.id}`;
        const storage = basketStorage(item, (item.categoryId && categoryById.get(item.categoryId)?.slug) || null);
        return (
          <li key={item.id} className="border-t border-line motion-safe:animate-basket-in">
            <div className="flex items-center" onMouseDown={keepKeyboardOpen}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? panelId : undefined}
                onClick={() => setOpenId(open ? null : item.id)}
                className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span className="truncate text-item font-medium">{item.name}</span>
                {item.quantity !== null ? (
                  <span className="shrink-0 text-meta text-ink-muted tabular">
                    {formatQuantity(item.quantity, item.unit)}
                  </span>
                ) : null}
                <span className="ml-auto shrink-0 pl-2 text-meta text-ink-muted tabular">
                  <span className="block text-right">{formatExpiry(item.expiryDate, today)}</span>
                  {storage === "fridge" ? null : <span className="block text-right">{zoneOf(storage).label}</span>}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Retirer ${item.name} du panier`}
                onClick={() => remove(item, index)}
                className="-mr-3 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted hover:text-ink"
              >
                <X size={18} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            {open ? <BasketEditor id={panelId} item={item} store={store} today={today} /> : null}
          </li>
        );
      })}
    </ul>
  );
}

function BasketEditor({ id, item, store, today }: { id: string; item: BasketItem; store: BasketStore; today: IsoDate }) {
  const { categories, categoryById, shelfLifeOf } = useFoodReference();
  const [name, setName] = useState(item.name);
  const categorySlug = (item.categoryId && categoryById.get(item.categoryId)?.slug) || null;
  const storage = basketStorage(item, categorySlug);
  /** Estimation de départ, retrouvée telle quelle si on revient à sa zone. */
  const [initial] = useState(item.expirySource === "estimated_rule" ? { storage, expiryDate: item.expiryDate } : null);

  const selectStorage = (next: StorageLocation) => {
    if (next === storage) return;
    const patch: Partial<BasketItem> = { storage: next };
    // Seule une date estimée suit la zone ; une date choisie ne bouge pas.
    if (item.expirySource === "estimated_rule") {
      const days = inferFood({ name: item.name, food: guessFood(item.name, []), categorySlug }).daysIn(
        next,
        shelfLifeOf(item.categoryId),
      );
      if (next === initial?.storage) patch.expiryDate = initial.expiryDate;
      else if (days !== null) patch.expiryDate = addDays(today, days);
    }
    store.update(item.id, patch);
  };

  return (
    <div id={id} className="flex flex-col gap-3 pb-4">
      <Input
        label="Nom"
        hideLabel
        value={name}
        maxLength={120}
        autoComplete="off"
        enterKeyHint="done"
        error={name.trim() ? undefined : "Le nom précédent sera conservé."}
        onChange={(e) => {
          setName(e.target.value);
          const trimmed = e.target.value.trim();
          if (trimmed) store.update(item.id, { name: trimmed });
        }}
        onBlur={() => setName(item.name)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <DateChips
        value={item.expiryDate}
        today={today}
        shortcuts={storage === "freezer" ? FREEZER_DATE_SHORTCUTS : undefined}
        onSelect={(expiryDate, exact) =>
          store.update(item.id, { expiryDate, expirySource: exact ? "package_dlc" : "manual" })
        }
      />
      <ZoneChips value={storage} onSelect={selectStorage} />
      <CategoryChips
        categories={categories}
        value={item.categoryId}
        onSelect={(categoryId) => store.update(item.id, { categoryId })}
      />
      <div className="flex items-center justify-between">
        <span className="text-body">Quantité</span>
        <Stepper
          label="Quantité"
          value={item.quantity}
          unit={item.unit}
          allowNull
          onChange={(quantity) => store.update(item.id, { quantity, unit: quantity === null ? null : item.unit })}
        />
      </div>
    </div>
  );
}
