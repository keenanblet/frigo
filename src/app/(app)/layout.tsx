import { Suspense } from "react";
import { BottomNav } from "@/components/layout/bottom-nav";
import { FoodInteractionsProvider } from "@/components/foods/food-interactions";
import { HouseholdProvider } from "@/components/household/household-provider";
import { FoodListSkeleton } from "@/components/ui/skeleton";
import { FoodReferenceProvider } from "@/lib/data/food-reference";
import { FoodsProvider } from "@/lib/data/foods";
import { getActiveFoods, getFoodReference } from "@/lib/data/server";
import { getCurrentHousehold } from "@/lib/household/server";

/**
 * Coquille des écrans connectés. La coquille (navigation) est statique ; la
 * session et le foyer actif sont lus derrière un <Suspense> (cacheComponents) :
 * pas de session → /login, pas de foyer → /bienvenue (getCurrentHousehold).
 * Les providers sont recréés (`key`) quand le foyer actif change.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <main className="mx-auto min-h-dvh max-w-lg pb-[calc(64px+env(safe-area-inset-bottom)+16px)]">
        <Suspense fallback={<AppFallback />}>
          <HouseholdShell>{children}</HouseholdShell>
        </Suspense>
      </main>
      <BottomNav />
    </>
  );
}

async function HouseholdShell({ children }: { children: React.ReactNode }) {
  const current = await getCurrentHousehold();
  const [initialFoods, reference] = await Promise.all([
    getActiveFoods(current.household.id),
    getFoodReference(current.household.id),
  ]);

  return (
    <HouseholdProvider key={current.household.id} value={current}>
      <FoodsProvider key={current.household.id} initialFoods={initialFoods}>
        <FoodReferenceProvider initial={reference}>
          <FoodInteractionsProvider>{children}</FoodInteractionsProvider>
        </FoodReferenceProvider>
      </FoodsProvider>
    </HouseholdProvider>
  );
}

function AppFallback() {
  return (
    <div className="px-5 pt-[calc(env(safe-area-inset-top)+20px)]">
      <div className="mb-6 h-8 w-32 rounded-control bg-sunken" aria-hidden="true" />
      <FoodListSkeleton label="Chargement du foyer…" />
    </div>
  );
}
