import { useId, type ReactNode } from "react";
import { cn } from "@/lib/cn";

/** Groupe de réglages façon liste groupée iOS : titre de section + carte à filets. */
export function SettingsSection({
  title,
  description,
  children,
  className,
  bare = false,
}: {
  title: string;
  /** Texte d'aide sous la carte. */
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Contenu rendu tel quel, sans carte (composant qui a déjà ses propres cartes). */
  bare?: boolean;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn("mt-7 px-5", className)}>
      <h2 id={id} className="section-title mb-2 px-1">
        {title}
      </h2>
      {bare ? (
        children
      ) : (
        <div className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">{children}</div>
      )}
      {description ? <p className="mt-2 px-1 text-meta text-ink-muted">{description}</p> : null}
    </section>
  );
}

/** Ligne libellé / valeur en lecture seule. */
export function SettingsRow({ label, value, meta }: { label: ReactNode; value?: ReactNode; meta?: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-body">{label}</p>
        {meta ? <p className="text-meta text-ink-muted">{meta}</p> : null}
      </div>
      {value !== undefined ? <div className="min-w-0 truncate text-right text-body text-ink-muted">{value}</div> : null}
    </div>
  );
}
