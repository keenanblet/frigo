"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { CircleAlert, Info } from "lucide-react";
import { DateChips } from "@/components/foods/date-chips";
import { ZoneChips } from "@/components/foods/zone-chips";
import { Stepper, stepFor } from "@/components/foods/stepper";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { capitalize } from "@/lib/catalog/normalize";
import { useFoodActions, useFoodReference, useFoods, type FoodWithUrgency, type MealType } from "@/lib/data";
import { addDays, formatExpiry, formatLongDate, type IsoDate } from "@/lib/dates";
import {
  estimateExpiry,
  FREEZER_DATE_SHORTCUTS,
  guessMealType,
  MEAL_DATE_SHORTCUTS,
  MEAL_TYPE_LABELS,
  MEAL_TYPES,
  mealDays,
  partialUse,
  type MealDays,
  type MealStorage,
} from "@/lib/meals/meal-type";
import { formatQuantity, plural } from "@/lib/plural";
import { mealNameSchema } from "@/lib/schemas/food";
import { zoneOf } from "@/lib/storage/zones";
import { uuid } from "@/lib/uuid";
import { IngredientDate } from "./ingredient-date";

const MEAL_ZONES = ["fridge", "freezer"] as const satisfies readonly MealStorage[];
const NO_RULES: MealDays = {};

type MealSheetProps = {
  /** Aliments sélectionnés ; `null` : feuille fermée. */
  ingredients: FoodWithUrgency[] | null;
  onClose: () => void;
  onCreated: () => void;
};

/** « Nouveau plat » : nom, type, date limite estimée, ingrédients utilisés. */
export function MealSheet({ ingredients, onClose, onCreated }: MealSheetProps) {
  const formId = useId();
  const [state, setState] = useState<{ saving: boolean; error: string | null }>({ saving: false, error: null });

  const close = () => {
    if (state.saving) return;
    setState({ saving: false, error: null });
    onClose();
  };

  return (
    <Sheet
      open={ingredients !== null}
      onClose={close}
      title="Nouveau plat"
      description={ingredients ? `Avec ${plural(ingredients.length, "aliment")}` : undefined}
      footer={
        <div className="flex w-full flex-col gap-2">
          {state.error ? (
            <p role="alert" className="text-meta text-urgent">
              {state.error}
            </p>
          ) : null}
          <Button type="submit" form={formId} size="lg" fullWidth loading={state.saving}>
            {state.saving ? "Création du plat…" : "Créer le plat"}
          </Button>
        </div>
      }
    >
      {ingredients ? (
        <MealForm formId={formId} ingredients={ingredients} onState={setState} onCreated={onCreated} />
      ) : null}
    </Sheet>
  );
}

function MealForm({
  formId,
  ingredients,
  onState,
  onCreated,
}: {
  formId: string;
  ingredients: FoodWithUrgency[];
  onState: (state: { saving: boolean; error: string | null }) => void;
  onCreated: () => void;
}) {
  const { today } = useFoods();
  const { createMeal } = useFoodActions();
  const { categoryById, mealShelfLife } = useFoodReference();
  const { toast } = useToast();
  const nameInput = useRef<HTMLInputElement>(null);
  const expiredCheckbox = useRef<HTMLInputElement>(null);
  const submitting = useRef(false);
  // Même id à chaque essai : un renvoi après une réponse perdue ne crée pas de second plat.
  const [mealId] = useState(uuid);

  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  /** `null` : type déduit / date estimée. */
  const [chosenType, setChosenType] = useState<MealType | null>(null);
  const [storage, setStorage] = useState<MealStorage>("fridge");
  const [chosenDate, setChosenDate] = useState<IsoDate | null>(null);
  const [madeYesterday, setMadeYesterday] = useState(false);
  /** Quantité utilisée des ingrédients dont il reste quelque chose. */
  const [partial, setPartial] = useState<Readonly<Record<string, number>>>({});
  const [expiredChecked, setExpiredChecked] = useState(false);

  const expired = ingredients.filter((f) => f.daysLeft < 0);
  const leftovers = ingredients.filter((f) => f.kind === "prepared_meal");
  const hasExpired = expired.length > 0;

  const fridgeRules = mealShelfLife.fridge ?? NO_RULES;
  const rules = mealShelfLife[storage] ?? NO_RULES;

  const guessedType = useMemo(
    () =>
      guessMealType(
        name,
        ingredients.map((f) => ({
          name: f.name,
          categorySlug: (f.category_id && categoryById.get(f.category_id)?.slug) || null,
        })),
        fridgeRules,
      ),
    [name, ingredients, categoryById, fridgeRules],
  );
  const mealType = chosenType ?? guessedType;
  const days = mealDays(mealType, rules, storage);
  const preparedAt = madeYesterday ? addDays(today, -1) : today;
  const estimate = estimateExpiry(preparedAt, mealType, rules, storage);
  const expiry = chosenDate ?? estimate;

  useEffect(() => {
    if (hasExpired) return; // l'avertissement doit rester visible, sans clavier
    // Après showModal(), qui place d'abord le focus sur « Fermer ».
    const frame = requestAnimationFrame(() => nameInput.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [hasExpired]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting.current) return;

    const parsedName = mealNameSchema.safeParse(name);
    if (!parsedName.success) {
      setNameError(parsedName.error.issues[0].message);
      nameInput.current?.focus();
      return;
    }
    if (hasExpired && !expiredChecked) {
      onState({ saving: false, error: "Un ingrédient a dépassé sa date : confirme d'abord que tu l'as vérifié." });
      expiredCheckbox.current?.focus();
      return;
    }
    if (chosenDate && chosenDate < today) {
      onState({ saving: false, error: "Cette date est déjà passée. Choisis-en une à partir d'aujourd'hui." });
      return;
    }

    submitting.current = true;
    onState({ saving: true, error: null });
    const result = await createMeal({
      id: mealId,
      name: capitalize(parsedName.data),
      mealType,
      storage,
      preparedAt,
      // Règles pas chargées : on envoie la date affichée plutôt que de laisser le serveur en calculer une autre.
      expiryDate: chosenDate ?? (rules[mealType] === undefined ? estimate : null),
      ingredients: ingredients.map((food) => ({ food, quantity: partial[food.id] })),
    });
    submitting.current = false;
    onState({ saving: false, error: result.ok ? null : result.error });
    if (!result.ok) return;

    onCreated();
    const saved = result.data?.expiry_date ?? expiry;
    toast({
      message: `Plat ${storage === "fridge" ? "créé" : "au congélateur"} : ${capitalize(parsedName.data)}, jusqu'au ${formatExpiry(saved, today)}`,
    });
  };

  return (
    <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-5">
      {hasExpired ? (
        <section aria-label="Date dépassée" className="rounded-card border border-line bg-sunken px-3.5 pt-3 pb-1">
          <div className="flex items-start gap-2.5">
            <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" className="mt-px shrink-0 text-urgent" />
            <div className="min-w-0 text-body">
              <p className="font-medium">
                {expired.length === 1 ? "Un ingrédient a dépassé sa date" : `${expired.length} ingrédients ont dépassé leur date`}
              </p>
              <p className="mt-0.5 wrap-break-word">
                {expired.map((f) => `${f.name} (${formatExpiry(f.expiry_date, today)})`).join(", ")}. La cuisson ne rend pas
                sûr un aliment périmé. Si c&apos;est une date « à consommer jusqu&apos;au », mieux vaut le jeter.
              </p>
            </div>
          </div>
          <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2.5 py-2 text-body">
            <input
              ref={expiredCheckbox}
              type="checkbox"
              checked={expiredChecked}
              onChange={(e) => {
                setExpiredChecked(e.target.checked);
                onState({ saving: false, error: null });
              }}
              className="mx-px size-4.5 shrink-0 accent-accent"
            />
            J&apos;ai vérifié, je l&apos;utilise quand même
          </label>
        </section>
      ) : null}

      <Input
        ref={nameInput}
        label="Nom du plat"
        placeholder="Ex. : Carbonara"
        value={name}
        onChange={(e) => {
          setName(e.target.value);
          setNameError(null);
        }}
        error={nameError}
        maxLength={120}
        autoComplete="off"
        autoCapitalize="sentences"
        enterKeyHint="done"
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          // Entrée ferme le clavier : la date se relit avant de créer.
          e.preventDefault();
          e.currentTarget.blur();
        }}
      />

      <Select
        label="Type de plat"
        value={mealType}
        onChange={(e) => setChosenType(e.target.value as MealType)}
        hint={chosenType ? undefined : "Proposé d'après le nom et les ingrédients. Change-le si besoin."}
      >
        {MEAL_TYPES.map((type) => (
          <option key={type} value={type}>
            {MEAL_TYPE_LABELS[type]} · {mealDays(type, rules, storage)} j
          </option>
        ))}
      </Select>

      <div className="flex flex-col gap-1">
        <span className="text-meta font-medium">Rangement</span>
        <ZoneChips
          only={MEAL_ZONES}
          value={storage}
          onSelect={(next) => {
            if (next === storage) return;
            setStorage(next);
            // Une date choisie pour le congélateur serait dangereuse au frigo : on repart de l'estimation.
            setChosenDate(null);
          }}
        />
      </div>

      <section aria-label="Date limite du plat" className="flex flex-col gap-2">
        <div className="rounded-card border border-l-[3px] border-line border-l-meal px-3.5 py-3" aria-live="polite">
          <p className="text-meta font-medium text-meal">
            {chosenDate ? "Date que tu as choisie" : "Date estimée après préparation"}
          </p>
          <p className="mt-0.5 font-serif text-[22px] leading-7 font-medium first-letter:uppercase">
            {formatLongDate(expiry)}
          </p>
          <p className="mt-1 text-meta text-ink-muted">
            {chosenDate
              ? `Estimation pour ce type de plat : ${formatLongDate(estimate)}.${
                  chosenDate > estimate ? " Au-delà, le risque augmente." : ""
                }`
              : `Préparé ${madeYesterday ? "hier" : "aujourd'hui"}, ${
                  days === 0 ? "à finir le jour même" : `${plural(days, "jour")} ${zoneOf(storage).at} pour ce type de plat`
                }.`}
          </p>
        </div>
        <DateChips
          value={expiry}
          today={today}
          min={today}
          label="Date limite du plat"
          shortcuts={storage === "freezer" ? FREEZER_DATE_SHORTCUTS : MEAL_DATE_SHORTCUTS}
          proposal={{ label: "Estimée", date: estimate }}
          proposalSelected={chosenDate === null}
          onSelectProposal={() => setChosenDate(null)}
          onSelect={(date) => setChosenDate(date)}
        />
        <div role="group" aria-label="Jour de préparation" className="flex items-center gap-2 py-1">
          <span className="mr-1 text-meta text-ink-muted">Préparé</span>
          <Chip selected={!madeYesterday} onClick={() => setMadeYesterday(false)}>
            Aujourd&apos;hui
          </Chip>
          <Chip selected={madeYesterday} onClick={() => setMadeYesterday(true)}>
            Hier
          </Chip>
        </div>
      </section>

      <section aria-label="Ingrédients utilisés">
        <h3 className="section-title">Ingrédients utilisés</h3>
        <ul className="divide-y divide-line">
          {ingredients.map((food) => (
            <IngredientRow
              key={food.id}
              food={food}
              today={today}
              used={partial[food.id]}
              onUsed={(quantity) =>
                setPartial((current) => {
                  const next = { ...current };
                  if (quantity === null) delete next[food.id];
                  else next[food.id] = quantity;
                  return next;
                })
              }
            />
          ))}
        </ul>
        <p className="mt-1 text-meta text-ink-muted">
          Ils ne sont plus en stock, mais restent dans l&apos;historique.
          {ingredients.some((f) => f.quantity === null)
            ? " Pour garder un reste, indique d'abord la quantité dans la fiche de l'aliment."
            : ""}
        </p>
      </section>

      <div className="flex items-start gap-2.5 rounded-card bg-sunken px-3.5 py-3 text-meta">
        <Info size={18} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-muted" />
        <p className="min-w-0">
          Laisse refroidir, puis {storage === "freezer" ? "congèle" : "range au frigo"} dans les 2 heures. La date est une estimation, pas une garantie : au
          moindre doute, ne le mange pas.
          {leftovers.length > 0
            ? ` Attention, ${leftovers.map((f) => f.name).join(", ")} était déjà cuisiné : le réchauffer ne repousse pas sa date (${leftovers
                .map((f) => formatExpiry(f.expiry_date, today))
                .join(", ")}).`
            : ""}
        </p>
      </div>
    </form>
  );
}

function IngredientRow({
  food,
  today,
  used,
  onUsed,
}: {
  food: FoodWithUrgency;
  today: IsoDate;
  used: number | undefined;
  onUsed: (quantity: number | null) => void;
}) {
  const part = partialUse(food.quantity, stepFor(food.unit));
  return (
    <li className="flex flex-col gap-2 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-baseline gap-2">
            <span className="truncate text-item font-medium">{food.name}</span>
            {food.quantity !== null ? (
              <span className="shrink-0 text-meta text-ink-muted tabular">{formatQuantity(food.quantity, food.unit)}</span>
            ) : null}
          </p>
          <IngredientDate date={food.expiry_date} source={food.expiry_source} today={today} flagExpired />
        </div>
        {part ? (
          <Chip
            selected={used !== undefined}
            aria-label={`Il en reste : ${food.name}`}
            onClick={() => onUsed(used === undefined ? part.initial : null)}
          >
            Il en reste
          </Chip>
        ) : null}
      </div>
      {part && used !== undefined && food.quantity !== null ? (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 text-meta text-ink-muted">
            Quantité utilisée
            <br />
            Reste {formatQuantity(food.quantity - used, food.unit)} {zoneOf(food.storage).at}
          </p>
          <Stepper
            label={`Quantité utilisée : ${food.name}`}
            value={used}
            unit={food.unit}
            step={part.step}
            max={part.max}
            onChange={(value) => onUsed(value ?? part.step)}
          />
        </div>
      ) : null}
    </li>
  );
}
