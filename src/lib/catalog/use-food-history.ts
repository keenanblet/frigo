"use client";

import { useEffect, useMemo, useState } from "react";
import { useHousehold } from "@/components/household/household-provider";
import { useFoods } from "@/lib/data";
import { createClient } from "@/lib/supabase/client";
import { buildHistory, type FoodHistory, type HistoryRow } from "./suggest";

const HISTORY_LIMIT = 500;

/**
 * Aliments déjà saisis par le foyer, y compris consommés ou jetés. En attendant
 * la réponse (ou hors ligne), les aliments actuellement en stock suffisent.
 */
export function useFoodHistory(): FoodHistory {
  const { household } = useHousehold();
  const { foods } = useFoods();
  const [rows, setRows] = useState<(HistoryRow & { id: string })[]>([]);

  useEffect(() => {
    let cancelled = false;
    createClient()
      .from("foods")
      .select("id, name, category_id, expiry_date, created_at, storage, expiry_source, notes")
      .eq("household_id", household.id)
      .eq("kind", "item")
      .order("created_at", { ascending: false })
      .limit(HISTORY_LIMIT)
      .then(({ data }) => {
        if (data && !cancelled) setRows(data);
      });
    return () => {
      cancelled = true;
    };
  }, [household.id]);

  return useMemo(() => {
    const byId = new Map<string, HistoryRow>(rows.map((r) => [r.id, r]));
    for (const food of foods) if (food.kind === "item") byId.set(food.id, food);
    return buildHistory([...byId.values()]);
  }, [rows, foods]);
}
