import type { ExpirySource, StorageLocation } from "@/lib/data/types";
import { daysLeft, type IsoDate } from "@/lib/dates";
import { wasThawed } from "@/lib/storage/move";
import type { ZoneDays } from "@/lib/storage/shelf-life";
import { CATALOG } from "./foods";
import { foodKey } from "./normalize";

export type FoodSuggestion = {
  name: string;
  /** Slug (base locale) ou id (historique) de la catégorie. */
  categorySlug: string | null;
  categoryId: string | null;
  /** Zone habituelle, `null` si inconnue. */
  storage: StorageLocation | null;
  /** Durée habituelle en jours dans chaque zone connue. */
  days: ZoneDays;
  source: "history" | "catalog";
};

type Candidate = FoodSuggestion & { keys: string[]; weight: number };

/** Qualité de la correspondance ; plus petit = meilleur. */
const EXACT = 0;
const PREFIX = 1;
const WORD = 2;
const INSIDE = 3;
const FUZZY = 4;
type Tier = typeof EXACT | typeof PREFIX | typeof WORD | typeof INSIDE | typeof FUZZY;

const catalogCandidates: Candidate[] = CATALOG.map((food, index) => ({
  name: food.name,
  categorySlug: food.category,
  categoryId: null,
  storage: food.storage,
  days: food.days,
  source: "catalog",
  keys: [food.name, ...food.aliases].map(foodKey),
  weight: -index,
}));
const catalogByKey = new Map(catalogCandidates.flatMap((food) => food.keys.map((key) => [key, food] as const)));

// --- Historique du foyer ------------------------------------------------------

export type HistoryRow = {
  name: string;
  category_id: string | null;
  expiry_date: IsoDate;
  created_at: string;
  storage?: StorageLocation;
  expiry_source?: ExpirySource;
  notes?: string | null;
};

/**
 * Durée à retenir pour la zone où se trouve l'aliment. Un aliment congelé en cours
 * de route ou décongelé a une date recalculée, sans rapport avec sa durée normale.
 */
function learnedDays(row: HistoryRow): ZoneDays {
  const storage = row.storage ?? "fridge";
  const days = daysLeft(row.expiry_date, row.created_at.slice(0, 10));
  const recomputed = wasThawed(row) || (storage === "freezer" && row.expiry_source === "estimated_rule");
  return days >= 0 && days <= 365 && !recomputed ? { [storage]: days } : {};
}

/**
 * Regroupe les aliments déjà saisis par nom : fréquence, dernière orthographe,
 * dernière catégorie et durée réellement choisie la dernière fois, zone par zone.
 *
 * Côté zone, seul « Placards » s'apprend : le frigo est la valeur par défaut, donc
 * ne dit rien, et avoir congelé un poulet une fois ne destine pas le suivant au
 * congélateur.
 */
export function buildHistory(rows: readonly HistoryRow[]): Candidate[] {
  const byKey = new Map<string, Candidate>();
  const sorted = [...rows].sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const row of sorted) {
    const key = foodKey(row.name);
    if (!key) continue;
    const known = byKey.get(key);
    if (known) {
      known.weight += 1;
      known.days = { ...learnedDays(row), ...known.days };
      continue;
    }
    byKey.set(key, {
      name: row.name,
      categorySlug: null,
      categoryId: row.category_id,
      storage: row.storage === "pantry" ? "pantry" : (catalogByKey.get(key)?.storage ?? null),
      days: learnedDays(row),
      source: "history",
      keys: [key],
      weight: 1,
    });
  }
  return [...byKey.values()];
}

export type FoodHistory = ReturnType<typeof buildHistory>;

// --- Recherche ----------------------------------------------------------------

const toSuggestion = ({ name, categorySlug, categoryId, storage, days, source }: Candidate): FoodSuggestion => ({
  name,
  categorySlug,
  categoryId,
  storage,
  days,
  source,
});

/** Au plus une lettre ajoutée, oubliée, remplacée ou inversée. */
function isOneTypoAway(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)) return true;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}

function matchKey(query: string, key: string): Tier | null {
  if (key === query) return EXACT;
  if (key.startsWith(query)) return PREFIX;
  if (key.includes(` ${query}`)) return WORD;
  if (query.length >= 3 && key.includes(query)) return INSIDE;
  if (
    query.length >= 4 &&
    [query.length - 1, query.length, query.length + 1].some((n) => n <= key.length && isOneTypoAway(query, key.slice(0, n)))
  ) {
    return FUZZY;
  }
  return null;
}

function bestTier(query: string, candidate: Candidate): Tier | null {
  let best: Tier | null = null;
  for (const key of candidate.keys) {
    const tier = matchKey(query, key);
    if (tier !== null && (best === null || tier < best)) best = tier;
  }
  return best;
}

export type SuggestResult = {
  suggestions: FoodSuggestion[];
  /**
   * Vrai si Entrée doit accepter la première suggestion : le texte est le début
   * (ou la totalité) de son nom. Sinon Entrée garde le texte tel quel.
   */
  acceptFirst: boolean;
};

export function suggestFoods(text: string, history: FoodHistory, limit = 3): SuggestResult {
  const query = foodKey(text);
  if (query.length < 2) return { suggestions: [], acceptFirst: false };

  const matches: { candidate: Candidate; tier: Tier }[] = [];
  for (const candidate of [...history, ...catalogCandidates]) {
    const tier = bestTier(query, candidate);
    if (tier !== null) matches.push({ candidate, tier });
  }
  matches.sort(
    (a, b) =>
      a.tier - b.tier ||
      Number(b.candidate.source === "history") - Number(a.candidate.source === "history") ||
      b.candidate.weight - a.candidate.weight,
  );

  const seen = new Set<string>();
  const suggestions: FoodSuggestion[] = [];
  let firstTier: Tier | null = null;
  for (const { candidate, tier } of matches) {
    const key = foodKey(candidate.name);
    if (seen.has(key)) continue;
    seen.add(key);
    firstTier ??= tier;
    suggestions.push(toSuggestion(candidate));
    if (suggestions.length === limit) break;
  }
  return { suggestions, acceptFirst: firstTier !== null && firstTier <= PREFIX };
}

const LONG_LIFE_DAYS = 14;
/** Précisions qui ne changent pas la nature d'un produit sec. */
const PLAIN_WORDS = new Set(["bio", "complet", "complète", "blanc", "blanche", "sans", "gluten"].map(foodKey));

const isVariant = (query: string, key: string, { storage, days }: Candidate): boolean =>
  query.startsWith(`${key} `) &&
  (storage !== "pantry" ||
    Math.max(0, ...Object.values(days)) <= LONG_LIFE_DAYS ||
    query
      .slice(key.length + 1)
      .split(" ")
      .every((word) => PLAIN_WORDS.has(word)));

/**
 * Catégorie, zone et durée déduites d'un nom libre : l'aliment connu le plus long
 * par lequel il commence (« crème épaisse bio » → Crème), mot entier uniquement.
 * Pour un produit sec, la suite doit être anodine : « riz bio » reste du riz, mais
 * « riz cantonais » est un plat, qui ne se garde pas un an.
 */
export function guessFood(text: string, history: FoodHistory): FoodSuggestion | null {
  const query = foodKey(text);
  if (!query) return null;
  let best: { candidate: Candidate; length: number } | null = null;
  for (const candidate of [...history, ...catalogCandidates]) {
    for (const key of candidate.keys) {
      if (key.length > (best?.length ?? 0) && (query === key || isVariant(query, key, candidate))) {
        best = { candidate, length: key.length };
      }
    }
  }
  if (!best) return null;
  return toSuggestion(best.candidate);
}
