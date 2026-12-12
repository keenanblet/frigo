/**
 * Lecture des variables publiques Supabase.
 * Les références `process.env.NEXT_PUBLIC_*` doivent rester littérales pour
 * être injectées dans le bundle navigateur par Next.js.
 */
export type SupabaseEnv = { url: string; key: string };

export function getSupabaseEnv(): SupabaseEnv | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;
  return { url, key };
}

export const isSupabaseConfigured = () => getSupabaseEnv() !== null;

export class SupabaseConfigError extends Error {
  constructor() {
    super(
      "Supabase n'est pas configuré : renseigne NEXT_PUBLIC_SUPABASE_URL et " +
        "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (ou NEXT_PUBLIC_SUPABASE_ANON_KEY) " +
        "dans .env.local (voir .env.example).",
    );
    this.name = "SupabaseConfigError";
  }
}

export function requireSupabaseEnv(): SupabaseEnv {
  const env = getSupabaseEnv();
  if (!env) throw new SupabaseConfigError();
  return env;
}
