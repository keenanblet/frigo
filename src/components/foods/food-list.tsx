"use client";

import { cn } from "@/lib/cn";
import { useFoodReference, useFoods, type FoodWithUrgency } from "@/lib/data";
import { FoodCard } from "./food-card";
import { useFoodInteractions, useLeavingFoods } from "./food-interactions";

export type FoodSelection = {
  selectedIds: ReadonlySet<string>;
  toggle: (id: string) => void;
};

/** Liste de cartes avec consommation, glissement et détail déjà branchés. */
export function FoodList({
  foods,
  selection,
  onLongPress,
  showZone,
  label,
  className,
}: {
  foods: FoodWithUrgency[];
  selection?: FoodSelection | null;
  onLongPress?: (id: string) => void;
  showZone?: boolean;
  label?: string;
  className?: string;
}) {
  const { today, soonThreshold, byId } = useFoods();
  const { categoryById } = useFoodReference();
  const { consume, discard, openDetail } = useFoodInteractions();
  const leaving = useLeavingFoods();

  return (
    <ul aria-label={label} className={cn("flex flex-col", className)}>
      {foods.map((food) => (
        <FoodCard
          key={food.id}
          food={food}
          today={today}
          soonThreshold={soonThreshold}
          categoryName={(food.category_id && categoryById.get(food.category_id)?.name) || null}
          showZone={showZone}
          leaving={byId.has(food.id) ? undefined : leaving.get(food.id)?.action}
          onConsume={() => consume([food])}
          onDiscard={() => discard([food])}
          onOpen={(mode) => openDetail(food.id, mode)}
          selection={
            selection
              ? { selected: selection.selectedIds.has(food.id), onToggle: () => selection.toggle(food.id) }
              : null
          }
          onLongPress={onLongPress ? () => onLongPress(food.id) : undefined}
        />
      ))}
    </ul>
  );
}
