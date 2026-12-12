"use client";

import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import type {
  CurrentHousehold,
  Household,
  HouseholdRole,
  HouseholdSettings,
} from "@/lib/household/types";

/**
 * Contexte du foyer actif, alimenté par `getCurrentHousehold()` (serveur).
 *
 *   const { user, household, role, isOwner, timezone, settings, households } = useHousehold();
 *
 * Le nom, le fuseau et les paramètres du foyer restent à jour en temps réel
 * (Realtime sur `households` et `household_settings`). Monter avec
 * `key={household.id}` pour repartir de zéro lors d'un changement de foyer.
 */
export type HouseholdContextValue = CurrentHousehold & {
  isOwner: boolean;
  /** Fuseau IANA du foyer : référence de toutes les dates « du jour ». */
  timezone: string;
};

const HouseholdContext = createContext<HouseholdContextValue | null>(null);

type HouseholdRow = { id: string; name: string; timezone: string; created_by: string | null; updated_at: string };
type SettingsRow = {
  soon_threshold_days: number;
  default_notify_offsets: number[];
  default_notify_time: string;
  updated_at: string;
};

function isNewer(candidate: string | null | undefined, reference: string | null | undefined) {
  if (!candidate) return false;
  if (!reference) return true;
  return Date.parse(candidate) > Date.parse(reference);
}

export function HouseholdProvider({ value, children }: { value: CurrentHousehold; children: ReactNode }) {
  const householdId = value.household.id;
  const [live, setLive] = useState<{ household?: Household; settings?: HouseholdSettings }>({});

  useEffect(() => {
    const supabase = createClient();
    const channel = supabase
      .channel(`household:${householdId}:meta`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "households", filter: `id=eq.${householdId}` },
        (payload) => {
          const row = payload.new as HouseholdRow;
          setLive((l) => ({
            ...l,
            household: {
              id: row.id,
              name: row.name,
              timezone: row.timezone,
              createdBy: row.created_by,
              updatedAt: row.updated_at,
            },
          }));
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "household_settings",
          filter: `household_id=eq.${householdId}`,
        },
        (payload) => {
          const row = payload.new as SettingsRow;
          setLive((l) => ({
            ...l,
            settings: {
              soonThresholdDays: row.soon_threshold_days,
              defaultNotifyOffsets: row.default_notify_offsets,
              defaultNotifyTime: row.default_notify_time,
              updatedAt: row.updated_at,
            },
          }));
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [householdId]);

  const ctx = useMemo<HouseholdContextValue>(() => {
    // La version la plus récente l'emporte (props serveur ou écho Realtime).
    const household =
      live.household && live.household.id === householdId && isNewer(live.household.updatedAt, value.household.updatedAt)
        ? live.household
        : value.household;
    const settings =
      live.settings && isNewer(live.settings.updatedAt, value.settings.updatedAt) ? live.settings : value.settings;
    return {
      ...value,
      household,
      settings,
      households: value.households.map((h) =>
        h.id === household.id ? { ...h, name: household.name, timezone: household.timezone } : h,
      ),
      isOwner: value.role === "owner",
      timezone: household.timezone,
    };
  }, [value, live, householdId]);

  return <HouseholdContext value={ctx}>{children}</HouseholdContext>;
}

export function useHousehold(): HouseholdContextValue {
  const ctx = use(HouseholdContext);
  if (!ctx) throw new Error("useHousehold doit être utilisé sous <HouseholdProvider> (layout (app)).");
  return ctx;
}

/** Variante qui renvoie `null` hors d'un foyer (écrans d'onboarding). */
export function useOptionalHousehold(): HouseholdContextValue | null {
  return use(HouseholdContext);
}

export type { HouseholdRole };
