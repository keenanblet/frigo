import { readdirSync, readFileSync } from "node:fs";
import type { StorageLocation } from "@/lib/data/types";

/**
 * Règles de conservation globales, lues dans les migrations SQL (tests
 * uniquement) : la base reste la seule référence, rien n'est recopié ici.
 */
const migrations = new URL("../../supabase/migrations/", import.meta.url);
const sql = readdirSync(migrations)
  .filter((file) => file.endsWith(".sql"))
  .sort()
  .map((file) => readFileSync(new URL(file, migrations), "utf8"))
  .join("\n");

function rules(key: RegExp, storage: string): Map<string, number> {
  const row = new RegExp(`\\('(${key.source})',\\s*'${storage}',\\s*(\\d+),`, "g");
  return new Map([...sql.matchAll(row)].map((m) => [m[1], Number(m[2])]));
}

/** Slug de catégorie → jours dans la zone. */
export const categoryRules = (storage: StorageLocation = "fridge") => rules(/[a-z0-9-]+/, storage);

/** Type de plat → jours dans la zone après préparation. */
export const mealRules = (storage: StorageLocation = "fridge") => rules(/[a-z_]+/, storage);
