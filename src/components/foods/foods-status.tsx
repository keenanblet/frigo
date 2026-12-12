"use client";

import { CloudOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useFoods } from "@/lib/data";

/** Premier chargement impossible : rien à montrer. */
export function FoodsError() {
  const { error, reload } = useFoods();
  return (
    <EmptyState
      icon={CloudOff}
      title="Le frigo ne répond pas"
      description={error ?? "Vérifie ta connexion, puis réessaie."}
      className="px-0 py-8"
      action={<Button onClick={() => void reload()}>Réessayer</Button>}
    />
  );
}

/** Actualisation échouée alors qu'une liste est déjà affichée. */
export function RefreshNotice() {
  const { status, error, reload } = useFoods();
  if (status !== "ready" || !error) return null;
  return (
    <p role="status" className="flex items-center gap-2 border-y border-line text-meta text-ink-muted">
      <CloudOff size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
      <span className="min-w-0 flex-1 py-2">Liste peut-être pas à jour.</span>
      <button
        type="button"
        onClick={() => void reload()}
        className="inline-flex h-11 items-center font-medium text-ink underline underline-offset-4"
      >
        Réessayer
      </button>
    </p>
  );
}
