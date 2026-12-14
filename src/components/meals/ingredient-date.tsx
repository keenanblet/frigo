import { CalendarDays, Package } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ExpirySource } from "@/lib/data";
import { daysLeft, formatExpiry, NO_DATE, type IsoDate } from "@/lib/dates";

/**
 * Date d'un ingrédient avec son origine. L'étiquette d'emballage a son icône et
 * son mot, pour ne jamais se confondre avec la durée estimée du plat.
 */
export function IngredientDate({
  date,
  source,
  today,
  flagExpired = false,
}: {
  date: IsoDate;
  source: ExpirySource | null;
  today: IsoDate;
  /** Signale une date dépassée au jour `today`. */
  flagExpired?: boolean;
}) {
  const printed = source === "package_dlc" || source === "package_ddm";
  const Icon = printed ? Package : CalendarDays;
  const expired = flagExpired && daysLeft(date, today) < 0;
  return (
    <span className={cn("flex items-center gap-1.5 text-meta", expired ? "text-urgent" : "text-ink-muted")}>
      <Icon size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
      <span>
        {date === NO_DATE
          ? "Sans date"
          : `${printed ? "Emballage" : source === "estimated_rule" ? "Estimée" : "Date notée"} : ${formatExpiry(date, today)}`}
        {expired ? ", dépassée" : ""}
      </span>
    </span>
  );
}
