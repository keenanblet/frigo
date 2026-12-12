import type { ExpirySource, Food, FoodPatch, StorageLocation } from "@/lib/data/types";
import { addDays, parseIsoDate, type IsoDate } from "@/lib/dates";
import { freezerDays, THAWED_DAYS, type ZoneDays } from "./shelf-life";

const THAWED = /Décongelé le \d{2}\/\d{2}\/\d{4}\./;
const NOTES_MAX = 500;

/** Vrai si l'aliment est déjà sorti du congélateur : il ne doit pas y retourner. */
export const wasThawed = (food: { notes?: string | null }): boolean => THAWED.test(food.notes ?? "");

function withThawNote(notes: string | null, today: IsoDate): string {
  const { year, month, day } = parseIsoDate(today);
  const mark = `Décongelé le ${String(day).padStart(2, "0")}/${String(month).padStart(2, "0")}/${year}.`;
  const rest = (notes ?? "").replace(THAWED, "").trim();
  return (rest ? `${mark} ${rest}` : mark).slice(0, NOTES_MAX);
}

export type MovableFood = Pick<Food, "storage" | "expiry_date" | "kind" | "notes">;

export type MovePlan =
  /** Congeler ne rend pas consommable un produit périmé, et un produit décongelé ne se recongèle pas. */
  | { ok: false; reason: "expired" | "thawed" }
  | {
      ok: true;
      date: IsoDate;
      /** Origine de la date proposée ; absente : la date d'avant est gardée telle quelle. */
      source?: ExpirySource;
      effect: "freeze" | "thaw" | "none";
      notes?: string | null;
    };

/**
 * Ce que devient la date limite d'un aliment qu'on change de zone. Simple
 * proposition, à montrer avant d'enregistrer.
 */
export function planMove(
  food: MovableFood,
  to: StorageLocation,
  { today, categorySlug, rules }: { today: IsoDate; categorySlug: string | null; rules: ZoneDays },
): MovePlan {
  const keep = { ok: true, date: food.expiry_date, effect: "none" } as const;
  if (to === food.storage) return keep;

  if (to === "freezer") {
    if (food.expiry_date < today) return { ok: false, reason: "expired" };
    if (wasThawed(food)) return { ok: false, reason: "thawed" };
    const category = food.kind === "prepared_meal" ? "plats-prepares" : categorySlug;
    const date = addDays(today, freezerDays({ categorySlug: category, rules }));
    // Congeler n'abrège pas la vie d'un produit sec.
    return date > food.expiry_date
      ? { ok: true, date, source: "estimated_rule", effect: "freeze" }
      : { ...keep, effect: "freeze" };
  }

  if (food.storage === "freezer") {
    const notes = withThawNote(food.notes, today);
    const date = addDays(today, THAWED_DAYS);
    // Une date déjà plus proche, ou dépassée, n'est jamais repoussée.
    return date < food.expiry_date
      ? { ok: true, date, source: "estimated_rule", effect: "thaw", notes }
      : { ...keep, effect: "thaw", notes };
  }

  return keep;
}

/** Marque « Décongelé le … » portée par l'aliment, s'il y en a une. */
export const thawNote = (food: { notes?: string | null }): string | null => THAWED.exec(food.notes ?? "")?.[0] ?? null;

/** Même aliment sans cette marque : il n'avait en fait jamais quitté le congélateur. */
export const withoutThawNote = <T extends { notes: string | null }>(food: T): T => ({
  ...food,
  notes: (food.notes ?? "").replace(THAWED, "").trim() || null,
});

/**
 * Modification à enregistrer, une fois la date relue : `date` est celle du plan ou
 * celle que l'utilisateur a préférée.
 */
export function movePatch(
  food: MovableFood,
  to: StorageLocation,
  plan: Extract<MovePlan, { ok: true }>,
  date: IsoDate,
): FoodPatch {
  const patch: FoodPatch = { storage: to };
  if (date !== food.expiry_date) patch.expiry_date = date;
  const source = date === plan.date ? plan.source : "manual";
  if (source) patch.expiry_source = source;
  if (plan.notes !== undefined) patch.notes = plan.notes;
  return patch;
}

/** Modification inverse, pour « Annuler ». */
export function revertPatch(food: Food, patch: FoodPatch): FoodPatch {
  const before: FoodPatch = { expiry_source: food.expiry_source };
  for (const key of Object.keys(patch) as (keyof FoodPatch)[]) Object.assign(before, { [key]: food[key] });
  return before;
}
