"use client";

import { useState, useTransition } from "react";
import { LogOut } from "lucide-react";
import { leaveHousehold } from "@/actions/household";
import { useHousehold } from "@/components/household/household-provider";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";

/** « Quitter le foyer » avec confirmation dans une feuille (action irréversible pour l'utilisateur). */
export function LeaveHousehold({ memberCount, ownerCount }: { memberCount: number; ownerCount: number }) {
  const { household, isOwner } = useHousehold();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const consequence =
    memberCount <= 1
      ? "Il n'y a plus que toi : le foyer et tout son contenu (aliments, historique) seront supprimés définitivement."
      : isOwner && ownerCount <= 1
        ? "Le membre le plus ancien deviendra propriétaire. Tu pourras revenir avec une nouvelle invitation."
        : "Les autres membres gardent le frigo. Tu pourras revenir avec une nouvelle invitation.";

  const confirm = () =>
    startTransition(async () => {
      setError(null);
      const result = await leaveHousehold(household.id);
      // Succès : l'action redirige (foyer suivant ou /bienvenue).
      if (!result.ok) setError(result.error);
    });

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center gap-3 px-4 py-3 text-left text-body text-urgent transition-colors duration-150 ease-out-soft hover:bg-urgent-soft"
      >
        <LogOut size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
        Quitter « {household.name} »
      </button>
      <Sheet
        open={open}
        onClose={() => {
          if (!pending) setOpen(false);
        }}
        title={`Quitter « ${household.name} » ?`}
        description={consequence}
        footer={
          <>
            <Button variant="secondary" fullWidth onClick={() => setOpen(false)} disabled={pending}>
              Annuler
            </Button>
            <Button variant="danger" fullWidth onClick={confirm} loading={pending}>
              Quitter le foyer
            </Button>
          </>
        }
      >
        {error ? (
          <p role="alert" className="text-meta text-urgent">
            {error}
          </p>
        ) : null}
      </Sheet>
    </>
  );
}
