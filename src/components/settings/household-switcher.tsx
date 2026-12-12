"use client";

import { useTransition, useState } from "react";
import Link from "next/link";
import { Check, ChevronRight, Plus } from "lucide-react";
import { switchHousehold } from "@/actions/household";
import { useHousehold } from "@/components/household/household-provider";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { ROLE_LABELS } from "@/lib/household/types";

/** Liste des foyers de l'utilisateur : changer de foyer actif, en créer / rejoindre un autre. */
export function HouseholdSwitcher() {
  const { household, households } = useHousehold();
  const { toast } = useToast();
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const select = (id: string, name: string) => {
    setPendingId(id);
    startTransition(async () => {
      const result = await switchHousehold(id);
      setPendingId(null);
      toast(result.ok ? { message: `Foyer « ${name} » activé` } : { message: result.error, tone: "error" });
    });
  };

  return (
    <>
      {households.length > 1 ? (
        <ul>
          {households.map((h) => {
            const active = h.id === household.id;
            return (
              <li key={h.id} className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-item font-medium">{h.name}</p>
                  <p className="text-meta text-ink-muted">
                    {ROLE_LABELS[h.role]}
                    {active ? " · foyer actif" : ""}
                  </p>
                </div>
                {active ? (
                  <Check size={20} strokeWidth={1.75} aria-hidden="true" className="mr-1 shrink-0 text-accent" />
                ) : (
                  <Button
                    variant="secondary"
                    onClick={() => select(h.id, h.name)}
                    loading={pendingId === h.id}
                    disabled={pendingId !== null}
                    aria-label={`Utiliser le foyer ${h.name}`}
                  >
                    Utiliser
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      <Link
        href="/bienvenue"
        className="flex min-h-12 items-center gap-3 px-4 py-3 text-body transition-colors duration-150 ease-out-soft hover:bg-sunken"
      >
        <Plus size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-muted" />
        <span className="flex-1">Créer ou rejoindre un autre foyer</span>
        <ChevronRight size={18} strokeWidth={1.75} aria-hidden="true" className="text-ink-muted" />
      </Link>
    </>
  );
}
