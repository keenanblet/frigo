import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/** Bloc de chargement neutre (léger miroitement, coupé si prefers-reduced-motion). */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("rounded-control bg-sunken motion-safe:animate-skeleton", className)}
      {...props}
    />
  );
}

/** Squelette à la forme exacte d'une carte d'aliment : cercle, deux barres, pastille. */
export function FoodCardSkeleton() {
  return (
    <div className="flex h-14 items-center gap-3 rounded-card border border-line bg-surface px-3" aria-hidden="true">
      <Skeleton className="size-[22px] rounded-full" />
      <div className="flex flex-1 flex-col gap-1.5">
        <Skeleton className="h-3.5 w-2/5" />
        <Skeleton className="h-3 w-1/3" />
      </div>
      <Skeleton className="h-6 w-10 rounded-full" />
    </div>
  );
}

export function FoodListSkeleton({ count = 5, label = "Chargement…" }: { count?: number; label?: string }) {
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{label}</span>
      {Array.from({ length: count }, (_, i) => (
        <FoodCardSkeleton key={i} />
      ))}
    </div>
  );
}
