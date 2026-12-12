"use client";

import { useEffect, useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";
import { useKeyboardInset } from "@/lib/use-keyboard-inset";

export type SheetProps = {
  open: boolean;
  /** Appelé sur Échap, tap sur le fond ou bouton Fermer. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Zone d'actions collée en bas (boutons). */
  footer?: ReactNode;
  /** Masque visuellement le titre (il reste le nom accessible). */
  hideTitle?: boolean;
  className?: string;
};

/**
 * Feuille qui s'ouvre par le bas, sans bibliothèque : `<dialog>` natif en mode
 * modal (piège de focus, Échap, couche supérieure). Une seule à la fois.
 */
export function Sheet({ open, onClose, title, description, children, footer, hideTitle, className }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();
  const keyboard = useKeyboardInset();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Page masquée par <Activity> : une feuille restée ouverte bloquerait le défilement des autres écrans.
  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose(); // tap sur le fond
      }}
      // Le clavier virtuel passe par-dessus la page : la feuille et ses boutons remontent d'autant.
      style={keyboard ? { bottom: keyboard, maxHeight: `calc(100dvh - ${keyboard}px - 12px)` } : undefined}
      className={cn(
        "fixed inset-x-0 top-auto bottom-0 m-0 w-full max-w-none p-0",
        "max-h-[90dvh] overflow-hidden rounded-t-[14px] border-t border-line bg-surface text-ink shadow-sheet",
        "backdrop:bg-ink/30 open:flex open:flex-col open:motion-safe:animate-sheet-in",
        "sm:inset-x-auto sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2",
        className,
      )}
    >
      <div className="flex justify-center pt-2" aria-hidden="true">
        <span className="h-1 w-9 rounded-full bg-line" />
      </div>
      <div className="flex items-start justify-between gap-3 px-5 pt-2 pb-3">
        <div className="min-w-0">
          <h2 id={titleId} className={cn("text-item font-semibold", hideTitle && "sr-only")}>
            {title}
          </h2>
          {description ? (
            <p id={descId} className="mt-0.5 text-meta text-ink-muted">
              {description}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer"
          className="-mt-1 -mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-control text-ink-muted hover:bg-sunken"
        >
          <X size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4">{children}</div>
      {footer ? (
        <div className="flex gap-2 border-t border-line px-5 pt-3 pb-[calc(env(safe-area-inset-bottom)+12px)]">
          {footer}
        </div>
      ) : (
        <div className="pb-[env(safe-area-inset-bottom)]" />
      )}
    </dialog>
  );
}
