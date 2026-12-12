/**
 * Validation du paramètre `?next=` (redirection après connexion).
 * N'accepte qu'un chemin relatif interne : refuse les URL absolues,
 * les chemins « protocol-relative » (`//evil.com`, `/\evil.com`) et les
 * pages d'authentification elles-mêmes (boucle).
 */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value) return fallback;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return fallback;
  if (/[\r\n\t]/.test(value)) return fallback;
  if (value === "/login" || value.startsWith("/login?") || value.startsWith("/auth/")) return fallback;
  return value;
}

/** URL de /login qui ramène ensuite vers `next`. */
export function loginPath(next?: string | null): string {
  const target = safeNextPath(next, "/");
  return target === "/" ? "/login" : `/login?next=${encodeURIComponent(target)}`;
}
