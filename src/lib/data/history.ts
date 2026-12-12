import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { addDays, formatLongDate, parseIsoDate, todayInZone, type IsoDate } from "@/lib/dates";
import type { FoodConsumption } from "./types";

export type HistoryAction = FoodConsumption["action"];
export type HistoryFilter = HistoryAction | "all";

/** Les contraintes nommées lèvent toute ambiguïté entre relations pour PostgREST. */
const COLUMNS =
  "id, food_id, food_name, food_kind, action, quantity, unit, user_id, occurred_at, author:profiles!food_consumptions_user_id_fkey(display_name), food:foods!food_consumptions_food_fk(status, closed_at, storage), meal:prepared_meals!food_consumptions_meal_fk(food:foods!prepared_meals_food_fk(name))" as const;

const query = (supabase: SupabaseClient<Database>, householdId: string) =>
  supabase.from("food_consumptions").select(COLUMNS).eq("household_id", householdId);

export type HistoryEntry = NonNullable<Awaited<ReturnType<typeof query>>["data"]>[number];

export type HistoryPage = { entries: HistoryEntry[]; hasMore: boolean };

/**
 * Une page d'historique, du plus récent au plus ancien. Le curseur porte sur
 * (occurred_at, id) : tous les ingrédients d'un plat ont le même horodatage, la
 * date seule en sauterait au passage d'une page à l'autre.
 */
export async function fetchHistory(
  supabase: SupabaseClient<Database>,
  householdId: string,
  { filter, limit, after }: { filter: HistoryFilter; limit: number; after?: Pick<HistoryEntry, "id" | "occurred_at"> },
): Promise<HistoryPage> {
  let request = query(supabase, householdId);
  if (filter !== "all") request = request.eq("action", filter);
  if (after) {
    request = request.or(
      `occurred_at.lt."${after.occurred_at}",and(occurred_at.eq."${after.occurred_at}",id.lt.${after.id})`,
    );
  }
  const { data, error } = await request
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit + 1);
  if (error) throw error;
  return { entries: data.slice(0, limit), hasMore: data.length > limit };
}

/**
 * Miroir des conditions de `restore_food` : l'aliment existe encore, n'a pas
 * servi à un plat et, s'il n'est plus en stock, c'est cette ligne qui l'a fermé.
 */
export function isRestorable(
  entry: Pick<HistoryEntry, "action" | "occurred_at"> & {
    food: Pick<NonNullable<HistoryEntry["food"]>, "status" | "closed_at"> | null;
  },
): boolean {
  if (entry.action === "used_in_meal" || !entry.food) return false;
  const { status, closed_at } = entry.food;
  if (status === "active") return true;
  // consume_food écrit closed_at et occurred_at dans la même transaction : même now().
  return status !== "used_in_meal" && closed_at === entry.occurred_at;
}

export type HistoryDay<T> = { date: IsoDate; entries: T[] };

/** Regroupe par jour, dans le fuseau du foyer, sans changer l'ordre. */
export function groupByDay<T extends { occurred_at: string }>(entries: readonly T[], timezone: string): HistoryDay<T>[] {
  const days: HistoryDay<T>[] = [];
  for (const entry of entries) {
    const date = todayInZone(timezone, new Date(entry.occurred_at));
    const last = days.at(-1);
    if (last?.date === date) last.entries.push(entry);
    else days.push({ date, entries: [entry] });
  }
  return days;
}

/** « Aujourd'hui », « Hier », « lundi 9 décembre », « lundi 9 décembre 2025 » (autre année). */
export function dayHeading(date: IsoDate, today: IsoDate): string {
  if (date === today) return "Aujourd'hui";
  if (date === addDays(today, -1)) return "Hier";
  const { year } = parseIsoDate(date);
  return year === parseIsoDate(today).year ? formatLongDate(date) : `${formatLongDate(date)} ${year}`;
}
