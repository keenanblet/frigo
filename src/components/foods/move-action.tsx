"use client";

import { useLayoutEffect, useState } from "react";
import { Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useFoods, type FoodWithUrgency, type StorageLocation } from "@/lib/data";
import { formatExpiry, type IsoDate } from "@/lib/dates";
import { plural } from "@/lib/plural";
import { movePatch } from "@/lib/storage/move";
import { zoneOf } from "@/lib/storage/zones";
import { DatePicker } from "./date-chips";
import { BLOCKED_TEXT, MOVE_ADVICE, useMoveFoods, usePlanMove } from "./use-move-foods";
import { ZoneChips } from "./zone-chips";

/** « Déplacer », dans la barre de sélection de « Mon frigo ». */
export function MoveAction({ selected, onMoved }: { selected: FoodWithUrgency[]; onMoved: () => void }) {
  // Copie figée : la liste relue est exactement celle qui sera enregistrée.
  const [foods, setFoods] = useState<FoodWithUrgency[] | null>(null);

  // Changement d'onglet : la page est conservée masquée, la feuille doit se fermer.
  useLayoutEffect(() => () => setFoods(null), []);

  return (
    <>
      <Button
        variant="secondary"
        className="px-1!"
        disabled={selected.length === 0}
        aria-haspopup="dialog"
        onClick={() => setFoods(selected)}
      >
        Déplacer
      </Button>
      <MoveSheet foods={foods} onClose={() => setFoods(null)} onMoved={onMoved} />
    </>
  );
}

function MoveSheet({
  foods,
  onClose,
  onMoved,
}: {
  foods: FoodWithUrgency[] | null;
  onClose: () => void;
  onMoved: () => void;
}) {
  const { today } = useFoods();
  const plan = usePlanMove();
  const move = useMoveFoods();
  const [to, setTo] = useState<StorageLocation | null>(null);
  /** Dates corrigées à la main, pour la zone affichée. */
  const [dates, setDates] = useState<Readonly<Record<string, IsoDate>>>({});

  const reset = () => {
    setTo(null);
    setDates({});
  };
  const close = () => {
    reset();
    onClose();
  };

  const rows = foods && to ? foods.filter((f) => f.storage !== to).map((food) => ({ food, plan: plan(food, to) })) : [];
  const already = foods && to ? foods.filter((f) => f.storage === to) : [];
  const movable = rows.flatMap(({ food, plan }) => (plan.ok ? [{ food, plan }] : []));
  const blocked = rows.flatMap(({ food, plan }) => (plan.ok ? [] : [{ food, text: BLOCKED_TEXT[plan.reason] }]));
  const changed = movable.filter(({ plan }) => plan.source);
  const kept = movable.filter(({ plan }) => !plan.source);
  const effects = (["freeze", "thaw"] as const).filter((effect) => movable.some(({ plan }) => plan.effect === effect));

  const submit = () => {
    if (!to || movable.length === 0) return;
    const moves = movable.map(({ food, plan }) => ({ food, patch: movePatch(food, to, plan, dates[food.id] ?? plan.date) }));
    close();
    onMoved();
    void move(moves, to);
  };

  return (
    <Sheet
      open={foods !== null}
      onClose={close}
      title={foods?.length === 1 ? `Déplacer : ${foods[0].name}` : `Déplacer ${plural(foods?.length ?? 0, "aliment")}`}
      description="Rien ne change avant que tu valides."
      footer={
        <Button size="lg" fullWidth disabled={movable.length === 0} onClick={submit}>
          {to && movable.length ? `Déplacer ${plural(movable.length, "aliment")}` : "Déplacer"}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <ZoneChips
          label="Déplacer vers"
          value={to}
          onSelect={(next) => {
            setTo(next);
            setDates({});
          }}
        />

        {to ? (
          <div aria-live="polite" className="flex flex-col gap-5 empty:hidden">
            {changed.length ? (
              <section aria-label="Nouvelle date estimée">
                <h3 className="section-title">Nouvelle date estimée</h3>
                <ul className="divide-y divide-line">
                  {changed.map(({ food, plan }) => (
                    <li key={food.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-item font-medium">{food.name}</p>
                        <p className="text-meta text-ink-muted tabular">
                          {formatExpiry(food.expiry_date, today)} {zoneOf(food.storage).at}
                        </p>
                      </div>
                      <DatePicker
                        value={dates[food.id] ?? plan.date}
                        min={today}
                        active={food.id in dates}
                        text={formatExpiry(dates[food.id] ?? plan.date, today)}
                        label={`Nouvelle date de ${food.name}, ${formatExpiry(dates[food.id] ?? plan.date, today)}`}
                        onSelect={(date) => setDates((current) => ({ ...current, [food.id]: date }))}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {kept.length ? (
              <Names
                title="Date inchangée"
                items={kept.map(({ food }) => ({ food, text: `${formatExpiry(food.expiry_date, today)}, comme avant` }))}
              />
            ) : null}

            {blocked.length || already.length ? (
              <Names
                title="Ne bouge pas"
                items={[...blocked, ...already.map((food) => ({ food, text: `Déjà ${zoneOf(to).at}` }))]}
              />
            ) : null}

            {effects.length ? (
              <div className="flex items-start gap-2.5 rounded-card bg-sunken px-3.5 py-3 text-meta">
                <Info size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-muted" />
                <p className="min-w-0">{effects.map((effect) => MOVE_ADVICE[effect]).join(" ")}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </Sheet>
  );
}

function Names({ title, items }: { title: string; items: { food: FoodWithUrgency; text: string }[] }) {
  return (
    <section aria-label={title}>
      <h3 className="section-title">{title}</h3>
      <ul className="divide-y divide-line">
        {items.map(({ food, text }) => (
          <li key={food.id} className="py-2.5">
            <p className="truncate text-item font-medium">{food.name}</p>
            <p className="text-meta text-ink-muted tabular">{text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
