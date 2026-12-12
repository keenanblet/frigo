"use server";

import { refresh, revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { fail, ok, type ActionResult } from "@/lib/action-result";
import { toUserMessage } from "@/lib/errors";
import {
  createHouseholdSchema,
  joinHouseholdSchema,
  normalizeInviteCode,
  profileSchema,
  renameHouseholdSchema,
  uuidSchema,
  type CreateHouseholdValues,
  type JoinHouseholdValues,
  type ProfileValues,
  type RenameHouseholdValues,
} from "@/lib/schemas/household";
import { createClient } from "@/lib/supabase/server";

/**
 * Server Actions « paramétrage » (cf. 02-architecture.md § 6) : foyer, membres,
 * invitations, profil. Chaque action revérifie la session (getClaims) ; la RLS
 * et les RPC de la migration restent la vraie barrière.
 */

const SESSION_EXPIRED = "Ta session a expiré. Reconnecte-toi.";
const INVITATION_TTL_DAYS = 7;

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function getSessionUserId(supabase: Supabase): Promise<string | null> {
  const { data } = await supabase.auth.getClaims();
  return data?.claims?.sub ?? null;
}

function firstIssue(error: { issues: { message: string }[] }): string {
  return error.issues[0]?.message ?? "Informations invalides.";
}

async function setDisplayName(supabase: Supabase, userId: string, displayName: string | undefined) {
  if (!displayName) return null;
  const { error } = await supabase.from("profiles").update({ display_name: displayName }).eq("id", userId);
  return error;
}

async function setActiveHousehold(supabase: Supabase, userId: string, householdId: string | null) {
  return supabase.from("user_state").update({ last_household_id: householdId }).eq("user_id", userId);
}

// --- Onboarding ----------------------------------------------------------------

/** Crée un foyer (RPC create_household) puis ouvre l'application. */
export async function createHousehold(input: CreateHouseholdValues): Promise<ActionResult> {
  const parsed = createHouseholdSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const { displayName, name, timezone } = parsed.data;

  const supabase = await createClient();
  const userId = await getSessionUserId(supabase);
  if (!userId) return fail(SESSION_EXPIRED);

  const nameError = await setDisplayName(supabase, userId, displayName);
  if (nameError) return fail(toUserMessage(nameError));

  let { error } = await supabase.rpc("create_household", { p_name: name, ...(timezone ? { p_timezone: timezone } : {}) });
  if (error && timezone && /invalid_timezone/.test(error.message)) {
    // Fuseau du navigateur inconnu de Postgres : repli sur celui du profil.
    ({ error } = await supabase.rpc("create_household", { p_name: name }));
  }
  if (error) return fail(toUserMessage(error, "Impossible de créer le foyer."));

  revalidatePath("/", "layout");
  redirect("/");
}

/** Rejoint un foyer avec un code d'invitation (RPC join_household_by_code). */
export async function joinHousehold(input: JoinHouseholdValues): Promise<ActionResult> {
  const parsed = joinHouseholdSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));

  const supabase = await createClient();
  const userId = await getSessionUserId(supabase);
  if (!userId) return fail(SESSION_EXPIRED);

  const nameError = await setDisplayName(supabase, userId, parsed.data.displayName);
  if (nameError) return fail(toUserMessage(nameError));

  const { data: householdId, error } = await supabase.rpc("join_household_by_code", {
    p_code: normalizeInviteCode(parsed.data.code),
  });
  if (error) return fail(toUserMessage(error, "Impossible de rejoindre ce foyer."));

  // La RPC ne met à jour last_household_id que pour une nouvelle adhésion.
  await setActiveHousehold(supabase, userId, householdId);

  revalidatePath("/", "layout");
  redirect("/");
}

// --- Foyer actif ----------------------------------------------------------------

/** Change le foyer actif (user_state.last_household_id). */
export async function switchHousehold(householdId: string): Promise<ActionResult> {
  if (!uuidSchema.safeParse(householdId).success) return fail("Foyer introuvable.");
  const supabase = await createClient();
  const userId = await getSessionUserId(supabase);
  if (!userId) return fail(SESSION_EXPIRED);

  const { data: membership } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("household_id", householdId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!membership) return fail("Tu ne fais pas partie de ce foyer.");

  const { error } = await setActiveHousehold(supabase, userId, householdId);
  if (error) return fail(toUserMessage(error));

  revalidatePath("/", "layout");
  refresh();
  return ok(undefined);
}

/** Renomme le foyer (owner uniquement, garanti par la RLS). */
export async function renameHousehold(householdId: string, input: RenameHouseholdValues): Promise<ActionResult> {
  if (!uuidSchema.safeParse(householdId).success) return fail("Foyer introuvable.");
  const parsed = renameHouseholdSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));

  const supabase = await createClient();
  if (!(await getSessionUserId(supabase))) return fail(SESSION_EXPIRED);

  const { data, error } = await supabase
    .from("households")
    .update({ name: parsed.data.name })
    .eq("id", householdId)
    .select("id");
  if (error) return fail(toUserMessage(error));
  if (data.length === 0) return fail("Seul un propriétaire du foyer peut le renommer.");

  revalidatePath("/", "layout");
  refresh();
  return ok(undefined);
}

/**
 * Quitte le foyer. Le dernier membre qui part supprime le foyer ; si le dernier
 * propriétaire part, le membre le plus ancien est promu (triggers SQL).
 */
export async function leaveHousehold(householdId: string): Promise<ActionResult> {
  if (!uuidSchema.safeParse(householdId).success) return fail("Foyer introuvable.");
  const supabase = await createClient();
  const userId = await getSessionUserId(supabase);
  if (!userId) return fail(SESSION_EXPIRED);

  const { error } = await supabase
    .from("household_members")
    .delete()
    .eq("household_id", householdId)
    .eq("user_id", userId);
  if (error) return fail(toUserMessage(error, "Impossible de quitter le foyer."));

  const { data: memberships } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("user_id", userId)
    .order("joined_at", { ascending: true });
  if (memberships?.some((m) => m.household_id === householdId)) {
    return fail("Impossible de quitter le foyer.");
  }

  await setActiveHousehold(supabase, userId, memberships?.[0]?.household_id ?? null);

  revalidatePath("/", "layout");
  redirect("/"); // → foyer suivant, ou /bienvenue s'il n'en reste aucun
}

/** Retire un autre membre (owner uniquement, garanti par la RLS). */
export async function removeMember(householdId: string, memberId: string): Promise<ActionResult> {
  if (!uuidSchema.safeParse(householdId).success || !uuidSchema.safeParse(memberId).success) {
    return fail("Membre introuvable.");
  }
  const supabase = await createClient();
  const userId = await getSessionUserId(supabase);
  if (!userId) return fail(SESSION_EXPIRED);
  if (userId === memberId) return fail("Pour partir toi-même, utilise « Quitter le foyer ».");

  const { error } = await supabase
    .from("household_members")
    .delete()
    .eq("household_id", householdId)
    .eq("user_id", memberId);
  if (error) return fail(toUserMessage(error));

  const { data: still } = await supabase
    .from("household_members")
    .select("user_id")
    .eq("household_id", householdId)
    .eq("user_id", memberId)
    .maybeSingle();
  if (still) return fail("Seul un propriétaire du foyer peut retirer un membre.");

  refresh();
  return ok(undefined);
}

// --- Invitations ----------------------------------------------------------------

export type InvitationDTO = {
  id: string;
  code: string;
  expiresAt: string;
  createdAt: string;
  useCount: number;
  maxUses: number | null;
  createdBy: string;
};

/** Crée une invitation valable 7 jours (tout membre du foyer, garanti par la RLS). */
export async function createInvitation(householdId: string): Promise<ActionResult<InvitationDTO>> {
  if (!uuidSchema.safeParse(householdId).success) return fail("Foyer introuvable.");
  const supabase = await createClient();
  if (!(await getSessionUserId(supabase))) return fail(SESSION_EXPIRED);

  const expiresAt = new Date(Date.now() + INVITATION_TTL_DAYS * 86_400_000).toISOString();
  // Le code est généré par la base (default generate_invite_code()) ; collision
  // très improbable (2^40) mais on réessaie sur violation d'unicité.
  for (let attempt = 0; attempt < 3; attempt++) {
    const { data, error } = await supabase
      .from("household_invitations")
      .insert({ household_id: householdId, expires_at: expiresAt })
      .select("id, code, expires_at, created_at, use_count, max_uses, created_by")
      .single();
    if (!error) {
      refresh();
      return ok({
        id: data.id,
        code: data.code,
        expiresAt: data.expires_at,
        createdAt: data.created_at,
        useCount: data.use_count,
        maxUses: data.max_uses,
        createdBy: data.created_by,
      });
    }
    if (error.code !== "23505") {
      return fail(
        error.code === "42501" || /row-level security/i.test(error.message)
          ? "Tu ne fais plus partie de ce foyer."
          : toUserMessage(error, "Impossible de créer l'invitation."),
      );
    }
  }
  return fail("Impossible de créer l'invitation. Réessaie.");
}

/** Révoque une invitation (owner ou auteur, garanti par la RLS) : le lien et le code cessent de fonctionner. */
export async function revokeInvitation(invitationId: string): Promise<ActionResult> {
  if (!uuidSchema.safeParse(invitationId).success) return fail("Invitation introuvable.");
  const supabase = await createClient();
  if (!(await getSessionUserId(supabase))) return fail(SESSION_EXPIRED);

  const { data, error } = await supabase
    .from("household_invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", invitationId)
    .is("revoked_at", null)
    .select("id");
  if (error) return fail(toUserMessage(error));
  if (data.length === 0) return fail("Invitation introuvable ou déjà révoquée.");

  refresh();
  return ok(undefined);
}

// --- Profil ---------------------------------------------------------------------

export async function updateProfile(input: ProfileValues): Promise<ActionResult> {
  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) return fail(firstIssue(parsed.error));
  const supabase = await createClient();
  const userId = await getSessionUserId(supabase);
  if (!userId) return fail(SESSION_EXPIRED);

  const error = await setDisplayName(supabase, userId, parsed.data.displayName);
  if (error) return fail(toUserMessage(error));

  refresh();
  return ok(undefined);
}
