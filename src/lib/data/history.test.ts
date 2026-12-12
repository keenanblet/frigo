import assert from "node:assert/strict";
import { test } from "node:test";
import { dayHeading, groupByDay, isRestorable } from "./history";

test("regroupement par jour dans le fuseau du foyer", () => {
  const rows = ["2026-10-28T23:30:00+00:00", "2026-10-28T22:59:00+00:00", "2026-10-27T10:00:00+00:00"].map((occurred_at) => ({
    occurred_at,
  }));
  const days = (tz: string) => groupByDay(rows, tz).map((d) => [d.date, d.entries.length]);
  assert.deepEqual(days("Europe/Paris"), [["2026-10-29", 1], ["2026-10-28", 1], ["2026-10-27", 1]]);
  assert.deepEqual(days("UTC"), [["2026-10-28", 2], ["2026-10-27", 1]]);
});

test("titres des jours", () => {
  assert.equal(dayHeading("2026-01-01", "2026-01-01"), "Aujourd'hui");
  assert.equal(dayHeading("2025-12-31", "2026-01-01"), "Hier");
  assert.equal(dayHeading("2026-12-07", "2026-12-12"), "lundi 7 décembre");
  assert.equal(dayHeading("2025-12-08", "2026-12-12"), "lundi 8 décembre 2025");
});

test("« Remettre au frigo » : seulement ce que restore_food accepte", () => {
  const at = "2026-10-28T10:00:00.123456+00:00";
  const closed = (status: "consumed" | "used_in_meal", closed_at: string) => ({ status, closed_at });
  assert.ok(isRestorable({ action: "consumed", occurred_at: at, food: closed("consumed", at) }));
  assert.ok(isRestorable({ action: "discarded", occurred_at: at, food: { status: "active", closed_at: null } }));
  // consommation partielle d'un aliment terminé depuis
  assert.ok(!isRestorable({ action: "consumed", occurred_at: at, food: closed("consumed", "2026-10-29T10:00:00+00:00") }));
  assert.ok(!isRestorable({ action: "consumed", occurred_at: at, food: closed("used_in_meal", at) }));
  assert.ok(!isRestorable({ action: "used_in_meal", occurred_at: at, food: closed("used_in_meal", at) }));
  assert.ok(!isRestorable({ action: "consumed", occurred_at: at, food: null })); // supprimé définitivement
});
