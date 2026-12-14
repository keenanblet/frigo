import assert from "node:assert/strict";
import { test } from "node:test";
import { basketStorage, parseBasket } from "../basket/basket-store";
import { inferFood } from "../catalog/infer";
import { buildHistory, guessFood } from "../catalog/suggest";
import { categoryRules } from "../conservation-seed.test-helper";
import type { StorageLocation } from "../data/types";
import { daysLeft, formatExpiry, longDaysLabel, NO_DATE, urgencyOf } from "../dates";
import { movePatch, planMove, withoutThawNote, type MovableFood, type MovePlan } from "./move";
import { FREEZER_DAYS } from "./shelf-life";
import { ZONES, zoneFromSlug } from "./zones";

const TODAY = "2026-12-12";
const NONE = buildHistory([]);

const infer = (name: string, history = NONE) => {
  const food = guessFood(name, history);
  return inferFood({ name, food, categorySlug: food?.categorySlug ?? null });
};
const rulesOf = (slug: string) =>
  Object.fromEntries(
    ZONES.flatMap(({ id }) => {
      const days = categoryRules(id).get(slug);
      return days === undefined ? [] : [[id, days]];
    }),
  );

test("zone déduite de l'aliment", () => {
  const expected: Record<StorageLocation, string[]> = {
    freezer: ["Glace", "Pizza surgelée", "poulet surgelé", "haricots verts surgelés", "steaks congelés"],
    pantry: ["pâtes", "spaghetti", "riz", "riz basmati", "riz bio", "thon en boîte", "petits pois en conserve", "farine", "Pain"],
    fridge: ["lait", "poulet", "pâtes fraîches", "riz cuit", "riz cantonais", "pâtes carbo", "poulet décongelé", "truc inconnu"],
  };
  for (const { id } of ZONES) for (const name of expected[id]) assert.equal(infer(name).storage, id, name);
});

test("zone d'un aliment inconnu : celle de la catégorie choisie", () => {
  const zone = (name: string, categorySlug: string, categoryChosen = true) =>
    inferFood({ name, food: guessFood(name, NONE), categorySlug, categoryChosen }).storage;
  assert.equal(zone("Truc", "surgeles"), "freezer");
  assert.equal(zone("Truc", "boulangerie"), "pantry");
  assert.equal(zone("Truc", "viandes"), "fridge");
  assert.equal(zone("Poulet", "surgeles"), "freezer");
  assert.equal(zone("Riz", "autres"), "pantry");
});

test("le foyer apprend les placards, pas le congélateur", () => {
  const row = { name: "Oignons", category_id: null, expiry_date: "2026-12-30", created_at: "2026-12-10T10:00:00Z" };
  assert.equal(infer("oignons", buildHistory([{ ...row, storage: "pantry" }])).storage, "pantry");
  assert.equal(infer("oignons", buildHistory([{ ...row, storage: "freezer" }])).storage, "fridge");
  // Avant les zones, tout était enregistré au frigo : cela ne dit rien.
  assert.equal(infer("riz", buildHistory([{ ...row, name: "Riz", storage: "fridge" }])).storage, "pantry");
});

test("date « Auto » : elle suit la zone", () => {
  const chicken = infer("poulet");
  assert.equal(chicken.daysIn("fridge", rulesOf("volailles")), 1);
  assert.equal(chicken.daysIn("freezer", rulesOf("volailles")), FREEZER_DAYS.volailles);
  assert.equal(chicken.daysIn("freezer", { freezer: 20 }), 20); // la règle en base l'emporte
  assert.equal(chicken.daysIn("pantry", rulesOf("volailles")), 1);
  // Des pâtes au frigo sont sans doute cuites ; un surgelé y décongèle.
  assert.equal(infer("pâtes").daysIn("fridge", rulesOf("autres")), 3);
  assert.equal(infer("glace").daysIn("fridge", rulesOf("surgeles")), 1);
  assert.equal(infer("haricots verts surgelés").daysIn("fridge", rulesOf("legumes")), 1);
  assert.equal(infer("truc inconnu").daysIn("fridge", {}), null);
  assert.equal(infer("truc inconnu").daysIn("freezer", {}), 30);
});

test("durées au congélateur : jamais plus que la règle SQL des surgelés", () => {
  const max = categoryRules("freezer").get("surgeles");
  assert.ok(max);
  for (const [slug, days] of Object.entries(FREEZER_DAYS)) assert.ok(days <= max, slug);
});

const food = (patch: Partial<MovableFood> = {}): MovableFood => ({
  storage: "fridge",
  expiry_date: "2026-12-14",
  kind: "item",
  notes: null,
  ...patch,
});
const plan = (item: MovableFood, to: StorageLocation, categorySlug: string | null = "viandes") =>
  planMove(item, to, { today: TODAY, categorySlug, rules: {} });
const accepted = (result: MovePlan) => {
  assert.ok(result.ok);
  return result;
};

test("vers le congélateur : nouvelle date estimée", () => {
  const { date, source, effect } = accepted(plan(food(), "freezer"));
  assert.deepEqual([date, source, effect], ["2027-02-10", "estimated_rule", "freeze"]);
  assert.equal(accepted(plan(food({ kind: "prepared_meal" }), "freezer", "viandes")).date, "2027-01-11");
  // le jour même est encore bon ; un produit sec garde sa date plus lointaine
  assert.ok(plan(food({ expiry_date: TODAY }), "freezer").ok);
  const flour = accepted(plan(food({ storage: "pantry", expiry_date: "2027-12-01" }), "freezer"));
  assert.deepEqual([flour.date, flour.source], ["2027-12-01", undefined]);
});

test("vers le congélateur : refusé si périmé ou déjà décongelé", () => {
  assert.deepEqual(plan(food({ expiry_date: "2026-12-11" }), "freezer"), { ok: false, reason: "expired" });
  const thawed = { ...food(), notes: "Décongelé le 12/12/2026." };
  assert.deepEqual(plan(thawed, "freezer"), { ok: false, reason: "thawed" });
  assert.ok(plan(withoutThawNote(thawed), "freezer").ok);
});

test("sortie du congélateur : demain, sans jamais repousser une date plus proche", () => {
  for (const to of ["fridge", "pantry"] as const) {
    const out = accepted(plan(food({ storage: "freezer", expiry_date: "2027-02-10", notes: "Bio" }), to));
    assert.deepEqual([out.date, out.source, out.notes], ["2026-12-13", "estimated_rule", "Décongelé le 12/12/2026. Bio"]);
  }
  const late = accepted(plan(food({ storage: "freezer", expiry_date: "2026-12-01" }), "fridge"));
  assert.deepEqual([late.date, late.source], ["2026-12-01", undefined]);
});

test("entre frigo et placards : date gardée", () => {
  assert.deepEqual(plan(food(), "pantry"), { ok: true, date: "2026-12-14", effect: "none" });
  assert.deepEqual(plan(food({ storage: "pantry" }), "fridge"), { ok: true, date: "2026-12-14", effect: "none" });
});

test("enregistrement : estimation acceptée, date choisie ou date gardée", () => {
  const item = food();
  const freeze = accepted(plan(item, "freezer"));
  assert.deepEqual(movePatch(item, "freezer", freeze, freeze.date), {
    storage: "freezer",
    expiry_date: "2027-02-10",
    expiry_source: "estimated_rule",
  });
  assert.equal(movePatch(item, "freezer", freeze, "2027-01-15").expiry_source, "manual");
  const shelf = accepted(plan(item, "pantry"));
  assert.deepEqual(movePatch(item, "pantry", shelf, shelf.date), { storage: "pantry" });
});

test("ancien panier, sans zone : toujours lisible", () => {
  const old = {
    id: "7f3b1c52-8a0e-4b5e-9d52-0d5c6a1f2b34",
    name: "Lait",
    categoryId: null,
    expiryDate: "2026-12-17",
    expirySource: "estimated_rule",
    quantity: null,
    unit: null,
  };
  const items = parseBasket(JSON.stringify([old, { ...old, storage: "cave" }, { ...old, storage: "pantry" }, { name: "illisible" }]));
  assert.equal(items.length, 3);
  assert.equal(basketStorage(items[0], "produits-laitiers"), "fridge");
  assert.equal(basketStorage(items[0], "surgeles"), "freezer"); // comme avant les zones
  assert.equal(basketStorage(items[1], null), "fridge");
  assert.equal(basketStorage(items[2], "surgeles"), "pantry");
});

test("sans date : jamais urgent, gardé au congélateur, mais daté une fois décongelé", () => {
  const days = daysLeft(NO_DATE, TODAY);
  assert.equal(urgencyOf(days), "ok");
  assert.equal(longDaysLabel(days), "Sans date limite");
  assert.equal(formatExpiry(NO_DATE, TODAY), "sans date");
  assert.equal(accepted(plan(food({ storage: "pantry", expiry_date: NO_DATE }), "freezer")).date, NO_DATE);
  assert.equal(accepted(plan(food({ storage: "freezer", expiry_date: NO_DATE }), "fridge")).date, "2026-12-13");
  // Le foyer n'en retient pas une durée absurde.
  const row = { name: "Riz", category_id: null, expiry_date: NO_DATE, created_at: "2026-12-10T10:00:00Z", storage: "pantry" as const };
  assert.deepEqual(buildHistory([row])[0].days, {});
});

test("zone dans l'adresse", () => {
  assert.equal(zoneFromSlug("congelateur"), "freezer");
  assert.equal(zoneFromSlug("cave"), null);
  assert.equal(zoneFromSlug(null), null);
});
