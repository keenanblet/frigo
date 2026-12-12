"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useBasket } from "@/lib/basket/use-basket";

/** Rappel d'un panier d'ajout laissé en plan : un tap suffit pour le ranger. */
export function PendingBasket() {
  const { items, saving, error, putAway } = useBasket();
  if (items.length === 0) return null;
  const one = items.length === 1;

  return (
    <section aria-label="Panier en attente" className="rounded-card border border-line bg-surface py-2 pr-2 pl-4">
      <div className="flex items-center gap-2">
        <Link href="/ajouter" className="flex min-h-11 min-w-0 flex-1 flex-col justify-center">
          <span className="text-body font-medium">
            {items.length} {one ? "aliment pas encore rangé" : "aliments pas encore rangés"}
          </span>
          <span className="truncate text-meta text-ink-muted">{items.map((i) => i.name).join(", ")}</span>
        </Link>
        <Button variant="secondary" loading={saving} onClick={() => void putAway()}>
          Ranger
        </Button>
      </div>
      {error ? (
        <p role="alert" className="pt-1 pb-1 text-meta text-urgent">
          {error}
        </p>
      ) : null}
    </section>
  );
}
