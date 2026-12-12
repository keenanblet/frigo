"use client";

import { useSyncExternalStore } from "react";
import { X } from "lucide-react";

const KEY = "frigo:gesture-hint-seen";
const listeners = new Set<() => void>();
let hidden: boolean | null = null;

function isHidden(): boolean {
  if (hidden === null) {
    try {
      hidden = window.localStorage.getItem(KEY) !== null;
    } catch {
      hidden = false;
    }
  }
  return hidden;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function hide() {
  hidden = true;
  try {
    window.localStorage.setItem(KEY, "1");
  } catch {
    // Stockage indisponible : masqué pour cette session.
  }
  listeners.forEach((listener) => listener());
}

/** Les gestes de la carte, expliqués une seule fois. */
export function FirstFoodHint() {
  const dismissed = useSyncExternalStore(subscribe, isHidden, () => true);
  if (dismissed) return null;
  return (
    <div className="flex items-start gap-2 border-t border-line pt-2">
      <p className="flex-1 pt-2.5 text-meta text-ink-muted">
        Touche le cercle quand c&apos;est mangé. Glisse la carte vers la gauche pour la modifier ou jeter
        l&apos;aliment.
      </p>
      <button
        type="button"
        onClick={hide}
        aria-label="Masquer cette aide"
        className="-mr-3 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted hover:text-ink"
      >
        <X size={18} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  );
}
