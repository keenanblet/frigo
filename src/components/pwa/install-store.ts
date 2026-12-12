/**
 * Mémorise l'événement `beforeinstallprompt` (Chrome, Edge, Samsung Internet)
 * dès le chargement de l'app : il n'est émis qu'une fois, souvent avant que
 * l'écran Paramètres (qui affiche le bouton) ne soit monté.
 * Exposé sous forme de store pour `useSyncExternalStore`.
 */

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

export type InstallSnapshot = {
  /** Invite native disponible (Android / desktop Chromium). */
  canPrompt: boolean;
  /** L'app vient d'être installée depuis cet onglet. */
  installed: boolean;
};

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let snapshot: InstallSnapshot = { canPrompt: false, installed: false };
const SERVER_SNAPSHOT: InstallSnapshot = { canPrompt: false, installed: false };
const listeners = new Set<() => void>();
let listening = false;

function update(next: Partial<InstallSnapshot>) {
  snapshot = { ...snapshot, ...next };
  listeners.forEach((listener) => listener());
}

/** À appeler une fois au démarrage (fait par <ServiceWorkerRegistrar />). */
export function listenForInstallPrompt(): void {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    // Empêche la mini-barre automatique : on propose l'installation au bon moment.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    update({ canPrompt: true });
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    update({ canPrompt: false, installed: true });
  });
}

export function subscribeInstall(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getInstallSnapshot = () => snapshot;
export const getInstallServerSnapshot = () => SERVER_SNAPSHOT;

/** Affiche l'invite native. Renvoie l'issue, ou null si l'invite n'est plus disponible. */
export async function promptInstall(): Promise<"accepted" | "dismissed" | null> {
  const prompt = deferredPrompt;
  if (!prompt) return null;
  // Un événement ne peut servir qu'une fois.
  deferredPrompt = null;
  update({ canPrompt: false });
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  if (outcome === "accepted") update({ installed: true });
  return outcome;
}
