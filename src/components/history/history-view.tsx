"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChefHat, ChevronDown, CloudOff, History, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { useHousehold } from "@/components/household/household-provider";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { PageHeader } from "@/components/ui/page-header";
import { FoodListSkeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import { useFoodActions, useToday } from "@/lib/data";
import {
  dayHeading,
  fetchHistory,
  groupByDay,
  isRestorable,
  type HistoryAction,
  type HistoryEntry,
  type HistoryFilter,
} from "@/lib/data/history";
import { toUserMessage } from "@/lib/errors";
import { formatQuantity } from "@/lib/plural";
import { createClient } from "@/lib/supabase/client";
import { zoneOf } from "@/lib/storage/zones";
import { useRevealSelected } from "@/lib/use-reveal-selected";

const PAGE_SIZE = 30;
const MAX_REFRESH = 200;

const FILTERS: { value: HistoryFilter; label: string; empty: string }[] = [
  { value: "all", label: "Tout", empty: "Rien pour l'instant" },
  { value: "consumed", label: "Consommés", empty: "Rien de consommé pour l'instant" },
  { value: "discarded", label: "Jetés", empty: "Rien de jeté, bravo" },
  { value: "used_in_meal", label: "Dans un plat", empty: "Aucun plat préparé pour l'instant" },
];

const ACTIONS: Record<HistoryAction, { label: string; icon: LucideIcon }> = {
  consumed: { label: "Consommé", icon: Check },
  discarded: { label: "Jeté", icon: Trash2 },
  used_in_meal: { label: "Dans un plat", icon: ChefHat },
};

type State = {
  entries: HistoryEntry[];
  hasMore: boolean;
  status: "loading" | "ready" | "error";
  error: string | null;
};
const LOADING: State = { entries: [], hasMore: false, status: "loading", error: null };

/** Ce qui n'est plus en stock, par jour, avec remise en stock possible. */
export function HistoryView() {
  const { household, user, timezone } = useHousehold();
  const { restoreFood } = useFoodActions();
  const { toast } = useToast();
  const today = useToday(timezone);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [state, setState] = useState<State>(LOADING);
  const [loadingMore, setLoadingMore] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  /** Incrémenté pour relire l'historique avec le filtre courant, même après une attente. */
  const [refresh, setRefresh] = useState(0);
  const reload = () => setRefresh((n) => n + 1);
  const filterRow = useRevealSelected<HTMLDivElement>(filter);
  /** Nombre de lignes affichées, pour qu'une actualisation n'en fasse pas disparaître. */
  const shown = useRef(0);
  const sequence = useRef(0);

  const cancelPending = useCallback(() => {
    sequence.current++;
  }, []);

  useEffect(() => {
    shown.current = state.entries.length;
  }, [state.entries]);

  const load = useCallback(async () => {
    const seq = ++sequence.current;
    const limit = Math.min(Math.max(shown.current, PAGE_SIZE), MAX_REFRESH);
    try {
      const page = await fetchHistory(createClient(), household.id, { filter, limit });
      if (seq === sequence.current) setState({ ...page, status: "ready", error: null });
    } catch (e) {
      if (seq !== sequence.current) return;
      const error = toUserMessage(e, "Impossible de charger l'historique. Vérifie ta connexion.");
      setState((s) => ({ ...s, status: s.status === "ready" ? "ready" : "error", error }));
    }
  }, [household.id, filter]);

  // Rejoué quand l'onglet revient à l'écran : la page est conservée masquée entre-temps.
  useEffect(() => {
    void load();
    const onVisible = () => {
      if (document.visibilityState === "visible") void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onVisible);
    return () => {
      cancelPending();
      setLoadingMore(false);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onVisible);
    };
  }, [load, cancelPending, refresh]);

  const retry = () => {
    setState((s) => (s.status === "error" ? LOADING : { ...s, error: null }));
    reload();
  };

  const selectFilter = (next: HistoryFilter) => {
    if (next === filter) return;
    shown.current = 0;
    setState(LOADING);
    setOpenId(null);
    setFilter(next);
  };

  const loadMore = async () => {
    const after = state.entries.at(-1);
    if (!after || loadingMore) return;
    const seq = ++sequence.current;
    setLoadingMore(true);
    try {
      const page = await fetchHistory(createClient(), household.id, { filter, limit: PAGE_SIZE, after });
      if (seq !== sequence.current) return;
      setState((s) => {
        const known = new Set(s.entries.map((e) => e.id));
        return {
          ...s,
          entries: [...s.entries, ...page.entries.filter((e) => !known.has(e.id))],
          hasMore: page.hasMore,
          error: null,
        };
      });
    } catch (e) {
      if (seq === sequence.current) toast({ tone: "error", message: toUserMessage(e, "Impossible de charger la suite.") });
    } finally {
      setLoadingMore(false);
    }
  };

  const restore = async (entry: HistoryEntry) => {
    const { food } = entry;
    if (!entry.food_id || !food || restoringId) return;
    setRestoringId(entry.id);
    const result = await restoreFood(entry.food_id, { consumptionId: entry.id });
    setRestoringId(null);
    if (!result.ok) {
      toast({ tone: "error", message: result.error });
      reload(); // quelqu'un d'autre a pu agir entre-temps
      return;
    }
    setOpenId(null);
    setState((s) => ({
      ...s,
      entries: s.entries
        .filter((e) => e.id !== entry.id)
        .map((e) => (e.food_id === entry.food_id ? { ...e, food: { ...food, status: "active", closed_at: null } } : e)),
    }));
    toast({ message: `De retour ${zoneOf(result.data.storage).at} : ${entry.food_name}` });
    reload();
  };

  const days = useMemo(() => groupByDay(state.entries, timezone), [state.entries, timezone]);
  const timeFormat = useMemo(
    () => new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: timezone }),
    [timezone],
  );
  const emptyTitle = FILTERS.find((f) => f.value === filter)?.empty;

  return (
    <>
      <PageHeader title="Historique" className="pb-2" />
      <div className="sticky top-0 z-20 border-b border-line bg-paper px-5 pt-[env(safe-area-inset-top)]">
        <div
          ref={filterRow}
          role="group"
          aria-label="Filtrer l'historique"
          className="scroll-row my-1 flex items-center gap-2 overflow-x-auto py-1"
        >
          {FILTERS.map(({ value, label }) => (
            <Chip key={value} selected={value === filter} onClick={() => selectFilter(value)}>
              {label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-5 px-5 pt-4">
        {state.status === "loading" ? <FoodListSkeleton label="Chargement de l'historique…" /> : null}

        {state.status === "error" ? (
          <EmptyState
            icon={CloudOff}
            title="L'historique ne répond pas"
            description={state.error}
            className="px-0 py-8"
            action={<Button onClick={retry}>Réessayer</Button>}
          />
        ) : null}

        {state.status === "ready" ? (
          <>
            {state.error ? (
              <p role="status" className="flex items-center gap-2 border-y border-line text-meta text-ink-muted">
                <CloudOff size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
                <span className="min-w-0 flex-1 py-2">Historique peut-être pas à jour.</span>
                <button
                  type="button"
                  onClick={retry}
                  className="inline-flex h-11 items-center font-medium text-ink underline underline-offset-4"
                >
                  Réessayer
                </button>
              </p>
            ) : null}

            {state.entries.length === 0 ? (
              <EmptyState
                icon={History}
                title={emptyTitle}
                description="Ce que tu consommes, jettes ou cuisines apparaîtra ici."
                className="px-0 py-8"
              />
            ) : null}

            {days.map((day) => (
              <section key={day.date} aria-label={dayHeading(day.date, today)}>
                <h2 className="section-title pb-2">{dayHeading(day.date, today)}</h2>
                <ul className="divide-y divide-line overflow-hidden rounded-card border border-line bg-surface">
                  {day.entries.map((entry) => (
                    <HistoryRow
                      key={entry.id}
                      entry={entry}
                      author={entry.user_id === user.id ? "toi" : entry.author?.display_name || "un ancien membre"}
                      time={timeFormat.format(new Date(entry.occurred_at))}
                      open={entry.id === openId}
                      onToggle={() => setOpenId(entry.id === openId ? null : entry.id)}
                      restoring={entry.id === restoringId}
                      onRestore={() => void restore(entry)}
                    />
                  ))}
                </ul>
              </section>
            ))}

            {state.hasMore ? (
              <Button variant="secondary" fullWidth loading={loadingMore} onClick={() => void loadMore()}>
                {loadingMore ? "Chargement…" : "Voir plus ancien"}
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
    </>
  );
}

function HistoryRow({
  entry,
  author,
  time,
  open,
  onToggle,
  restoring,
  onRestore,
}: {
  entry: HistoryEntry;
  author: string;
  time: string;
  open: boolean;
  onToggle: () => void;
  restoring: boolean;
  onRestore: () => void;
}) {
  const panelId = useId();
  const { label, icon: Icon } = ACTIONS[entry.action];
  const mealName = entry.meal?.food?.name;

  const content = (
    <>
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-ink-muted" />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-item font-medium">{entry.food_name}</span>
          {entry.food_kind === "prepared_meal" ? (
            <span className="shrink-0 self-center rounded-full bg-meal-soft px-1.5 text-[12px] leading-5 font-medium text-meal">
              Plat
            </span>
          ) : null}
          {entry.quantity !== null ? (
            <span className="shrink-0 text-meta text-ink-muted tabular">{formatQuantity(entry.quantity, entry.unit)}</span>
          ) : null}
        </span>
        {/* Le nom du plat cède la place en premier : l'auteur et l'heure restent lisibles. */}
        <span className="flex gap-1 text-meta text-ink-muted">
          <span className="truncate">{mealName ? `Dans ${mealName}` : label}</span>
          <span className="max-w-1/2 shrink-0 truncate">par {author}</span>
          <span className="shrink-0 tabular">· {time}</span>
        </span>
      </span>
    </>
  );

  if (!isRestorable(entry)) return <li className="flex min-h-14 items-center gap-3 px-3 py-2">{content}</li>;

  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left -outline-offset-2"
      >
        {content}
        <ChevronDown
          size={18}
          strokeWidth={1.75}
          aria-hidden="true"
          className={cn("shrink-0 text-ink-muted transition-transform duration-150 ease-out-soft", open && "rotate-180")}
        />
      </button>
      <div id={panelId} hidden={!open} className="px-3 pb-3">
        <Button variant="secondary" fullWidth loading={restoring} onClick={onRestore}>
          <Undo2 size={18} strokeWidth={1.75} aria-hidden="true" />
          Remettre {zoneOf(entry.food?.storage ?? "fridge").at}
        </Button>
      </div>
    </li>
  );
}
