import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { safeNextPath } from "@/lib/auth/next-path";
import { getSupabaseEnv } from "./env";

/** Chemins accessibles sans session. */
const PUBLIC_PATHS = ["/login", "/auth", "/offline"];

export function isPublicPath(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function redirectToLogin(request: NextRequest, from: NextResponse) {
  const url = request.nextUrl.clone();
  const next = request.nextUrl.pathname + request.nextUrl.search;
  url.pathname = "/login";
  url.search = "";
  if (next !== "/") url.searchParams.set("next", next);
  return redirectWithCookies(url, from);
}

function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  // Conserve les cookies éventuellement réécrits (session expirée, etc.)
  from.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  from.headers.forEach((value, key) => {
    if (key.toLowerCase() !== "location") redirect.headers.set(key, value);
  });
  return redirect;
}

/**
 * Rafraîchit la session Supabase (cookies) et redirige les visiteurs non
 * connectés vers /login. Ce n'est qu'une redirection optimiste : la vraie
 * autorisation est faite côté serveur (getClaims) et dans Postgres (RLS).
 */
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const isPublic = isPublicPath(request.nextUrl.pathname);
  const env = getSupabaseEnv();

  // Sans configuration, personne ne peut être connecté : /login affiche
  // un message explicite plutôt que de faire planter l'application.
  if (!env) return isPublic ? response : redirectToLogin(request, response);

  const supabase = createServerClient<Database>(env.url, env.key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        Object.entries(headers ?? {}).forEach(([key, value]) =>
          response.headers.set(key, value),
        );
      },
    },
  });

  // Ne rien intercaler entre la création du client et getClaims().
  let isAuthenticated = false;
  try {
    const { data } = await supabase.auth.getClaims();
    isAuthenticated = Boolean(data?.claims);
  } catch {
    isAuthenticated = false;
  }

  if (!isAuthenticated && !isPublic) return redirectToLogin(request, response);

  // Déjà connecté : /login renvoie directement vers la destination demandée.
  if (isAuthenticated && request.nextUrl.pathname === "/login") {
    const target = safeNextPath(request.nextUrl.searchParams.get("next"));
    return redirectWithCookies(new URL(target, request.nextUrl.origin), response);
  }
  return response;
}
