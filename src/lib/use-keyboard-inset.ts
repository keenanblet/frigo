"use client";

import { useSyncExternalStore } from "react";

function subscribe(listener: () => void) {
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", listener);
  viewport?.addEventListener("scroll", listener);
  return () => {
    viewport?.removeEventListener("resize", listener);
    viewport?.removeEventListener("scroll", listener);
  };
}

function getInset() {
  const viewport = window.visualViewport;
  if (!viewport || viewport.scale > 1.01) return 0; // zoom manuel : pas un clavier
  const inset = window.innerHeight - viewport.height - viewport.offsetTop;
  return inset > 80 ? Math.round(inset) : 0;
}

/**
 * Hauteur (px) masquée par le clavier virtuel. iOS et Android le superposent à
 * la page sans la redimensionner : un élément `fixed bottom-0` passerait dessous.
 */
export function useKeyboardInset(): number {
  return useSyncExternalStore(subscribe, getInset, () => 0);
}
