"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { Download, Share, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { isIOS, isStandalone, subscribeDisplayMode } from "@/lib/push/platform";
import {
  getInstallServerSnapshot,
  getInstallSnapshot,
  promptInstall,
  subscribeInstall,
} from "./install-store";

const DISMISS_KEY = "frigo:install-prompt-dismissed";

// --- Masquage mémorisé (localStorage), lu via useSyncExternalStore -----------
const dismissListeners = new Set<() => void>();

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISS_KEY) !== null;
  } catch {
    return false;
  }
}

function subscribeDismissed(listener: () => void) {
  dismissListeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === DISMISS_KEY) listener();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    dismissListeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function rememberDismissed() {
  try {
    window.localStorage.setItem(DISMISS_KEY, new Date().toISOString());
  } catch {
    // Stockage indisponible (navigation privée) : masqué pour cette session seulement.
  }
  dismissListeners.forEach((listener) => listener());
}

type DisplayContext = "server" | "standalone" | "ios" | "browser";

function getDisplayContext(): DisplayContext {
  if (isStandalone()) return "standalone";
  return isIOS() ? "ios" : "browser";
}

export type InstallPromptProps = {
  className?: string;
  /** Affiche la croix « Masquer » (mémorisée sur l'appareil). Vrai par défaut. */
  dismissible?: boolean;
};

/**
 * Invite à installer Frigo sur l'écran d'accueil.
 *  - Android / desktop Chromium : bouton qui ouvre l'invite native (`beforeinstallprompt`).
 *  - iOS / iPadOS : instructions « Partager → Sur l'écran d'accueil → Ajouter ».
 *  - Ne rend rien si l'app est déjà installée, si l'invite native n'est pas
 *    disponible (Firefox, Safari macOS…) ou si l'utilisateur l'a masquée.
 */
export function InstallPrompt({ className, dismissible = true }: InstallPromptProps) {
  const context = useSyncExternalStore<DisplayContext>(
    subscribeDisplayMode,
    getDisplayContext,
    () => "server",
  );
  const install = useSyncExternalStore(subscribeInstall, getInstallSnapshot, getInstallServerSnapshot);
  const dismissed = useSyncExternalStore(subscribeDismissed, readDismissed, () => true);
  const [prompting, setPrompting] = useState(false);
  const titleId = useId();

  if (context === "server" || context === "standalone" || install.installed) return null;
  if (dismissible && dismissed) return null;
  if (context === "browser" && !install.canPrompt) return null;

  const handleInstall = async () => {
    setPrompting(true);
    try {
      await promptInstall();
    } finally {
      setPrompting(false);
    }
  };

  return (
    <section
      aria-labelledby={titleId}
      className={cn("relative rounded-card border border-line bg-surface p-4", className)}
    >
      {dismissible ? (
        <button
          type="button"
          onClick={rememberDismissed}
          aria-label="Masquer cette suggestion"
          className="absolute top-1.5 right-1.5 inline-flex size-11 items-center justify-center rounded-control text-ink-muted hover:bg-sunken"
        >
          <X aria-hidden="true" size={18} strokeWidth={1.75} />
        </button>
      ) : null}

      <h2 id={titleId} className="pr-10 text-item font-medium">
        Installe Frigo sur ton écran d&apos;accueil
      </h2>

      {context === "ios" ? (
        <>
          <p className="mt-1 text-body text-ink-muted">
            C&apos;est indispensable pour recevoir les rappels sur iPhone et iPad.
          </p>
          <ol className="mt-3 space-y-2 text-body">
            <li className="flex items-center gap-3">
              <StepNumber n={1} />
              <span>
                Touche <Share aria-hidden="true" size={16} strokeWidth={1.75} className="inline align-[-3px]" />{" "}
                <strong className="font-medium">Partager</strong> dans la barre du navigateur
              </span>
            </li>
            <li className="flex items-center gap-3">
              <StepNumber n={2} />
              <span>
                Choisis{" "}
                <SquarePlus aria-hidden="true" size={16} strokeWidth={1.75} className="inline align-[-3px]" />{" "}
                <strong className="font-medium">Sur l&apos;écran d&apos;accueil</strong>
              </span>
            </li>
            <li className="flex items-center gap-3">
              <StepNumber n={3} />
              <span>
                Touche <strong className="font-medium">Ajouter</strong>, puis ouvre Frigo depuis l&apos;icône
              </span>
            </li>
          </ol>
        </>
      ) : (
        <>
          <p className="mt-1 text-body text-ink-muted">
            Frigo s&apos;ouvre en un tap, en plein écran, comme une app.
          </p>
          <Button className="mt-3" onClick={handleInstall} loading={prompting}>
            <Download aria-hidden="true" size={18} strokeWidth={1.75} />
            Installer l&apos;app
          </Button>
        </>
      )}
    </section>
  );
}

function StepNumber({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-sunken text-meta font-medium tabular"
    >
      {n}
    </span>
  );
}
