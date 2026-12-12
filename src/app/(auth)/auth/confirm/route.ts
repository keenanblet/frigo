import type { EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { safeNextPath } from "@/lib/auth/next-path";
import { createClient } from "@/lib/supabase/server";

/**
 * Lien de confirmation d'adresse reçu par e-mail après l'inscription.
 *
 * - `?token_hash=…&type=email` : modèle d'e-mail personnalisé (recommandé,
 *   fonctionne même si le lien est ouvert dans un autre navigateur) ;
 * - `?code=…` : modèle par défaut de Supabase (flux PKCE, même navigateur).
 *
 * Succès → `next` (chemin interne validé) ; échec → /login avec un message.
 */
const OTP_TYPES: readonly EmailOtpType[] = ["email", "magiclink", "signup", "invite", "recovery", "email_change"];

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const next = safeNextPath(searchParams.get("next"));
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");

  let success = false;
  try {
    const supabase = await createClient();
    if (tokenHash && type && OTP_TYPES.includes(type)) {
      const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
      success = !error;
    } else if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      success = !error;
    }
  } catch {
    success = false;
  }

  if (success) redirect(next);

  const params = new URLSearchParams({ error: "link" });
  if (next !== "/") params.set("next", next);
  redirect(`/login?${params.toString()}`);
}
