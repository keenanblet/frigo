import { createServerClient } from "@supabase/ssr";
import { io } from "next/cache";
import { cookies } from "next/headers";
import type { Database } from "@/lib/database.types";
import { requireSupabaseEnv } from "./env";

/**
 * Client Supabase pour Server Components, Server Actions et Route Handlers.
 * À créer à chaque requête (ne pas mettre en cache).
 *
 * Avec `cacheComponents` (activé dans next.config.ts), lire les cookies rend le
 * composant dynamique : placez-le derrière un <Suspense> (ou `export const
 * instant = false` sur le segment). Pour autoriser une action, utilisez
 * `supabase.auth.getClaims()`, jamais `getSession()`.
 */
export async function createClient() {
  // cookies() d'abord : pendant le prérendu, l'appel est suspendu (rendu à la
  // requête) avant qu'une configuration manquante ne fasse échouer le build.
  const cookieStore = await cookies();
  // Le client lit l'heure dès sa création (expiration de la session) : sans io(),
  // le préchargement des pages connectées journalise une erreur Date.now().
  await io();
  const { url, key } = requireSupabaseEnv();

  return createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Appel depuis un Server Component : écriture interdite. Le proxy
          // se charge déjà de rafraîchir la session.
        }
      },
    },
  });
}
