"use client";

import { useEffect } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Recharge la page ; recharge aussi automatiquement au retour du réseau. */
export function RetryButton() {
  useEffect(() => {
    const reload = () => window.location.reload();
    window.addEventListener("online", reload);
    return () => window.removeEventListener("online", reload);
  }, []);

  return (
    <Button variant="secondary" onClick={() => window.location.reload()}>
      <RotateCw aria-hidden="true" size={18} strokeWidth={1.75} />
      Réessayer
    </Button>
  );
}
