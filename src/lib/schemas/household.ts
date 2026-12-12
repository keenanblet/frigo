import { z } from "zod";

/** Alphabet des codes d'invitation (cf. generate_invite_code() dans la migration). */
export const INVITE_CODE_LENGTH = 8;
const INVITE_CODE_RE = /^[A-HJ-NP-Z2-9]{8}$/;

/** Tolère espaces, tirets et minuscules (comme la RPC). */
export function normalizeInviteCode(raw: string): string {
  return raw.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

export function isValidInviteCode(code: string): boolean {
  return INVITE_CODE_RE.test(code);
}

export const displayNameSchema = z
  .string()
  .trim()
  .min(1, "Indique ton prénom.")
  .max(80, "80 caractères au maximum.");

export const householdNameSchema = z
  .string()
  .trim()
  .min(1, "Donne un nom au foyer.")
  .max(80, "80 caractères au maximum.");

export const timezoneSchema = z.string().trim().min(1).max(64);

export const inviteCodeSchema = z
  .string()
  .min(1, "Saisis le code reçu.")
  .refine((v) => isValidInviteCode(normalizeInviteCode(v)), {
    message: `Le code contient ${INVITE_CODE_LENGTH} lettres ou chiffres.`,
  });

export const createHouseholdSchema = z.object({
  displayName: displayNameSchema,
  name: householdNameSchema,
  timezone: timezoneSchema.optional(),
});
export type CreateHouseholdValues = z.input<typeof createHouseholdSchema>;

export const joinHouseholdSchema = z.object({
  displayName: displayNameSchema.optional(),
  code: inviteCodeSchema,
});
export type JoinHouseholdValues = z.input<typeof joinHouseholdSchema>;

export const renameHouseholdSchema = z.object({ name: householdNameSchema });
export type RenameHouseholdValues = z.input<typeof renameHouseholdSchema>;

export const profileSchema = z.object({ displayName: displayNameSchema });
export type ProfileValues = z.input<typeof profileSchema>;

export const uuidSchema = z.uuid();
