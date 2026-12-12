"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Refrigerator, Search, X } from "lucide-react";
import { CategoryChips } from "@/components/foods/category-chips";
import { useFoodInteractions, useVisibleFoods } from "@/components/foods/food-interactions";
import { FoodList, type FoodSelection } from "@/components/foods/food-list";
import { FoodsError, RefreshNotice } from "@/components/foods/foods-status";
import { MoveAction } from "@/components/foods/move-action";
import { useHousehold } from "@/components/household/household-provider";
import { Button, buttonStyles } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FoodListSkeleton } from "@/components/ui/skeleton";
import { getBasketStore } from "@/lib/basket/basket-store";
import { foodKey, normalizeText } from "@/lib/catalog/normalize";
import { useFoodReference, useFoods, type FoodWithUrgency, type StorageLocation } from "@/lib/data";
import { plural } from "@/lib/plural";
import { primeKeyboard } from "@/lib/prime-keyboard";
import { addToZoneHref, zoneOf } from "@/lib/storage/zones";
import { FridgeSelectionContext } from "./fridge-selection";
import { ZoneTabs } from "./zone-tabs";

export type FridgeViewProps = {
  /**
   * Actions supplémentaires de la barre de sélection (ex. « Transformer en plat »),
   * affichées sur leur propre ligne au-dessus de « Déplacer », « Consommé » et « Jeté ». Le
   * composant passé lit la sélection avec `useFridgeSelection()` ; il peut être
   * fourni par une page serveur.
   */
  selectionActions?: ReactNode;
};

const OTHER = "";

const EMPTY_ZONES: Record<StorageLocation, { title: string; description: string }> = {
  fridge: { title: "Rien au frigo", description: "Le reste de tes aliments est dans les autres zones." },
  freezer: { title: "Rien au congélateur", description: "Pour congeler un aliment, ouvre sa fiche et change son rangement." },
  pantry: { title: "Rien dans les placards", description: "Pâtes, riz, conserves : ce qui se garde hors du frigo." },
};

/** Inventaire complet : retrouver un aliment, agir sur plusieurs à la fois. */
export function FridgeView({ selectionActions }: FridgeViewProps) {
  const router = useRouter();
  const { household } = useHousehold();
  const { foods, status } = useFoods();
  const visible = useVisibleFoods();
  const { categories, categoryById } = useFoodReference();
  const { consume, discard } = useFoodInteractions();
  const [query, setQuery] = useState("");
  /** `null` : toutes les zones. */
  const [zone, setZone] = useState<StorageLocation | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  /** `null` : hors du mode sélection. */
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string> | null>(null);

  const zoneCounts = useMemo(() => {
    const counts: Record<StorageLocation, number> = { fridge: 0, freezer: 0, pantry: 0 };
    for (const food of foods) counts[food.storage] += 1;
    return counts;
  }, [foods]);
  const usedCategories = useMemo(() => {
    const used = new Set(foods.filter((f) => !zone || f.storage === zone).map((f) => f.category_id));
    return categories.filter((c) => used.has(c.id));
  }, [foods, categories, zone]);
  // La catégorie filtrée peut se vider (dernier aliment consommé) : retour à « Tout ».
  const filter = usedCategories.some((c) => c.id === categoryId) ? categoryId : null;

  const search = query.trim();
  const matches = useMemo(() => {
    const text = normalizeText(search);
    const key = foodKey(search);
    return visible.filter((f) => !text || normalizeText(f.name).includes(text) || foodKey(f.name).includes(key));
  }, [visible, search]);
  const results = useMemo(
    () => matches.filter((f) => (!zone || f.storage === zone) && (!filter || f.category_id === filter)),
    [matches, zone, filter],
  );

  // Groupes par catégorie ; une recherche ou un filtre donne une liste simple.
  const groups = useMemo(() => {
    if (filter || search) return [{ id: "all", title: null, foods: results }];
    const byCategory = new Map<string, FoodWithUrgency[]>();
    for (const food of results) {
      const id = food.category_id && categoryById.has(food.category_id) ? food.category_id : OTHER;
      byCategory.set(id, [...(byCategory.get(id) ?? []), food]);
    }
    return [...categories.map((c) => ({ id: c.id, title: c.name })), { id: OTHER, title: "Sans catégorie" }]
      .filter((g) => byCategory.has(g.id))
      .map((g) => ({ ...g, foods: byCategory.get(g.id) ?? [] }));
  }, [results, filter, search, categories, categoryById]);

  const selecting = selectedIds !== null;
  const selection = useMemo(
    () => ({ selected: foods.filter((f) => selectedIds?.has(f.id)), clear: () => setSelectedIds(null) }),
    [foods, selectedIds],
  );
  const { selected, clear } = selection;

  const toggle = (id: string) =>
    setSelectedIds((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const listSelection: FoodSelection | null = selectedIds ? { selectedIds, toggle } : null;

  const addSearched = () => {
    getBasketStore(household.id).setDraft(search);
    primeKeyboard();
    router.push("/ajouter");
  };

  if (foods.length === 0 && visible.length === 0) {
    return (
      <>
        <PageHeader title="Mon frigo" />
        <div className="px-5">
          {status === "loading" ? (
            <FoodListSkeleton label="Chargement du frigo…" />
          ) : status === "error" ? (
            <FoodsError />
          ) : (
            <EmptyState
              icon={Refrigerator}
              title="Ton frigo est vide"
              description="Frigo, congélateur, placards : tout ce que tu ranges se retrouve ici."
              className="px-0 py-8"
              action={
                <Link href="/ajouter" onClick={primeKeyboard} className={buttonStyles({ size: "lg" })}>
                  <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
                  Ajouter des aliments
                </Link>
              }
            />
          )}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        className="pb-2"
        title={
          selecting ? (
            <span aria-live="polite">{plural(selected.length, "sélectionné")}</span>
          ) : (
            "Mon frigo"
          )
        }
        actions={
          <Button variant="ghost" className="-mt-1.5 px-2" onClick={() => setSelectedIds(selecting ? null : new Set())}>
            {selecting ? "Annuler" : "Sélectionner"}
          </Button>
        }
      />

      <div className="px-5">
        <ZoneTabs value={zone} counts={zoneCounts} onSelect={setZone} />
      </div>

      <div className="sticky top-0 z-20 border-b border-line bg-paper px-5 pt-[env(safe-area-inset-top)]">
        <div className="relative pt-2">
          <Search
            size={18}
            strokeWidth={1.75}
            aria-hidden="true"
            className="pointer-events-none absolute top-[21px] left-3 text-ink-muted"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
            placeholder="Rechercher"
            aria-label={zone ? `Rechercher ${zoneOf(zone).at}` : "Rechercher un aliment"}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            className="h-11 w-full appearance-none rounded-control border border-transparent bg-sunken pr-11 pl-10 text-base placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query ? (
            <button
              type="button"
              aria-label="Effacer la recherche"
              onClick={() => setQuery("")}
              className="absolute top-2 right-0 inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:text-ink"
            >
              <X size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          ) : null}
        </div>
        {usedCategories.length > 1 ? (
          <CategoryChips
            categories={usedCategories}
            value={filter}
            onSelect={setCategoryId}
            allLabel="Tout"
            label="Filtrer par catégorie"
            className="my-1"
          />
        ) : (
          <div className="h-2" />
        )}
      </div>

      <div className="flex flex-col gap-4 px-5 pt-3" style={{ paddingBottom: selecting ? 112 : 0 }}>
        <RefreshNotice />
        <p role="status" className="sr-only">
          {search || filter || zone ? plural(results.length, "résultat") : ""}
        </p>
        {results.length === 0 && zone && !search ? (
          <EmptyState
            icon={zoneOf(zone).icon}
            title={EMPTY_ZONES[zone].title}
            description={EMPTY_ZONES[zone].description}
            className="px-0 py-8"
            action={
              <Link href={addToZoneHref(zone)} onClick={primeKeyboard} className={buttonStyles()}>
                <Plus size={20} strokeWidth={1.75} aria-hidden="true" />
                Ajouter ici
              </Link>
            }
          />
        ) : results.length === 0 && matches.length > 0 ? (
          <EmptyState
            icon={Search}
            title={`Pas de « ${search} » ${zone ? zoneOf(zone).at : "dans cette catégorie"}`}
            description={`${plural(matches.length, "résultat")} ailleurs.`}
            className="px-0 py-8"
            action={
              <Button
                variant="secondary"
                onClick={() => {
                  setZone(null);
                  setCategoryId(null);
                }}
              >
                Chercher partout
              </Button>
            }
          />
        ) : results.length === 0 ? (
          <EmptyState
            icon={Search}
            title={`Pas de « ${search} » en stock`}
            className="px-0 py-8"
            action={
              <Button variant="secondary" className="max-w-full" onClick={addSearched}>
                <span className="truncate">Ajouter « {search} »</span>
              </Button>
            }
          />
        ) : (
          groups.map((group) => (
            <section key={group.id} aria-label={group.title ?? "Aliments"}>
              {group.title ? <h2 className="section-title pb-2">{group.title}</h2> : null}
              <FoodList
                foods={group.foods}
                selection={listSelection}
                onLongPress={(id) => setSelectedIds(new Set([id]))}
                showZone={!zone}
                label={group.title ?? "Aliments"}
              />
            </section>
          ))
        )}
      </div>

      {selecting ? (
        <FridgeSelectionContext value={selection}>
          <div
            role="toolbar"
            aria-label="Actions sur la sélection"
            className="fixed inset-x-0 bottom-0 z-50 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
          >
            <div className="mx-auto flex max-w-lg flex-col gap-2 px-5 py-2.5">
              {selectionActions}
              <div className="grid grid-cols-3 gap-2">
                <MoveAction selected={selected} onMoved={clear} />
                <Button
                  variant={selectionActions ? "secondary" : "primary"}
                  className="px-1!"
                  disabled={selected.length === 0}
                  onClick={() => {
                    consume(selected);
                    clear();
                  }}
                >
                  Consommé
                </Button>
                <Button
                  variant="danger"
                  className="px-1!"
                  disabled={selected.length === 0}
                  onClick={() => {
                    discard(selected);
                    clear();
                  }}
                >
                  Jeté
                </Button>
              </div>
            </div>
          </div>
        </FridgeSelectionContext>
      ) : null}
    </>
  );
}
