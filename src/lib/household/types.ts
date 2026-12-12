import type { Database } from "@/lib/database.types";

/** Types partagés serveur / client (sérialisables). */

export type HouseholdRole = Database["public"]["Enums"]["household_role"];

export type CurrentUser = {
  id: string;
  email: string | null;
  displayName: string;
};

export type Household = {
  id: string;
  name: string;
  timezone: string;
  createdBy: string | null;
  updatedAt: string;
};

export type HouseholdSettings = {
  soonThresholdDays: number;
  defaultNotifyOffsets: number[];
  defaultNotifyTime: string;
  updatedAt: string | null;
};

export type HouseholdSummary = {
  id: string;
  name: string;
  timezone: string;
  role: HouseholdRole;
  joinedAt: string;
};

export type CurrentHousehold = {
  user: CurrentUser;
  household: Household;
  role: HouseholdRole;
  settings: HouseholdSettings;
  /** Tous les foyers de l'utilisateur (ordre d'arrivée), pour le sélecteur. */
  households: HouseholdSummary[];
};

export const DEFAULT_SETTINGS: HouseholdSettings = {
  soonThresholdDays: 3,
  defaultNotifyOffsets: [3, 2, 1, 0],
  defaultNotifyTime: "09:00:00",
  updatedAt: null,
};

export const ROLE_LABELS: Record<HouseholdRole, string> = {
  owner: "Propriétaire",
  member: "Membre",
};
