"use client";

import { useState, useTransition } from "react";
import { removeMember } from "@/actions/household";
import { useHousehold } from "@/components/household/household-provider";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { ROLE_LABELS, type HouseholdRole } from "@/lib/household/types";

export type MemberDTO = {
  userId: string;
  displayName: string;
  role: HouseholdRole;
  joinedAt: string;
};

export function MembersList({ members }: { members: MemberDTO[] }) {
  const { user, household, isOwner } = useHousehold();
  const { toast } = useToast();
  const [target, setTarget] = useState<MemberDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const close = () => {
    if (pending) return;
    setTarget(null);
    setError(null);
  };

  const confirmRemove = () => {
    if (!target) return;
    const removed = target;
    startTransition(async () => {
      const result = await removeMember(household.id, removed.userId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setTarget(null);
      setError(null);
      toast({ message: `${removed.displayName || "Le membre"} ne fait plus partie du foyer` });
    });
  };

  return (
    <>
      <ul>
        {members.map((m) => {
          const self = m.userId === user.id;
          return (
            <li key={m.userId} className="flex min-h-14 items-center gap-3 border-b border-line px-4 py-2.5 last:border-b-0">
              <span
                aria-hidden="true"
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-sunken text-body font-medium uppercase"
              >
                {(m.displayName || "?").slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-item font-medium">
                  {m.displayName || "Sans nom"}
                  {self ? <span className="font-normal text-ink-muted"> (toi)</span> : null}
                </p>
                <p className="text-meta text-ink-muted">{ROLE_LABELS[m.role]}</p>
              </div>
              {isOwner && !self ? (
                <Button
                  variant="ghost"
                  className="-mr-2 text-urgent"
                  onClick={() => setTarget(m)}
                  aria-label={`Retirer ${m.displayName || "ce membre"} du foyer`}
                >
                  Retirer
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <Sheet
        open={target !== null}
        onClose={close}
        title={`Retirer ${target?.displayName || "ce membre"} ?`}
        description="Cette personne n'aura plus accès au frigo du foyer. Elle pourra revenir avec une nouvelle invitation."
        footer={
          <>
            <Button variant="secondary" fullWidth onClick={close} disabled={pending}>
              Annuler
            </Button>
            <Button variant="danger" fullWidth onClick={confirmRemove} loading={pending}>
              Retirer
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
