"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { BasketItem, BasketStore } from "@/lib/basket/basket-store";
import type { Quantity } from "@/components/foods/quantity-field";
import { capitalize } from "@/lib/catalog/normalize";
import { inferFood } from "@/lib/catalog/infer";
import { parseQuickInput } from "@/lib/catalog/parse";
import { guessFood, suggestFoods, type FoodSuggestion } from "@/lib/catalog/suggest";
import { useFoodHistory } from "@/lib/catalog/use-food-history";
import { useFoodReference, useFoods, type StorageLocation } from "@/lib/data";
import { addDays, NO_DATE, type IsoDate } from "@/lib/dates";
import { uuid } from "@/lib/uuid";

const DEFAULT_DAYS = 7;
const LAST_DATE_TTL_MS = 30 * 60_000;

type DateChoice = { date: IsoDate; exact: boolean };

/**
 * Saisie d'un aliment dans l'ajout en série : tout est déduit du texte, et
 * chaque déduction peut être remplacée à la main.
 *
 * Priorité de la date : date écrite ou choisie (« Sans date » comprise), durée habituelle du foyer,
 * durée du catalogue ou de la catégorie (« Estimée »), dernière date de la session
 * (« Idem », aliments inconnus uniquement), enfin +7 jours.
 *
 * Quantité : écrite dans le texte, sinon réglée avec − / +.
 *
 * Zone : puce choisie, sinon `zone` (écran ouvert depuis une zone), sinon déduite
 * de l'aliment. Changer de zone recalcule « Estimée », jamais une date choisie.
 */
export function useAddComposer(store: BasketStore, zone: StorageLocation | null) {
  const { today } = useFoods();
  const { categoryById, categoryBySlug, shelfLifeOf } = useFoodReference();
  const history = useFoodHistory();
  const text = useSyncExternalStore(store.subscribe, store.getDraft, () => "");
  const [dateChoice, setDateChoice] = useState<DateChoice | null>(null);
  const [categoryChoice, setCategoryChoice] = useState<string | null>(null);
  const [storageChoice, setStorageChoice] = useState<StorageLocation | null>(null);
  const [quantityChoice, setQuantityChoice] = useState<Quantity>({ quantity: null, unit: null });
  const [lastDate, setLastDate] = useState<IsoDate | null>(null);

  useEffect(() => {
    if (!lastDate) return;
    const timer = setTimeout(() => setLastDate(null), LAST_DATE_TTL_MS);
    return () => clearTimeout(timer);
  }, [lastDate]);

  const parsed = useMemo(() => parseQuickInput(text, today), [text, today]);
  const { suggestions, acceptFirst } = useMemo(() => suggestFoods(parsed.name, history), [parsed.name, history]);
  const guess = useMemo(() => guessFood(parsed.name, history), [parsed.name, history]);

  const categoryOf = (food: FoodSuggestion | null): string | null =>
    (food?.categoryId && categoryById.has(food.categoryId) ? food.categoryId : null) ??
    (food?.categorySlug ? categoryBySlug.get(food.categorySlug)?.id : undefined) ??
    null;

  /** Interprétation complète du texte ; `accept` : Entrée prend la première suggestion. */
  const resolve = (accept: boolean) => {
    const food = accept ? suggestions[0] : guess;
    const name = accept ? suggestions[0].name : capitalize(parsed.name);
    const known = categoryChoice ?? categoryOf(food);
    const inferred = inferFood({
      name,
      food: food ?? null,
      categorySlug: (known && categoryById.get(known)?.slug) || null,
      categoryChosen: categoryChoice !== null,
    });
    const storage = storageChoice ?? zone ?? inferred.storage;
    const days = inferred.daysIn(storage, shelfLifeOf(known));
    const proposal =
      days !== null
        ? { label: "Estimée", date: addDays(today, days) }
        : lastDate && lastDate >= today
          ? { label: "Idem", date: lastDate }
          : null;
    const explicit: DateChoice | null = parsed.date ? { date: parsed.date, exact: parsed.exactDate } : dateChoice;
    const source: BasketItem["expirySource"] = explicit
      ? explicit.exact
        ? "package_dlc"
        : "manual"
      : proposal?.label === "Idem"
        ? "manual"
        : "estimated_rule";
    return {
      name,
      categoryId: known ?? categoryBySlug.get("autres")?.id ?? null,
      storage,
      proposal,
      explicit,
      date: explicit?.date ?? proposal?.date ?? addDays(today, DEFAULT_DAYS),
      source,
    };
  };

  const hasName = /\p{L}/u.test(parsed.name) && parsed.name.length <= 120;
  const current = resolve(acceptFirst);

  const { quantity, unit }: Quantity = parsed.quantity !== null ? parsed : quantityChoice;

  /** Ajoute au panier ; renvoie faux si la saisie est vide ou sa date illisible. */
  const submit = (raw = false): boolean => {
    if (!hasName || parsed.invalidDate) return false;
    const item = resolve(acceptFirst && !raw);
    store.add({
      id: uuid(),
      name: item.name,
      categoryId: item.categoryId,
      expiryDate: item.date,
      expirySource: item.source,
      quantity,
      unit: quantity === null ? null : unit,
      storage: item.storage,
    });
    // « Sans date » ne vaut que pour cet aliment : le suivant est peut-être frais.
    if (item.explicit && item.explicit.date !== NO_DATE) setLastDate(item.explicit.date);
    store.setDraft("");
    setDateChoice(null);
    setQuantityChoice({ quantity: null, unit: null });
    setCategoryChoice(null);
    setStorageChoice(null);
    return true;
  };

  return {
    text,
    today,
    parsed,
    suggestions,
    acceptFirst,
    hasName,
    current,
    quantity,
    unit,
    submit,
    setText: (value: string) => store.setDraft(value),
    /** Remplit le champ sans valider (quantité et date déjà écrites conservées). */
    pickSuggestion: (food: FoodSuggestion) => {
      store.setDraft(parsed.name && text.includes(parsed.name) ? text.replace(parsed.name, () => food.name) : food.name);
    },
    selectDate: (date: IsoDate, exact: boolean) => {
      // La puce remplace une date écrite dans le champ, sinon celle-ci l'emporterait.
      if (parsed.date || parsed.invalidDate) store.setDraft(parsed.textWithoutDate);
      setDateChoice({ date, exact });
    },
    selectProposal: () => {
      if (parsed.date || parsed.invalidDate) store.setDraft(parsed.textWithoutDate);
      setDateChoice(null);
    },
    selectQuantity: (next: Quantity) => {
      // Le réglage remplace une quantité écrite dans le champ, sinon celle-ci l'emporterait.
      if (parsed.quantity !== null) store.setDraft(parsed.textWithoutQuantity);
      setQuantityChoice(next);
    },
    selectCategory: setCategoryChoice,
    selectStorage: setStorageChoice,
    endSession: () => setLastDate(null),
  };
}
