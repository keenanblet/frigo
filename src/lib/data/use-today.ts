"use client";

import { useEffect, useState } from "react";
import { msUntilNextMidnight, todayInZone, type IsoDate } from "@/lib/dates";

/**
 * Date du jour (YYYY-MM-DD) dans le fuseau donné, recalculée au prochain minuit
 * de ce fuseau et au retour au premier plan (sans requête réseau).
 */
export function useToday(timeZone: string): IsoDate {
  const [state, setState] = useState(() => ({ timeZone, today: todayInZone(timeZone) }));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      const today = todayInZone(timeZone);
      setState((s) => (s.timeZone === timeZone && s.today === today ? s : { timeZone, today }));
    };
    const schedule = () => {
      timer = setTimeout(() => {
        update();
        schedule();
      }, msUntilNextMidnight(timeZone) + 500);
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") update();
    };
    schedule();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [timeZone]);

  // Changement de fuseau : valeur recalculée immédiatement, sans attendre l'effet.
  return state.timeZone === timeZone ? state.today : todayInZone(timeZone);
}
