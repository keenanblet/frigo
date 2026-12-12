import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

export type EmptyStateProps = {
  /** Icône Lucide (dessinée au trait fin, couleur du texte secondaire). */
  icon?: LucideIcon;
  title: ReactNode;
  description?: ReactNode;
  /** Action éventuelle (ex. un <Button> ou un <Link className={buttonStyles()}>). */
  action?: ReactNode;
  className?: string;
};

export function EmptyState({ icon: Icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div className={cn("flex flex-col items-center px-8 py-14 text-center", className)}>
      {Icon ? <Icon aria-hidden="true" size={40} strokeWidth={1.25} className="mb-4 text-ink-muted" /> : null}
      <p className="font-serif text-[22px] leading-7 font-medium text-ink">{title}</p>
      {description ? <p className="mt-2 max-w-xs text-body text-ink-muted">{description}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}
