/**
 * Détection de la plateforme et des capacités PWA / Web Push.
 * Toutes ces fonctions supposent un environnement navigateur : les appeler
 * uniquement côté client (effet, gestionnaire d'événement, useSyncExternalStore).
 */

/** iPhone, iPod, iPad (y compris iPadOS qui se présente comme un Mac tactile). */
export function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

/** L'app tourne-t-elle comme une app installée (écran d'accueil / fenêtre dédiée) ? */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.matchMedia("(display-mode: window-controls-overlay)").matches ||
    nav.standalone === true
  );
}

export type PushSupport =
  /** Tout est disponible. */
  | "supported"
  /** iOS/iPadOS dans Safari : il faut d'abord ajouter l'app à l'écran d'accueil. */
  | "ios-install-required"
  /** Navigateur sans Web Push (ou contexte non sécurisé). */
  | "unsupported";

function hasPushApis(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getPushSupport(): PushSupport {
  if (typeof window === "undefined") return "unsupported";
  // Sur iOS, les API push n'existent que dans l'app installée (16.4+).
  if (isIOS() && !isStandalone()) return "ios-install-required";
  return hasPushApis() ? "supported" : "unsupported";
}

/** Abonnement aux changements de mode d'affichage (pour useSyncExternalStore). */
export function subscribeDisplayMode(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const query = window.matchMedia("(display-mode: standalone)");
  query.addEventListener("change", onChange);
  window.addEventListener("appinstalled", onChange);
  return () => {
    query.removeEventListener("change", onChange);
    window.removeEventListener("appinstalled", onChange);
  };
}
