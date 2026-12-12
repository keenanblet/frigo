"use client";

import { useEffect, useRef } from "react";

const MARGIN = 20;

/**
 * Garde visible la puce active (`data-active` ou `aria-pressed="true"`) d'une
 * ligne défilante, sans jamais faire défiler la page verticalement.
 */
export function useRevealSelected<T extends HTMLElement>(selected: string | null) {
  const ref = useRef<T>(null);

  useEffect(() => {
    // Image suivante : dans une feuille, la ligne n'a de largeur qu'après showModal().
    const frame = requestAnimationFrame(() => {
      const row = ref.current;
      const chip = row?.querySelector<HTMLElement>('[data-active], [aria-pressed="true"]');
      if (!row || !chip) return;
      const start = chip.getBoundingClientRect().left - row.getBoundingClientRect().left;
      const end = start + chip.offsetWidth;
      if (start < MARGIN) row.scrollBy({ left: start - MARGIN });
      else if (end > row.clientWidth - MARGIN) row.scrollBy({ left: end - row.clientWidth + MARGIN });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected]);

  return ref;
}
