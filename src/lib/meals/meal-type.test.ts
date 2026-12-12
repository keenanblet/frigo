import assert from "node:assert/strict";
import { test } from "node:test";
import { mealRules } from "../conservation-seed.test-helper";
import { DEFAULT_MEAL_DAYS, estimateExpiry, guessMealType, mealDays, partialUse } from "./meal-type";

const lardons = { name: "Lardons", categorySlug: "charcuterie" };
const creme = { name: "Crème", categorySlug: "produits-laitiers" };
const pates = { name: "Pâtes fraîches", categorySlug: "traiteur" };
const poulet = { name: "Blancs de poulet", categorySlug: "volailles" };
const poireaux = { name: "Poireaux", categorySlug: "legumes" };
const guess = (name: string, ingredients = [lardons, creme, pates]) => guessMealType(name, ingredients, {});

test("durées de repli identiques aux règles SQL", () => {
  for (const storage of ["fridge", "freezer"] as const) {
    const defaults = DEFAULT_MEAL_DAYS[storage];
    assert.deepEqual(Object.entries(defaults).sort(), [...mealRules(storage)].filter(([key]) => key in defaults).sort());
  }
});

test("carbonara préparée le 28 octobre : 30 octobre", () => {
  for (const name of ["Carbonara", "Pâtes carbonara", "Dîner de mardi", ""]) {
    assert.equal(estimateExpiry("2026-10-28", guess(name), {}), "2026-10-30", name);
  }
  assert.equal(estimateExpiry("2026-12-31", "other", {}), "2027-01-02");
});

test("au congélateur, la durée suit la règle de la zone", () => {
  assert.equal(estimateExpiry("2026-10-28", "other", {}, "freezer"), "2026-11-27");
  assert.equal(estimateExpiry("2026-10-28", "soup", { soup: 45 }, "freezer"), "2026-12-12");
});

test("la règle du foyer l'emporte", () => {
  assert.equal(estimateExpiry("2026-10-28", "other", { other: 1 }), "2026-10-29");
});

test("type déduit du nom, sans dépasser l'ingrédient le plus fragile", () => {
  assert.equal(guess("Soupe de poireaux", [poireaux, creme]), "soup");
  assert.equal(guess("Soupe au poulet", [poulet, poireaux]), "cooked_poultry");
  assert.equal(guess("Soupe du soir", [poulet, poireaux]), "cooked_poultry");
  assert.equal(guess("Salade de riz", [poireaux]), "cooked_rice");
  assert.equal(guess("Prix spécial", [lardons, creme]), "other"); // « riz » n'est pas un mot du nom
});

test("sans indice dans le nom : type commun aux ingrédients, sinon « Autre »", () => {
  assert.equal(guess("", [poireaux, { name: "Carottes", categorySlug: "legumes" }]), "cooked_vegetables");
  assert.equal(guess("", [pates, { name: "Sauce tomate", categorySlug: "sauces-condiments" }]), "cooked_pasta");
  assert.equal(guess("", [poireaux, { name: "Steak", categorySlug: "viandes" }]), "other");
  assert.equal(guess("", [lardons, creme]), "other");
  assert.equal(guess("", []), "other");
  assert.equal(guess("", [creme, { name: "Crevettes", categorySlug: "fruits-de-mer" }]), "seafood");
});

test("un mélange incertain n'excède jamais 2 jours", () => {
  for (const ingredients of [[lardons, creme, pates], [poulet, creme], [poireaux, lardons]]) {
    assert.ok(mealDays(guess("", ingredients), {}) <= 2);
  }
});

test("« il en reste » laisse toujours quelque chose", () => {
  assert.equal(partialUse(null, 1), null);
  assert.deepEqual(partialUse(6, 1), { step: 1, max: 5, initial: 3 });
  assert.deepEqual(partialUse(1, 1), { step: 0.25, max: 0.75, initial: 0.5 });
  assert.deepEqual(partialUse(500, 50), { step: 50, max: 450, initial: 250 });
  assert.equal(partialUse(0.01, 1), null);
  for (const quantity of [0.02, 0.05, 1.1, 1.5, 2, 3, 99.99]) {
    const part = partialUse(quantity, 1);
    if (part) assert.ok(part.initial > 0 && part.initial <= part.max && part.max < quantity, String(quantity));
  }
});
