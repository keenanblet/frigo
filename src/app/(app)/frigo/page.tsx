import type { Metadata } from "next";
import { FridgeView } from "@/components/fridge/fridge-view";
import { TransformAction } from "@/components/meals/transform-action";

export const metadata: Metadata = { title: "Mon frigo" };

export default function FridgePage() {
  return <FridgeView selectionActions={<TransformAction />} />;
}
