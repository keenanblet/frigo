"use client";

import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { cn } from "@/lib/cn";

export type ToastOptions = {
  message: ReactNode;
  /** Action proposée, typiquement « Annuler » ou « Réessayer ». */
  action?: { label: string; onAction: () => void };
  /** Durée d'affichage en ms (5 000 par défaut). */
  duration?: number;
  tone?: "default" | "error";
};

type ToastItem = ToastOptions & { id: number };

type ToastContextValue = {
  /** Affiche un toast (remplace le précédent) et renvoie son id. */
  toast: (options: ToastOptions) => number;
  dismiss: (id?: number) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

/**
 * Un seul toast à la fois, au-dessus de la barre de navigation, annoncé via
 * aria-live. Le minuteur est suspendu tant que le toast a le focus ou le survol.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [current, setCurrent] = useState<ToastItem | null>(null);
  const [paused, setPaused] = useState(false);
  const nextId = useRef(1);

  const dismiss = useCallback((id?: number) => {
    setCurrent((c) => (c && (id === undefined || c.id === id) ? null : c));
    setPaused(false);
  }, []);

  const toast = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    setCurrent({ duration: 5000, tone: "default", ...options, id });
    return id;
  }, []);

  useEffect(() => {
    if (!current || paused) return;
    const timer = setTimeout(() => dismiss(current.id), current.duration);
    return () => clearTimeout(timer);
  }, [current, paused, dismiss]);

  const value = useMemo(() => ({ toast, dismiss }), [toast, dismiss]);

  return (
    <ToastContext value={value}>
      {children}
      <div
        aria-live="polite"
        aria-atomic="true"
        className="pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4"
        style={{ bottom: "calc(var(--bottom-inset) + env(safe-area-inset-bottom) + 12px)" }}
      >
        {current ? (
          <div
            key={current.id}
            role={current.tone === "error" ? "alert" : "status"}
            onMouseEnter={() => setPaused(true)}
            onMouseLeave={() => setPaused(false)}
            onFocus={() => setPaused(true)}
            onBlur={() => setPaused(false)}
            className={cn(
              "pointer-events-auto flex min-h-12 w-full max-w-md items-center gap-3 rounded-card bg-ink py-1.5 pr-1.5 pl-4 text-paper",
              "shadow-sheet motion-safe:animate-toast-in",
            )}
          >
            {current.tone === "error" ? (
              <CircleAlert size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
            ) : null}
            <p className="min-w-0 flex-1 text-body">{current.message}</p>
            {current.action ? (
              <button
                type="button"
                onClick={() => {
                  current.action?.onAction();
                  dismiss(current.id);
                }}
                className="inline-flex h-11 shrink-0 items-center rounded-control px-3 text-body font-semibold underline-offset-4 hover:underline focus-visible:outline-paper"
              >
                {current.action.label}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </ToastContext>
  );
}

export function useToast(): ToastContextValue {
  const ctx = use(ToastContext);
  if (!ctx) throw new Error("useToast doit être utilisé dans un <ToastProvider>.");
  return ctx;
}
