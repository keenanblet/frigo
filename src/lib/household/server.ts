import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loginPath } from "@/lib/auth/next-path";
import {
  DEFAULT_SETTINGS,
  type CurrentHousehold,
  type CurrentUser,
  type HouseholdSummary,
} from "./types";

/**
 * Accès serveur à l'utilisateur et au foyer actif (Data Access Layer).
 *
 * - Lit les cookies : à appeler sous un <Suspense> (cacheComponents) ou dans une
 *   Server Action / un Route Handler.
 * - `cache()` (React) : un seul aller-retour par requête, même si le layout et la
 *   page appellent tous deux `getCurrentHousehold()`.
 * - L'autorisation réelle reste la RLS ; ces helpers servent à rediriger tôt.
 */

/** Utilisateur connecté (JWT vérifié par getClaims) ou redirection vers /login. */
export const getCurrentUser = cache(async (next?: string): Promise<CurrentUser> => {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) redirect(loginPath(next));

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", claims.sub)
    .maybeSingle();

  return {
    id: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    displayName: profile?.display_name ?? "",
  };
});

type HouseholdsData = {
  user: CurrentUser;
  lastHouseholdId: string | null;
  households: (HouseholdSummary & { createdBy: string | null; updatedAt: string })[];
};

/** Foyers dont l'utilisateur est membre (sans redirection si la liste est vide). */
export const getUserHouseholds = cache(async (): Promise<HouseholdsData> => {
  const user = await getCurrentUser();
  const supabase = await createClient();

  const [{ data: state }, { data: memberships, error }] = await Promise.all([
    supabase.from("user_state").select("last_household_id").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("household_members")
      .select("role, joined_at, households(id, name, timezone, created_by, updated_at)")
      .eq("user_id", user.id)
      .order("joined_at", { ascending: true }),
  ]);
  if (error) throw new Error(`Chargement des foyers impossible : ${error.message}`);

  const households = (memberships ?? []).flatMap((m) =>
    m.households
      ? [
          {
            id: m.households.id,
            name: m.households.name,
            timezone: m.households.timezone,
            createdBy: m.households.created_by,
            updatedAt: m.households.updated_at,
            role: m.role,
            joinedAt: m.joined_at,
          },
        ]
      : [],
  );

  return { user, lastHouseholdId: state?.last_household_id ?? null, households };
});

/**
 * Utilisateur + foyer actif + rôle + paramètres.
 * Foyer actif = `user_state.last_household_id` s'il est encore valide, sinon le
 * premier foyer rejoint ; aucun foyer → redirection vers /bienvenue.
 */
export const getCurrentHousehold = cache(async (): Promise<CurrentHousehold> => {
  const { user, lastHouseholdId, households } = await getUserHouseholds();
  if (households.length === 0) redirect("/bienvenue");

  const active = households.find((h) => h.id === lastHouseholdId) ?? households[0];

  const supabase = await createClient();
  const { data: settings } = await supabase
    .from("household_settings")
    .select("soon_threshold_days, default_notify_offsets, default_notify_time, updated_at")
    .eq("household_id", active.id)
    .maybeSingle();

  return {
    user,
    household: {
      id: active.id,
      name: active.name,
      timezone: active.timezone,
      createdBy: active.createdBy,
      updatedAt: active.updatedAt,
    },
    role: active.role,
    settings: settings
      ? {
          soonThresholdDays: settings.soon_threshold_days,
          defaultNotifyOffsets: settings.default_notify_offsets,
          defaultNotifyTime: settings.default_notify_time,
          updatedAt: settings.updated_at,
        }
      : DEFAULT_SETTINGS,
    households: households.map(({ id, name, timezone, role, joinedAt }) => ({
      id,
      name,
      timezone,
      role,
      joinedAt,
    })),
  };
});
