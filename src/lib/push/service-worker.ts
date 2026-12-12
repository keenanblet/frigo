/**
 * Enregistrement du service worker (public/sw.js).
 *
 * - Production : /sw.js avec cache des assets statiques.
 * - Développement : /sw.js?cache=off (les chunks de dev ne sont pas hashés,
 *   les mettre en cache servirait du code périmé). Le SW n'y est enregistré
 *   automatiquement que si NEXT_PUBLIC_ENABLE_SW=true, ou à la demande quand
 *   on active les notifications (le push exige un SW).
 */

const IS_PRODUCTION = process.env.NODE_ENV === "production";

export const SERVICE_WORKER_URL = IS_PRODUCTION ? "/sw.js" : "/sw.js?cache=off";

/** Faut-il enregistrer le SW dès le chargement de l'app ? */
export const shouldAutoRegisterServiceWorker =
  IS_PRODUCTION || process.env.NEXT_PUBLIC_ENABLE_SW === "true";

export function isServiceWorkerSupported(): boolean {
  return typeof navigator !== "undefined" && "serviceWorker" in navigator && window.isSecureContext;
}

/**
 * Renvoie l'enregistrement actif du SW, en l'enregistrant si besoin.
 * `register()` est idempotent pour une même URL de script.
 */
export async function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!isServiceWorkerSupported()) {
    throw new Error("Ce navigateur ne prend pas en charge les service workers.");
  }
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (!existing) {
    await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
      scope: "/",
      // Toujours revalider sw.js auprès du serveur (pas de cache HTTP).
      updateViaCache: "none",
    });
  }
  // `ready` attend un SW actif : nécessaire avant pushManager.subscribe().
  return navigator.serviceWorker.ready;
}
