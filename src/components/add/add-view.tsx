"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, CornerDownLeft, X } from "lucide-react";
import { CategoryChips } from "@/components/foods/category-chips";
import { DateChips, keepKeyboardOpen } from "@/components/foods/date-chips";
import { QuantityField } from "@/components/foods/quantity-field";
import { ZoneChips } from "@/components/foods/zone-chips";
import { Button, buttonStyles } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useBasket } from "@/lib/basket/use-basket";
import { cn } from "@/lib/cn";
import { useFoodReference } from "@/lib/data";
import { plural } from "@/lib/plural";
import { addToZoneHref, zoneFromSlug, zoneOf } from "@/lib/storage/zones";
import { useKeyboardInset } from "@/lib/use-keyboard-inset";
import { BasketList } from "./basket-list";
import { useAddComposer } from "./use-add-composer";

/** Hauteur de la barre « Ranger » : sert au toast, qui se place au-dessus. */
const ACTION_BAR = 72;
const NAV_BAR = 64;

/** Ajout en série : une ligne, Entrée, et le champ est prêt pour l'aliment suivant. */
export function AddView() {
  const router = useRouter();
  const { toast } = useToast();
  const { items, store, saving, error, putAway } = useBasket();
  /** Écran ouvert par « Ajouter au congélateur » : toute la série va dans cette zone. */
  const zone = zoneFromSlug(useSearchParams().get("zone"));
  const composer = useAddComposer(store, zone);
  const { categories, categoryById } = useFoodReference();
  const keyboard = useKeyboardInset();
  const input = useRef<HTMLInputElement>(null);
  const [showCategories, setShowCategories] = useState(false);

  // Rejoué à chaque retour sur l'onglet (la page reste montée, masquée).
  useEffect(() => {
    input.current?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--bottom-inset", `${(keyboard || NAV_BAR) + ACTION_BAR}px`);
    return () => {
      root.style.removeProperty("--bottom-inset");
    };
  }, [keyboard]);

  const add = (raw = false) => {
    composer.submit(raw);
    setShowCategories(false);
    // Synchrone, dans le geste : sinon Safari iOS referme le clavier.
    input.current?.focus({ preventScroll: true });
  };

  const save = async () => {
    const ok = await putAway();
    if (!ok) return;
    composer.endSession();
    input.current?.blur();
    router.push("/");
  };

  const clear = () => {
    const previous = items;
    store.replace([]);
    toast({ message: "Panier vidé", action: { label: "Annuler", onAction: () => store.replace(previous) } });
  };

  const { parsed, suggestions, acceptFirst, hasName, current, today } = composer;
  const categoryName = (current.categoryId && categoryById.get(current.categoryId)?.name) || "Sans catégorie";
  const count = items.length;

  return (
    <div className="px-5" style={{ paddingBottom: (keyboard || 0) + ACTION_BAR }}>
      <header className="-mx-2 flex items-center gap-1 pt-[calc(env(safe-area-inset-top)+8px)] pb-2">
        <Link href="/" aria-label="Fermer" className={buttonStyles({ variant: "ghost", size: "icon" })}>
          <X size={22} strokeWidth={1.75} aria-hidden="true" />
        </Link>
        <h1 className="flex-1 font-serif text-[22px] leading-7 font-medium">Ajouter</h1>
        <p aria-live="polite" className="pr-2 text-meta text-ink-muted tabular">
          {count ? `${count} dans le panier` : "Panier vide"}
        </p>
      </header>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <input
          ref={input}
          type="text"
          value={composer.text}
          onChange={(e) => composer.setText(e.target.value)}
          placeholder="Ajouter un aliment"
          aria-label="Aliment, avec quantité et date facultatives"
          aria-describedby="add-feedback"
          aria-invalid={parsed.invalidDate ? true : undefined}
          maxLength={150}
          enterKeyHint="enter"
          autoComplete="off"
          autoCapitalize="sentences"
          autoCorrect="off"
          spellCheck={false}
          className={cn(
            "h-13 w-full rounded-control border bg-surface px-4 text-[17px] text-ink placeholder:text-ink-muted",
            "focus:outline-none",
            parsed.invalidDate ? "border-urgent" : "border-line focus:border-accent",
          )}
        />
      </form>

      {hasName ? (
        <div
          role="group"
          aria-label="Suggestions"
          onMouseDown={keepKeyboardOpen}
          className="scroll-row mt-2 flex items-center gap-2 overflow-x-auto py-1"
        >
          {suggestions.map((food, i) => {
            const accepted = i === 0 && acceptFirst;
            return (
              <button
                key={food.name}
                type="button"
                onClick={() => {
                  composer.pickSuggestion(food);
                  input.current?.focus({ preventScroll: true });
                }}
                className={cn(
                  "inline-flex h-11 shrink-0 items-center gap-2 rounded-control border bg-surface px-3 text-body",
                  accepted ? "border-accent font-medium" : "border-line",
                )}
              >
                {food.name}
                {accepted ? (
                  <>
                    <CornerDownLeft size={15} strokeWidth={1.75} aria-hidden="true" className="text-ink-muted" />
                    <span className="sr-only">, choisi avec Entrée</span>
                  </>
                ) : null}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => add(true)}
            className={cn(
              "inline-flex h-11 max-w-60 shrink-0 items-center rounded-control border bg-surface px-3 text-body",
              acceptFirst ? "border-line text-ink-muted" : "border-accent",
            )}
          >
            <span className="truncate">Ajouter « {parsed.name} »</span>
          </button>
        </div>
      ) : null}

      <QuantityField
        className="mt-3"
        quantity={composer.quantity}
        unit={composer.unit}
        onChange={composer.selectQuantity}
        onEnter={() => add()}
      />
      <DateChips
        className="mt-2"
        value={hasName || current.explicit ? current.date : null}
        today={today}
        allowNone
        proposal={hasName ? current.proposal : null}
        proposalSelected={hasName && !current.explicit && current.proposal !== null}
        onSelectProposal={composer.selectProposal}
        onSelect={composer.selectDate}
      />

      <div id="add-feedback" className="flex min-h-11 items-center text-meta text-ink-muted">
        {parsed.invalidDate ? (
          <p role="alert" className="text-urgent">
            Date non reconnue : {parsed.invalidDate}
          </p>
        ) : hasName ? (
          <p className="flex min-w-0 items-center">
            <button
              type="button"
              aria-expanded={showCategories}
              aria-label={`Catégorie : ${categoryName}. Modifier`}
              onMouseDown={keepKeyboardOpen}
              onClick={() => setShowCategories((v) => !v)}
              className="inline-flex h-11 min-w-0 items-center gap-1 font-medium text-ink"
            >
              <span className="truncate">{categoryName}</span>
              <ChevronDown
                size={16}
                strokeWidth={1.75}
                aria-hidden="true"
                className={cn("shrink-0 transition-transform", showCategories && "rotate-180")}
              />
            </button>
            <span className="shrink-0 whitespace-pre">
              {current.explicit
                ? ""
                : current.proposal?.label === "Estimée"
                  ? "  date estimée"
                  : current.proposal
                    ? "  même date qu'avant"
                    : "  date par défaut"}
            </span>
          </p>
        ) : zone ? (
          <p>Tout ce que tu ajoutes ici ira {zoneOf(zone).at}.</p>
        ) : (
          <p>Astuce : « 6 œufs » ou « lardons 29/10 »</p>
        )}
      </div>
      {hasName && showCategories ? (
        <CategoryChips
          categories={categories}
          value={current.categoryId}
          onSelect={composer.selectCategory}
          className="mb-2"
        />
      ) : null}
      {hasName || zone ? (
        <ZoneChips
          value={hasName ? current.storage : zone}
          onSelect={
            // L'adresse porte la zone de la série : revenir par « + » la remet à zéro.
            zone ? (next) => window.history.replaceState(null, "", addToZoneHref(next)) : composer.selectStorage
          }
          className="mb-1"
        />
      ) : null}
      {hasName ? (
        <Button
          variant="secondary"
          fullWidth
          className="mt-2"
          disabled={parsed.invalidDate !== null}
          onMouseDown={keepKeyboardOpen}
          onClick={() => add()}
        >
          Ajouter au panier
        </Button>
      ) : null}

      {count ? (
        <section aria-labelledby="basket-title" inert={saving} className="mt-2 border-t border-line">
          <div className="flex h-11 items-center justify-between">
            <h2 id="basket-title" className="section-title">
              Panier
            </h2>
            <button
              type="button"
              onMouseDown={keepKeyboardOpen}
              onClick={clear}
              className="-mr-2 inline-flex h-11 items-center rounded-control px-2 text-meta font-medium text-ink-muted hover:text-ink"
            >
              Vider le panier
            </button>
          </div>
          <BasketList items={items} store={store} today={today} />
        </section>
      ) : null}

      <div
        className={cn("fixed inset-x-0 z-30 border-t border-line bg-paper", keyboard === 0 && "mb-[env(safe-area-inset-bottom)]")}
        style={{ bottom: keyboard || NAV_BAR }}
      >
        <div className="mx-auto max-w-lg px-5 py-3" onMouseDown={keepKeyboardOpen}>
          {error ? (
            <p role="alert" className="mb-2 text-meta text-urgent">
              {error} Ton panier est conservé.
            </p>
          ) : null}
          <Button size="lg" fullWidth disabled={count === 0} loading={saving} onClick={save}>
            {saving
              ? "Enregistrement…"
              : error && count
                ? "Réessayer de ranger"
                : count
                  ? `Ranger ${plural(count, "aliment")}`
                  : "Ranger"}
          </Button>
        </div>
      </div>
    </div>
  );
}
