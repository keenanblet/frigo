"use client";

import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { Check, ChefHat, Pencil, Trash2 } from "lucide-react";
import { DateChip } from "@/components/ui/chip";
import { cn } from "@/lib/cn";
import type { FoodWithUrgency } from "@/lib/data";
import { formatExpiry, longDaysLabel, type IsoDate } from "@/lib/dates";
import { formatQuantity } from "@/lib/plural";
import { zoneOf } from "@/lib/storage/zones";

const ACTION_WIDTH = 72;
const OPEN_OFFSET = ACTION_WIDTH * 2;
const DRAG_THRESHOLD = 8;
const LONG_PRESS_MS = 450;

/** Une seule carte glissée à la fois, toutes listes confondues. */
let closeOpenCard: (() => void) | null = null;

export type FoodCardProps = {
  food: FoodWithUrgency;
  today: IsoDate;
  soonThreshold: number;
  categoryName: string | null;
  /** Indique la zone quand ce n'est pas le frigo (listes qui mélangent les zones). */
  showZone?: boolean;
  /** Action en cours : la carte s'anime puis disparaît. */
  leaving?: "consumed" | "discarded";
  onConsume: () => void;
  onDiscard: () => void;
  onOpen: (mode: "view" | "edit") => void;
  /** Mode sélection : toute la carte devient une case à cocher. */
  selection?: { selected: boolean; onToggle: () => void } | null;
  onLongPress?: () => void;
};

type Drag = { x: number; y: number; from: number; offset: number; active: boolean; width: number };

export function FoodCard({
  food,
  today,
  soonThreshold,
  categoryName,
  showZone = true,
  leaving,
  onConsume,
  onDiscard,
  onOpen,
  selection,
  onLongPress,
}: FoodCardProps) {
  const front = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const longPress = useRef<ReturnType<typeof setTimeout>>(undefined);
  // `revealed` : les actions sont visibles (glissement en cours ou carte ouverte).
  const [revealed, setRevealed] = useState(false);
  const [open, setOpen] = useState(false);

  const isMeal = food.kind === "prepared_meal";
  const expiry = formatExpiry(food.expiry_date, today);
  // Hors du frigo, la zone prend la place de la catégorie : la ligne reste lisible à 320 px.
  const zone = showZone && food.storage !== "fridge" ? zoneOf(food.storage) : null;
  const context = zone?.label ?? categoryName;

  useEffect(() => () => clearTimeout(longPress.current), []);

  const moveTo = (offset: number, animated: boolean) => {
    const el = front.current;
    if (!el) return;
    el.style.transitionDuration = animated ? "" : "0ms";
    el.style.transform = offset ? `translateX(${-offset}px)` : "";
  };

  const [close] = useState(() => () => {
    const el = front.current;
    if (el) {
      el.style.transitionDuration = "";
      el.style.transform = "";
    }
    setOpen(false);
  });

  const settle = (next: boolean) => {
    moveTo(next ? OPEN_OFFSET : 0, true);
    setOpen(next);
    if (next) {
      if (closeOpenCard !== close) closeOpenCard?.();
      closeOpenCard = close;
    } else if (closeOpenCard === close) {
      closeOpenCard = null;
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    suppressClick.current = false;
    if (e.button !== 0 || leaving) return;
    if (onLongPress && !selection) {
      longPress.current = setTimeout(() => {
        suppressClick.current = true;
        drag.current = null;
        navigator.vibrate?.(10);
        onLongPress();
      }, LONG_PRESS_MS);
    }
    if (selection) return;
    const from = open ? OPEN_OFFSET : 0;
    drag.current = { x: e.clientX, y: e.clientY, from, offset: from, active: false, width: e.currentTarget.clientWidth };
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dx) < DRAG_THRESHOLD && Math.abs(dy) < DRAG_THRESHOLD) return;
      clearTimeout(longPress.current);
      if (Math.abs(dy) > Math.abs(dx) || (dx > 0 && !d.from)) {
        drag.current = null; // défilement vertical, ou glissement vers la droite
        return;
      }
      d.active = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      setRevealed(true);
    }
    d.offset = Math.max(0, d.from - dx);
    moveTo(d.offset, false);
  };

  const endDrag = (cancelled: boolean) => {
    clearTimeout(longPress.current);
    const d = drag.current;
    drag.current = null;
    if (!d?.active) return;
    suppressClick.current = true;
    if (!cancelled && d.offset > Math.max(OPEN_OFFSET + 40, d.width * 0.6)) {
      settle(false);
      onDiscard(); // glissement complet
      return;
    }
    settle(!cancelled && d.offset > OPEN_OFFSET / 2);
  };

  const onClickCapture = (e: MouseEvent) => {
    if (suppressClick.current || open) {
      e.preventDefault();
      e.stopPropagation();
      if (open && !suppressClick.current) settle(false);
      suppressClick.current = false;
    }
  };

  const details = (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span
            className={cn(
              "truncate text-item font-medium line-through transition-colors duration-150",
              leaving ? "text-ink-muted decoration-ink-muted" : "decoration-transparent",
            )}
          >
            {food.name}
          </span>
          {isMeal ? (
            <span className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-meal-soft px-1.5 text-[12px] font-medium text-meal">
              <ChefHat size={13} strokeWidth={1.75} aria-hidden="true" />
              Plat
            </span>
          ) : null}
          {food.quantity !== null ? (
            <span className="shrink-0 text-meta text-ink-muted tabular">{formatQuantity(food.quantity, food.unit)}</span>
          ) : null}
        </span>
        <span className="flex items-center text-meta text-ink-muted">
          {zone ? <zone.icon size={14} strokeWidth={1.75} aria-hidden="true" className="mr-1 shrink-0" /> : null}
          {context ? <span className="truncate">{context}</span> : null}
          <span className="shrink-0 whitespace-pre">{context ? ` · ${expiry}` : expiry}</span>
        </span>
      </span>
      <DateChip days={food.daysLeft} soonThreshold={soonThreshold} />
    </>
  );

  return (
    <li
      className={cn(
        "grid transition-[grid-template-rows,opacity] delay-150 duration-[220ms] ease-out-soft",
        leaving ? "pointer-events-none grid-rows-[0fr] opacity-0" : "grid-rows-[1fr]",
      )}
      aria-hidden={leaving ? true : undefined}
    >
      <div className={cn("min-h-0 min-w-0", leaving && "overflow-hidden")}>
        <div className="pb-2">
          <div
            className={cn(
              "relative overflow-hidden rounded-card border border-line bg-surface",
              isMeal && "border-l-[3px] border-l-meal",
            )}
          >
            <div
              inert={!open}
              className={cn("absolute inset-y-0 right-0 flex", !revealed && "invisible")}
              style={{ width: OPEN_OFFSET }}
            >
              <SwipeAction
                label="Modifier"
                icon={<Pencil size={18} strokeWidth={1.75} aria-hidden="true" />}
                className="bg-sunken text-ink"
                onClick={() => {
                  settle(false);
                  onOpen("edit");
                }}
              />
              <SwipeAction
                label="Jeter"
                icon={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />}
                className="bg-urgent text-paper"
                onClick={() => {
                  settle(false);
                  onDiscard();
                }}
              />
            </div>

            <div
              ref={front}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={() => endDrag(false)}
              onPointerCancel={() => endDrag(true)}
              onClickCapture={onClickCapture}
              onContextMenu={(e) => {
                if (onLongPress) e.preventDefault();
              }}
              onTransitionEnd={(e) => {
                if (e.target === e.currentTarget && !open && !drag.current) setRevealed(false);
              }}
              className="relative flex min-h-14 touch-pan-y items-stretch bg-surface transition-transform duration-[240ms] ease-out-soft select-none [-webkit-touch-callout:none]"
            >
              {selection ? (
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={selection.selected}
                  aria-label={`${food.name}${zone ? `, ${zone.at}` : ""}, ${longDaysLabel(food.daysLeft, soonThreshold)}`}
                  onClick={selection.onToggle}
                  className={cn(
                    "flex min-w-0 flex-1 items-center gap-2 pr-3 text-left -outline-offset-2 transition-colors",
                    selection.selected && "bg-sunken",
                  )}
                >
                  <span className="inline-flex size-11 shrink-0 items-center justify-center">
                    <span
                      className={cn(
                        "inline-flex size-[22px] items-center justify-center rounded-[6px] border-[1.5px]",
                        selection.selected ? "border-accent bg-accent text-on-accent" : "border-ink-muted",
                      )}
                    >
                      {selection.selected ? <Check size={15} strokeWidth={2.5} aria-hidden="true" /> : null}
                    </span>
                  </span>
                  {details}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    aria-label={`Marquer ${food.name} comme consommé`}
                    onClick={onConsume}
                    className="group inline-flex w-11 shrink-0 items-center justify-center -outline-offset-2"
                  >
                    <span
                      className={cn(
                        "inline-flex size-[22px] items-center justify-center rounded-full border-[1.5px] transition-colors duration-150",
                        leaving === "consumed"
                          ? "border-fresh bg-fresh text-paper"
                          : "border-ink-muted text-transparent group-hover:border-fresh group-active:bg-fresh-soft",
                      )}
                    >
                      <Check size={14} strokeWidth={2.5} aria-hidden="true" />
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => onOpen("view")}
                    className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-3 text-left -outline-offset-2"
                  >
                    {details}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </li>
  );
}

function SwipeAction({
  label,
  icon,
  className,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  className: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("flex flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-medium -outline-offset-2", className)}
    >
      {icon}
      {label}
    </button>
  );
}
