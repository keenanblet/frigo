"use client";

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { requireSupabaseEnv } from "./env";

let browserClient: SupabaseClient<Database> | undefined;

/**
 * Client Supabase du navigateur (singleton). Lève une SupabaseConfigError
 * explicite si les variables d'environnement manquent.
 */
export function createClient(): SupabaseClient<Database> {
  if (browserClient) return browserClient;
  const { url, key } = requireSupabaseEnv();
  browserClient = createBrowserClient<Database>(url, key);
  return browserClient;
}
