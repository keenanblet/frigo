"use client";

import { useEffect, useId, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { MealOrigin } from "@/components/meals/meal-origin";
import { useToast } from "@/components/ui/toast";
import {
  useFoodReference,
  useFoods,
  type FoodPatch,
  type FoodWithUrgency,
  type StorageLocation,
} from "@/lib/data";
import { formatLongDate, isIsoDate, longDaysLabel } from "@/lib/dates";
import { FOOD_UNITS, foodFormSchema, type FoodFormInput, type FoodFormValues } from "@/lib/schemas/food";
import { FREEZER_DATE_SHORTCUTS, MEAL_DATE_SHORTCUTS } from "@/lib/meals/meal-type";
import { movePatch, thawNote, withoutThawNote, type MovePlan } from "@/lib/storage/move";
import { DateChips } from "./date-chips";
import type { DetailMode, FoodInteractions } from "./food-interactions";
import { Stepper, stepFor } from "./stepper";
import { BLOCKED_TEXT, MOVE_ADVICE, useMoveFoods, usePlanMove } from "./use-move-foods";
import { ZoneChips } from "./zone-chips";

/**
 * Détail d'un aliment : équivalent par tap de tous les gestes de la carte
 * (consommer, jeter, modifier) plus le changement de zone et la suppression d'une
 * erreur de saisie.
 */
export function FoodDetailSheet({
  food,
  mode,
  onClose,
  interactions,
}: {
  food: FoodWithUrgency | null;
  mode: DetailMode;
  onClose: () => void;
  interactions: FoodInteractions;
}) {
  const { soonThreshold } = useFoods();
  const formId = useId();
  const [formState, setFormState] = useState({ dirty: false, saving: false });

  return (
    <Sheet
      open={food !== null}
      onClose={onClose}
      title={food?.name ?? "Aliment"}
      description={
        food ? `${longDaysLabel(food.daysLeft, soonThreshold)} · ${formatLongDate(food.expiry_date)}` : undefined
      }
      footer={
        <Button type="submit" form={formId} size="lg" fullWidth disabled={!formState.dirty} loading={formState.saving}>
          Enregistrer
        </Button>
      }
    >
      {food ? (
        <DetailBody
          key={food.id}
          food={food}
          mode={mode}
          formId={formId}
          onFormState={setFormState}
          onClose={onClose}
          interactions={interactions}
        />
      ) : null}
    </Sheet>
  );
}

function DetailBody({
  food,
  mode,
  formId,
  onFormState,
  onClose,
  interactions,
}: {
  food: FoodWithUrgency;
  mode: DetailMode;
  formId: string;
  onFormState: (state: { dirty: boolean; saving: boolean }) => void;
  onClose: () => void;
  interactions: FoodInteractions;
}) {
  const { today, updateFood, deleteFood } = useFoods();
  const { categories } = useFoodReference();
  const { toast } = useToast();
  const [part, setPart] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const planMove = usePlanMove();
  const moveFoods = useMoveFoods();
  /** Changement de zone en cours de relecture : le plan, et la date d'avant. */
  const [move, setMove] = useState<{ plan: Extract<MovePlan, { ok: true }>; from: string; refrozen: boolean } | null>(null);
  const [blocked, setBlocked] = useState<"expired" | "thawed" | null>(null);

  const form = useForm<FoodFormInput, unknown, FoodFormValues>({
    resolver: zodResolver(foodFormSchema),
    defaultValues: {
      name: food.name,
      expiryDate: food.expiry_date,
      quantity: food.quantity === null ? "" : String(food.quantity).replace(".", ","),
      unit: food.unit ?? "",
      storage: food.storage,
      categoryId: food.category_id ?? "",
    },
  });
  const { errors, isDirty, isSubmitting, dirtyFields } = form.formState;
  const expiryDate = useWatch({ control: form.control, name: "expiryDate" });
  const storage = useWatch({ control: form.control, name: "storage" });

  /** `refrozen` : l'aliment noté « décongelé » était en fait resté congelé. */
  const selectStorage = (to: StorageLocation, refrozen = false) => {
    const current = form.getValues("expiryDate");
    const from = move ? move.from : isIsoDate(current) ? current : food.expiry_date;
    const plan = planMove({ ...(refrozen ? withoutThawNote(food) : food), expiry_date: from }, to);
    if (!plan.ok) {
      setBlocked(plan.reason);
      return;
    }
    setBlocked(null);
    setMove(to === food.storage ? null : { plan, from, refrozen });
    form.setValue("storage", to, { shouldDirty: true });
    form.setValue("expiryDate", plan.date, { shouldDirty: true, shouldValidate: true });
  };

  useEffect(() => {
    onFormState({ dirty: isDirty, saving: isSubmitting });
    return () => onFormState({ dirty: false, saving: false });
  }, [isDirty, isSubmitting, onFormState]);

  const { setFocus } = form;
  useEffect(() => {
    if (mode !== "edit") return;
    // Après showModal(), qui place d'abord le focus sur « Fermer ».
    const frame = requestAnimationFrame(() => setFocus("name", { shouldSelect: true }));
    return () => cancelAnimationFrame(frame);
  }, [mode, setFocus]);

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    const patch: FoodPatch = {};
    if (dirtyFields.name) patch.name = values.name;
    if (dirtyFields.expiryDate) patch.expiry_date = values.expiryDate;
    if (dirtyFields.quantity) patch.quantity = values.quantity;
    if (dirtyFields.unit) patch.unit = values.unit;
    if (dirtyFields.categoryId) patch.category_id = values.categoryId;
    if (move) {
      Object.assign(patch, movePatch(food, values.storage, move.plan, values.expiryDate));
      if (move.refrozen) patch.notes = withoutThawNote(food).notes;
      onClose();
      await moveFoods([{ food, patch }], values.storage);
      return;
    }
    const result = await updateFood(food.id, patch);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClose();
    toast({ message: "Modification enregistrée" });
  });

  // Une quantité supérieure à un pas peut se consommer en partie.
  const divisible = food.quantity !== null && food.quantity > stepFor(food.unit);
  const amount = food.quantity === null ? null : Math.min(part ?? food.quantity, food.quantity);
  const quantity = amount !== null && food.quantity !== null && amount < food.quantity ? amount : undefined;

  const closeFood = (action: "consume" | "discard") => {
    onClose();
    interactions[action]([food], quantity);
  };

  const remove = async () => {
    onClose();
    const result = await deleteFood(food.id);
    toast(
      result.ok ? { message: `Supprimé : ${food.name}` } : { tone: "error", message: result.error },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <section aria-label="Retirer du stock" className="flex flex-col gap-3">
        {divisible ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-body">Quantité à retirer</span>
            <Stepper
              label="Quantité à retirer"
              value={amount}
              unit={food.unit}
              max={food.quantity ?? undefined}
              onChange={(v) => setPart(v)}
            />
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => closeFood("consume")}>
            Consommé
          </Button>
          <Button variant="danger" onClick={() => closeFood("discard")}>
            Jeté
          </Button>
        </div>
      </section>

      {food.kind === "prepared_meal" ? <MealOrigin foodId={food.id} today={today} /> : null}

      <form
        id={formId}
        onSubmit={onSubmit}
        noValidate
        aria-label="Modifier l'aliment"
        className="flex flex-col gap-4 border-t border-line pt-4"
      >
        <Input
          label="Nom"
          autoComplete="off"
          autoCapitalize="sentences"
          enterKeyHint="done"
          error={errors.name?.message}
          {...form.register("name")}
        />
        <div className="flex flex-col gap-1">
          <span className="text-meta font-medium">Rangement</span>
          <ZoneChips value={storage} onSelect={(to) => selectStorage(to)} />
          <div aria-live="polite" className="text-meta">
            {blocked ? (
              <p className="text-urgent">{BLOCKED_TEXT[blocked]}</p>
            ) : move && move.plan.effect !== "none" ? (
              <p>{MOVE_ADVICE[move.plan.effect]}</p>
            ) : thawNote(food) ? (
              <p className="text-ink-muted">{thawNote(food)} Ça ne se recongèle pas.</p>
            ) : null}
          </div>
          {blocked === "thawed" ? (
            <button
              type="button"
              onClick={() => selectStorage("freezer", true)}
              className="inline-flex h-11 items-center self-start text-meta font-medium underline underline-offset-4"
            >
              C&apos;était une erreur, il est resté congelé
            </button>
          ) : null}
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-meta font-medium">À consommer jusqu&apos;au</span>
          <DateChips
            value={isIsoDate(expiryDate) ? expiryDate : food.expiry_date}
            today={today}
            shortcuts={
              storage === "freezer"
                ? FREEZER_DATE_SHORTCUTS
                : food.kind === "prepared_meal" || move?.plan.effect === "thaw"
                  ? MEAL_DATE_SHORTCUTS
                  : undefined
            }
            proposal={move?.plan.source ? { label: "Estimée", date: move.plan.date } : null}
            proposalSelected={Boolean(move?.plan.source) && expiryDate === move?.plan.date}
            onSelectProposal={() => {
              if (move) form.setValue("expiryDate", move.plan.date, { shouldDirty: true, shouldValidate: true });
            }}
            onSelect={(date) => form.setValue("expiryDate", date, { shouldDirty: true, shouldValidate: true })}
          />
          {errors.expiryDate ? <p className="text-meta text-urgent">{errors.expiryDate.message}</p> : null}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Quantité"
            inputMode="decimal"
            autoComplete="off"
            placeholder="Facultatif"
            enterKeyHint="done"
            error={errors.quantity?.message}
            {...form.register("quantity")}
          />
          <Select label="Unité" {...form.register("unit")}>
            <option value="">Sans unité</option>
            {food.unit && !FOOD_UNITS.some((u) => u === food.unit) ? <option>{food.unit}</option> : null}
            {FOOD_UNITS.map((unit) => (
              <option key={unit}>{unit}</option>
            ))}
          </Select>
        </div>
        <Select label="Catégorie" {...form.register("categoryId")}>
          <option value="">Sans catégorie</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        {error ? (
          <p role="alert" className="text-body text-urgent">
            {error}
          </p>
        ) : null}
      </form>

      <section aria-label="Supprimer" className="border-t border-line pt-2">
        {confirmDelete ? (
          <div className="flex flex-col gap-3 pt-2">
            <p className="text-body">Supprimer définitivement ? Il ne restera aucune trace dans l&apos;historique.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="secondary" autoFocus onClick={() => setConfirmDelete(false)}>
                Garder
              </Button>
              <Button variant="danger" onClick={remove}>
                Supprimer
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" className="-ml-4 text-ink-muted" onClick={() => setConfirmDelete(true)}>
            Supprimer (erreur de saisie)
          </Button>
        )}
      </section>
    </div>
  );
}
