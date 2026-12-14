import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryRules } from "../conservation-seed.test-helper";
import { CATALOG } from "./foods";
import { foodKey, normalizeText } from "./normalize";
import { parseQuickInput } from "./parse";
import { buildHistory, guessFood, suggestFoods } from "./suggest";

const TODAY = "2026-10-12";
const parse = (text: string) => {
  const { name, quantity, unit, date } = parseQuickInput(text, TODAY);
  return { name, quantity, unit, date };
};
const none = { quantity: null, unit: null, date: null };

test("quantité en tête", () => {
  assert.deepEqual(parse("6 œufs"), { ...none, name: "œufs", quantity: 6 });
  assert.deepEqual(parse("6oeufs"), { ...none, name: "oeufs", quantity: 6 });
  assert.deepEqual(parse("2x yaourts"), { ...none, name: "yaourts", quantity: 2 });
  assert.deepEqual(parse("yaourts x4"), { ...none, name: "yaourts", quantity: 4 });
  assert.deepEqual(parse("500 g de bœuf"), { ...none, name: "bœuf", quantity: 500, unit: "g" });
  assert.deepEqual(parse("1,5 l lait"), { ...none, name: "lait", quantity: 1.5, unit: "L" });
  assert.deepEqual(parse("2 lardons"), { ...none, name: "lardons", quantity: 2 });
  assert.deepEqual(parse("2 gnocchis"), { ...none, name: "gnocchis", quantity: 2 });
  assert.deepEqual(parse("0 lait"), { ...none, name: "0 lait" });
});

test("date en fin", () => {
  assert.deepEqual(parse("lardons 29/10"), { ...none, name: "lardons", date: "2026-10-29" });
  assert.deepEqual(parse("crème 11/11"), { ...none, name: "crème", date: "2026-11-11" });
  assert.deepEqual(parse("crème 11/11/26"), { ...none, name: "crème", date: "2026-11-11" });
  assert.deepEqual(parse("comté 3 nov"), { ...none, name: "comté", date: "2026-11-03" });
  assert.deepEqual(parse("comté 1er décembre"), { ...none, name: "comté", date: "2026-12-01" });
  assert.deepEqual(parse("jambon j+5"), { ...none, name: "jambon", date: "2026-10-17" });
  assert.deepEqual(parse("jambon +3 j"), { ...none, name: "jambon", date: "2026-10-15" });
  assert.deepEqual(parse("poulet demain"), { ...none, name: "poulet", date: "2026-10-13" });
  assert.deepEqual(parse("salade aujourd'hui"), { ...none, name: "salade", date: TODAY });
});

test("date passée sans année : année suivante ; avec année : telle quelle", () => {
  assert.equal(parse("comté 5/1").date, "2027-01-05");
  assert.equal(parse("comté 12/10").date, TODAY);
  assert.equal(parse("comté 01/10/2026").date, "2026-10-01");
  assert.equal(parseQuickInput("lait 29/2", "2027-06-01").date, "2028-02-29");
});

test("quantité et date ensemble", () => {
  assert.deepEqual(parse("6 œufs 29/10"), { name: "œufs", quantity: 6, unit: null, date: "2026-10-29" });
});

test("date impossible ou incomplète signalée, jamais avalée", () => {
  assert.equal(parseQuickInput("lardons 31/02", TODAY).invalidDate, "31/02");
  assert.equal(parseQuickInput("lardons 29/", TODAY).invalidDate, "29/");
  assert.equal(parseQuickInput("lardons 29/10", TODAY).invalidDate, null);
  assert.equal(parseQuickInput("lardons 45/10", TODAY).name, "lardons");
  assert.equal(parseQuickInput("6 œufs 29/10", TODAY).textWithoutQuantity, "œufs 29/10");
});

test("noms sans quantité ni date laissés intacts", () => {
  for (const name of ["pain de mie", "lait 1/2 écrémé", "kiri", "jus d'orange", ""]) {
    assert.deepEqual(parse(name), { ...none, name });
  }
});

test("normalisation", () => {
  assert.equal(normalizeText("  Crème d’Isigny "), "creme d isigny");
  assert.equal(foodKey("Œufs"), foodKey("oeuf"));
});

test("catalogue : noms uniques, durées plausibles, catégories de la migration", () => {
  const slugs = new Set([
    "fruits", "legumes", "viandes", "volailles", "poissons", "fruits-de-mer", "produits-laitiers", "fromages", "oeufs",
    "charcuterie", "traiteur", "plats-prepares", "sauces-condiments", "boissons", "boulangerie", "surgeles", "autres",
  ]);
  const keys = CATALOG.map((f) => foodKey(f.name));
  assert.deepEqual(keys.filter((k, i) => keys.indexOf(k) !== i), []);
  assert.ok(CATALOG.length >= 150 && CATALOG.length <= 400, String(CATALOG.length));
  for (const food of CATALOG) {
    assert.ok(slugs.has(food.category), food.category);
    const days = food.days[food.storage];
    assert.ok(days !== undefined && days >= 1 && days <= (food.storage === "pantry" ? 365 : 90), food.name);
  }
});

/** Cuits, fumés, en conserve ou panés : la règle « cru » de leur catégorie ne les concerne pas. */
const PROCESSED = new Set([
  "Poulet rôti", "Confit de canard", "Nuggets", "Saumon fumé", "Haddock", "Surimi", "Tarama", "Œufs de lump", "Anchois",
  "Poisson pané",
]);

test("produits frais à risque : jamais plus longtemps que la règle SQL de leur catégorie", () => {
  const rules = categoryRules();
  for (const slug of ["viandes", "volailles", "poissons", "fruits-de-mer"]) {
    const max = rules.get(slug);
    assert.ok(max !== undefined, `règle introuvable : ${slug}`);
    const fresh = CATALOG.filter((f) => f.category === slug && !PROCESSED.has(f.name));
    assert.ok(fresh.length > 0, slug);
    for (const { name, days } of fresh) assert.ok(days.fridge! <= max, `${name} : ${days.fridge} j, règle ${slug} : ${max} j`);
  }
  const names = new Set(CATALOG.map((f) => f.name));
  for (const name of PROCESSED) assert.ok(names.has(name), `exception inutile : ${name}`);
});

const first = (text: string, history = buildHistory([])) => {
  const { suggestions, acceptFirst } = suggestFoods(text, history);
  return acceptFirst ? suggestions[0].name : null;
};

test("Entrée accepte la première suggestion sur un début de nom", () => {
  assert.equal(first("yaou"), "Yaourt nature");
  assert.equal(first("lait"), "Lait");
  assert.equal(first("oeuf"), "Œufs");
  assert.equal(first("steaks"), "Steak");
  assert.equal(first("yoghourt"), "Yaourts");
  assert.equal(first("crème"), "Crème");
});

test("une correspondance approximative est proposée mais pas acceptée d'office", () => {
  assert.equal(first("soja"), null);
  const typo = suggestFoods("moutrade", buildHistory([]));
  assert.equal(typo.suggestions[0]?.name, "Moutarde");
  assert.equal(typo.acceptFirst, false);
});

test("l'historique du foyer passe devant, avec la durée choisie la dernière fois", () => {
  const history = buildHistory([
    { name: "Yaourt brassé", category_id: "c1", expiry_date: "2026-10-08", created_at: "2026-10-01T10:00:00Z" },
    { name: "Jambon", category_id: "c2", expiry_date: "2026-09-04", created_at: "2026-09-01T10:00:00Z" },
    { name: "jambon", category_id: "c2", expiry_date: "2026-10-08", created_at: "2026-10-01T10:00:00Z" },
  ]);
  assert.equal(first("yaou", history), "Yaourt brassé");
  const jambon = suggestFoods("jambon", history).suggestions[0];
  assert.deepEqual([jambon.days, jambon.categoryId, jambon.source], [{ fridge: 7 }, "c2", "history"]);
});

test("catégorie déduite d'un nom libre", () => {
  assert.equal(guessFood("crème épaisse bio", buildHistory([]))?.categorySlug, "produits-laitiers");
  assert.equal(guessFood("jus de pomme du verger", buildHistory([]))?.name, "Jus de pomme");
  assert.equal(guessFood("painture", buildHistory([])), null);
});

test("les pâtes ne se confondent pas avec le pâté", () => {
  assert.equal(first("pâtes"), "Pâtes sèches");
  assert.equal(first("pâté"), "Pâté");
});

test("un plat qui commence par un produit sec n'hérite pas de sa durée", () => {
  const history = buildHistory([
    { name: "Riz", category_id: "c1", expiry_date: "2027-10-01", created_at: "2026-10-01T10:00:00Z", storage: "pantry" },
  ]);
  for (const known of [history, buildHistory([])]) {
    assert.equal(guessFood("riz cantonais", known), null);
    assert.equal(guessFood("pâtes bolognaise", known), null);
    assert.equal(guessFood("riz complet bio", known)?.storage, "pantry");
  }
});

test("historique : ni la date d'un décongelé ni celle d'un congelé ne deviennent une durée au frigo", () => {
  const row = { name: "Poulet", category_id: "c1", created_at: "2026-10-01T10:00:00Z" };
  const thawed = { ...row, expiry_date: "2026-11-20", storage: "fridge" as const, notes: "Décongelé le 19/11/2026." };
  const frozen = { ...row, expiry_date: "2026-12-01", storage: "freezer" as const, expiry_source: "manual" as const };
  assert.deepEqual(buildHistory([thawed])[0].days, {});
  assert.deepEqual(buildHistory([frozen])[0].days, { freezer: 61 });
  assert.deepEqual(buildHistory([{ ...frozen, expiry_source: "estimated_rule" }])[0].days, {});
  assert.equal(buildHistory([frozen])[0].storage, "fridge");
});
