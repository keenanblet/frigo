"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Plus, Refrigerator } from "lucide-react";
import { useFoodInteractions, useVisibleFoods } from "@/components/foods/food-interactions";
import { FoodList } from "@/components/foods/food-list";
import { FoodsError, RefreshNotice } from "@/components/foods/foods-status";
import { InstallPrompt } from "@/components/pwa/install-prompt";
import { buttonStyles } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FoodListSkeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/cn";
import { useFoods, type FoodWithUrgency } from "@/lib/data";
import type { Urgency } from "@/lib/dates";
import { plural } from "@/lib/plural";
import { primeKeyboard } from "@/lib/prime-keyboard";
import { PendingBasket } from "./pending-basket";
import { FirstFoodHint } from "./first-food-hint";

/** Au-delà, « Tout va bien » est replié pour laisser la place à l'urgent. */
const LONG_SECTION = 5;

const SECTIONS: { urgency: Urgency; title: string; tone: string }[] = [
  { urgency: "expired", title: "Périmé", tone: "text-urgent" },
  { urgency: "today", title: "Aujourd'hui", tone: "text-urgent" },
  { urgency: "soon", title: "Bientôt", tone: "text-soon" },
  { urgency: "ok", title: "Tout va bien", tone: "text-fresh" },
];

/** Tableau de bord : ce qu'il faut manger en premier. */
export function HomeView() {
  const { foods, counts, status } = useFoods();
  const visible = useVisibleFoods();
  const { discard } = useFoodInteractions();
  // Choix explicite de l'utilisateur ; sinon le repli dépend du contenu.
  const [toggled, setToggled] = useState<Partial<Record<Urgency, boolean>>>({});

  const total = foods.length;
  const calm = counts.expired + counts.today + counts.soon === 0;
  const defaultOpen: Record<Urgency, boolean> = {
    expired: counts.expired === total,
    today: true,
    soon: true,
    ok: calm || counts.ok <= LONG_SECTION,
  };

  return (
    <>
      <PageHeader title="Frigo" className="pb-2" />
      <div className="flex flex-col gap-5 px-5">
        {status !== "ready" && total === 0 ? null : (
          <Counter
            total={total}
            today={counts.today}
            expired={counts.expired}
            fridgeOnly={foods.every((f) => f.storage === "fridge")}
          />
        )}
        <PendingBasket />
        <RefreshNotice />

        {visible.length > 0 ? (
          <>
            <div className="flex flex-col gap-3">
              {SECTIONS.map(({ urgency, title, tone }) => {
                const items = visible.filter((f) => f.urgency === urgency);
                if (items.length === 0) return null;
                const collapsible = urgency === "expired" || (urgency === "ok" && items.length > LONG_SECTION);
                const open = !collapsible || (toggled[urgency] ?? defaultOpen[urgency]);
                return (
                  <Section
                    key={urgency}
                    title={title}
                    tone={tone}
                    count={counts[urgency]}
                    foods={items}
                    open={open}
                    onToggle={collapsible ? () => setToggled((t) => ({ ...t, [urgency]: !open })) : undefined}
                    action={
                      urgency === "expired" && counts.expired > 0 ? (
                        <button
                          type="button"
                          onClick={() => discard(foods.filter((f) => f.urgency === "expired"))}
                          className="-mr-2 inline-flex h-11 shrink-0 items-center rounded-control px-2 text-meta font-medium text-urgent hover:bg-urgent-soft"
                        >
                          Tout jeter
                        </button>
                      ) : null
                    }
                  />
                );
              })}
            </div>
            <FirstFoodHint />
            <InstallPrompt />
          </>
        ) : status === "loading" ? (
          <FoodListSkeleton label="Chargement du frigo…" />
        ) : status === "error" ? (
          <FoodsError />
        ) : (
          <EmptyState
            icon={Refrigerator}
            title="Ton frigo est vide"
            description="Ajoute tes courses en quelques secondes : un nom, Entrée, et au suivant."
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

function Counter({
  total,
  today,
  expired,
  fridgeOnly,
}: {
  total: number;
  today: number;
  expired: number;
  fridgeOnly: boolean;
}) {
  if (total === 0) return null;
  return (
    <p className="flex items-center gap-3">
      <span className="font-serif text-figure tabular">{total}</span>
      <span className="min-w-0 text-body">
        <span className="block font-medium">
          {total < 2 ? "aliment" : "aliments"} {fridgeOnly ? "au frigo" : "en stock"}
        </span>
        <span className={cn("block", today ? "text-urgent" : "text-ink-muted")}>
          {today ? `${today} à consommer aujourd'hui` : expired ? "Rien à finir aujourd'hui" : "Rien ne presse"}
        </span>
      </span>
    </p>
  );
}

function Section({
  title,
  tone,
  count,
  foods,
  open,
  onToggle,
  action,
}: {
  title: string;
  tone: string;
  count: number;
  foods: FoodWithUrgency[];
  open: boolean;
  onToggle?: () => void;
  action?: React.ReactNode;
}) {
  const heading = (
    <>
      {title}
      <span aria-hidden="true" className="ml-2 font-medium tabular">
        {count}
      </span>
      <span className="sr-only">, {plural(count, "aliment")}</span>
    </>
  );
  return (
    <section aria-label={title}>
      <div className="flex min-h-11 items-center justify-between gap-2">
        <h2 className={cn("section-title min-w-0 flex-1", tone)}>
          {onToggle ? (
            <button
              type="button"
              aria-expanded={open}
              onClick={onToggle}
              className="flex h-11 w-full items-center text-left uppercase"
            >
              {heading}
              <ChevronDown
                size={18}
                strokeWidth={1.75}
                aria-hidden="true"
                className={cn("ml-1 transition-transform", open && "rotate-180")}
              />
            </button>
          ) : (
            heading
          )}
        </h2>
        {action}
      </div>
      {open ? <FoodList foods={foods} label={title} /> : null}
    </section>
  );
}
