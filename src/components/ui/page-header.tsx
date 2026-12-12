import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type PageHeaderProps = {
  title: ReactNode;
  /** Ligne secondaire sous le titre (compteur, sous-titre). */
  subtitle?: ReactNode;
  /** Boutons d'icône à droite (Button size="icon"). */
  actions?: ReactNode;
  className?: string;
};

/** En-tête d'écran : titre en Newsreader 28/32, marge haute qui respecte l'encoche iOS. */
export function PageHeader({ title, subtitle, actions, className }: PageHeaderProps) {
  return (
    <header className={cn("px-5 pt-[calc(env(safe-area-inset-top)+20px)] pb-4", className)}>
      <div className="flex items-start justify-between gap-3">
        <h1 className="font-serif text-title font-medium tracking-[-0.01em]">{title}</h1>
        {actions ? <div className="-mr-2 flex items-center">{actions}</div> : null}
      </div>
      {subtitle ? <p className="mt-1 text-body text-ink-muted">{subtitle}</p> : null}
    </header>
  );
}
