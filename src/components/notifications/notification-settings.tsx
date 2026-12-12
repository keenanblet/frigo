"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { BellOff, BellRing, CircleAlert, Smartphone } from "lucide-react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/lib/cn";
import type { Database } from "@/lib/database.types";
import { createClient } from "@/lib/supabase/client";
import {
  disablePush,
  enablePush,
  getDevicePushState,
  toPushError,
  type DevicePushState,
} from "@/lib/push/client";
import { isIOS } from "@/lib/push/platform";
import { Switch } from "./switch";

type Client = SupabaseClient<Database>;

type Preferences = {
  enabled: boolean;
  offsets: number[];
  /** "HH:MM" */
  notifyTime: string;
};

type ContextState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "no-household" }
  | {
      status: "ready";
      userId: string;
      householdId: string;
      householdName: string;
      householdTimezone: string;
      prefs: Preferences;
    };

const OFFSET_OPTIONS = [
  { value: 3, label: "J-3" },
  { value: 2, label: "J-2" },
  { value: 1, label: "J-1" },
  { value: 0, label: "Jour J" },
] as const;

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

class LoadError extends Error {}

async function loadContext(householdIdOverride: string | undefined): Promise<ContextState> {
  const supabase = createClient();
  const { data: userData, error: userError } = await supabase.auth.getUser();
  if (userError || !userData.user) {
    throw new LoadError("Ta session a expiré. Reconnecte-toi pour gérer tes rappels.");
  }
  const userId = userData.user.id;

  let householdId = householdIdOverride ?? null;
  if (!householdId) {
    const { data: state, error } = await supabase
      .from("user_state")
      .select("last_household_id")
      .eq("user_id", userId)
      .maybeSingle();
    if (error) throw error;
    householdId = state?.last_household_id ?? null;
  }
  if (!householdId) {
    // Pas de foyer mémorisé : on prend le premier foyer rejoint.
    const { data: membership, error } = await supabase
      .from("household_members")
      .select("household_id")
      .eq("user_id", userId)
      .order("joined_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    householdId = membership?.household_id ?? null;
  }
  if (!householdId) return { status: "no-household" };

  const [prefsResult, householdResult] = await Promise.all([
    supabase
      .from("notification_preferences")
      .select("enabled, offsets, notify_time")
      .eq("household_id", householdId)
      .eq("user_id", userId)
      .maybeSingle(),
    supabase.from("households").select("name, timezone").eq("id", householdId).maybeSingle(),
  ]);
  if (prefsResult.error) throw prefsResult.error;
  if (householdResult.error) throw householdResult.error;
  // Préférences absentes = l'utilisateur n'est (plus) membre de ce foyer.
  if (!prefsResult.data || !householdResult.data) return { status: "no-household" };

  return {
    status: "ready",
    userId,
    householdId,
    householdName: householdResult.data.name,
    householdTimezone: householdResult.data.timezone,
    prefs: {
      enabled: prefsResult.data.enabled,
      offsets: prefsResult.data.offsets,
      notifyTime: prefsResult.data.notify_time.slice(0, 5),
    },
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof LoadError) return error.message;
  if (error instanceof Error && error.name === "SupabaseConfigError") {
    return "L'application n'est pas encore reliée à sa base de données.";
  }
  return "Impossible de charger tes réglages de rappel. Vérifie ta connexion et réessaie.";
}

function browserTimezone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    return null;
  }
}

export type NotificationSettingsProps = {
  /** Foyer à régler. Par défaut : `user_state.last_household_id` de l'utilisateur connecté. */
  householdId?: string;
  className?: string;
};

/**
 * Réglages des rappels de péremption, autonome (lit lui-même l'utilisateur et
 * le foyer actif via le client Supabase navigateur) :
 *  - activation / désactivation sur cet appareil (abonnement Web Push) ;
 *  - préférences du foyer actif : rappels on/off, délais J-3…Jour J, heure.
 */
export function NotificationSettings({ householdId, className }: NotificationSettingsProps) {
  const { toast } = useToast();
  const [ctx, setCtx] = useState<ContextState>({ status: "loading" });
  const [device, setDevice] = useState<DevicePushState | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [savingCount, setSavingCount] = useState(0);
  const [timeDraft, setTimeDraft] = useState<string | null>(null);
  const timeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeId = useId();
  const offsetsLabelId = useId();
  const enabledLabelId = useId();

  useEffect(() => {
    let active = true;
    loadContext(householdId)
      .then((next) => {
        if (active) setCtx(next);
      })
      .catch((error: unknown) => {
        if (!active) return;
        console.error("[notifications] chargement des préférences", error);
        setCtx({ status: "error", message: errorMessage(error) });
      });
    getDevicePushState()
      .then((state) => {
        if (active) setDevice(state);
      })
      .catch(() => {
        if (active) {
          setDevice({ support: "unsupported", permission: "unsupported", subscribed: false, configured: false });
        }
      });
    return () => {
      active = false;
    };
  }, [householdId, reloadKey]);

  useEffect(() => {
    return () => {
      if (timeTimer.current) clearTimeout(timeTimer.current);
    };
  }, []);

  const retry = () => {
    setCtx({ status: "loading" });
    setDevice(null);
    setReloadKey((k) => k + 1);
  };

  const refreshDevice = async () => {
    setDevice(await getDevicePushState());
  };

  // --- Préférences (mise à jour optimiste, annulée en cas d'erreur) ----------
  const savePrefs = async (patch: Partial<Preferences>) => {
    if (ctx.status !== "ready") return;
    const previous = ctx.prefs;
    const next = { ...previous, ...patch };
    setCtx({ ...ctx, prefs: next });
    setSavingCount((n) => n + 1);

    const update: Database["public"]["Tables"]["notification_preferences"]["Update"] = {};
    if (patch.enabled !== undefined) update.enabled = patch.enabled;
    if (patch.offsets !== undefined) update.offsets = patch.offsets;
    if (patch.notifyTime !== undefined) update.notify_time = patch.notifyTime;

    const supabase: Client = createClient();
    const { error } = await supabase
      .from("notification_preferences")
      .update(update)
      .eq("household_id", ctx.householdId)
      .eq("user_id", ctx.userId);
    setSavingCount((n) => n - 1);

    if (error) {
      console.error("[notifications] enregistrement des préférences", error);
      setCtx((current) =>
        current.status === "ready"
          ? { ...current, prefs: { ...current.prefs, ...pick(previous, patch) } }
          : current,
      );
      if (patch.notifyTime !== undefined) setTimeDraft(null);
      toast({
        tone: "error",
        message: "Ton réglage n'a pas été enregistré.",
        action: { label: "Réessayer", onAction: () => void savePrefs(patch) },
      });
    }
  };

  const toggleOffset = (value: number) => {
    if (ctx.status !== "ready") return;
    const current = ctx.prefs.offsets;
    const has = current.includes(value);
    if (has && current.length === 1) {
      toast({ message: "Garde au moins un rappel, ou désactive les rappels avec l'interrupteur." });
      return;
    }
    const nextOffsets = (has ? current.filter((o) => o !== value) : [...current, value]).sort((a, b) => b - a);
    void savePrefs({ offsets: nextOffsets });
  };

  const commitTime = (value: string) => {
    if (timeTimer.current) {
      clearTimeout(timeTimer.current);
      timeTimer.current = null;
    }
    if (ctx.status !== "ready" || !TIME_PATTERN.test(value) || value === ctx.prefs.notifyTime) return;
    void savePrefs({ notifyTime: value });
  };

  const onTimeChange = (value: string) => {
    setTimeDraft(value);
    // Certains sélecteurs natifs ne déclenchent pas `blur` : on enregistre après une pause.
    if (timeTimer.current) clearTimeout(timeTimer.current);
    timeTimer.current = setTimeout(() => commitTime(value), 800);
  };

  // --- Appareil ------------------------------------------------------------
  const handleEnableDevice = async () => {
    setDeviceBusy(true);
    try {
      // enablePush() demande la permission en premier : on reste dans le geste du clic.
      await enablePush(createClient());
      if (ctx.status === "ready" && !ctx.prefs.enabled) await savePrefs({ enabled: true });
      toast({ message: "C'est activé ! Tu recevras tes rappels sur cet appareil." });
    } catch (error) {
      const pushError = toPushError(error);
      if (pushError.code !== "permission-dismissed") console.error("[push] activation", error);
      toast({ tone: "error", message: pushError.message, duration: 8000 });
    } finally {
      await refreshDevice().catch(() => undefined);
      setDeviceBusy(false);
    }
  };

  const handleDisableDevice = async () => {
    setDeviceBusy(true);
    try {
      await disablePush(createClient(), { remember: true });
      toast({ message: "Cet appareil ne recevra plus de rappels." });
    } catch (error) {
      console.error("[push] désactivation", error);
      toast({ tone: "error", message: toPushError(error).message });
    } finally {
      await refreshDevice().catch(() => undefined);
      setDeviceBusy(false);
    }
  };

  // --- Rendu ---------------------------------------------------------------
  if (ctx.status === "loading") {
    return (
      <section aria-busy="true" aria-label="Rappels" className={cn("space-y-3", className)}>
        <Skeleton className="h-20 w-full rounded-card" />
        <Skeleton className="h-36 w-full rounded-card" />
      </section>
    );
  }

  if (ctx.status === "error") {
    return (
      <section className={cn("rounded-card border border-line bg-surface p-4", className)}>
        <p role="alert" className="flex items-start gap-2 text-body">
          <CircleAlert aria-hidden="true" size={18} strokeWidth={1.75} className="mt-0.5 shrink-0 text-urgent" />
          {ctx.message}
        </p>
        <Button variant="secondary" className="mt-3" onClick={retry}>
          Réessayer
        </Button>
      </section>
    );
  }

  if (ctx.status === "no-household") {
    return (
      <section className={cn("rounded-card border border-line bg-surface p-4 text-body text-ink-muted", className)}>
        Rejoins ou crée un foyer pour recevoir des rappels sur ses aliments.
      </section>
    );
  }

  const { prefs } = ctx;
  const tz = browserTimezone();
  const showTimezone = tz !== null && tz !== ctx.householdTimezone;
  const timeValue = timeDraft ?? prefs.notifyTime;

  return (
    <div className={cn("space-y-3", className)}>
      <DeviceCard
        device={device}
        busy={deviceBusy}
        onEnable={handleEnableDevice}
        onDisable={handleDisableDevice}
        onRecheck={() => void refreshDevice()}
      />

      <section
        aria-labelledby={enabledLabelId}
        className="divide-y divide-line rounded-card border border-line bg-surface"
      >
        <div className="flex items-center gap-3 py-1.5 pr-2 pl-4">
          <div className="min-w-0 flex-1">
            <p id={enabledLabelId} className="text-item font-medium">
              Rappels pour « {ctx.householdName} »
            </p>
            <p className="text-meta text-ink-muted">S&apos;applique à tous tes appareils.</p>
          </div>
          <Switch
            checked={prefs.enabled}
            onCheckedChange={(checked) => void savePrefs({ enabled: checked })}
            aria-labelledby={enabledLabelId}
          />
        </div>

        <fieldset
          disabled={!prefs.enabled}
          className={cn("space-y-4 px-4 py-4", !prefs.enabled && "opacity-60")}
        >
          <div>
            <p id={offsetsLabelId} className="text-body font-medium">
              Me prévenir
            </p>
            <div role="group" aria-labelledby={offsetsLabelId} className="mt-2 flex flex-wrap gap-2">
              {OFFSET_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  selected={prefs.offsets.includes(option.value)}
                  onClick={() => toggleOffset(option.value)}
                  aria-label={
                    option.value === 0
                      ? "Le jour de la date limite"
                      : `${option.value} jour${option.value > 1 ? "s" : ""} avant`
                  }
                >
                  {option.label}
                </Chip>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor={timeId} className="text-body font-medium">
              Heure du rappel
            </label>
            <div className="mt-2 flex items-center gap-3">
              <input
                id={timeId}
                type="time"
                step={900}
                required
                value={timeValue}
                onChange={(event) => onTimeChange(event.target.value)}
                onBlur={(event) => commitTime(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") commitTime(event.currentTarget.value);
                }}
                className="h-11 rounded-control border border-line bg-surface px-3 text-item tabular text-ink"
              />
              <span className="text-meta text-ink-muted" aria-live="polite">
                {savingCount > 0 ? "Enregistrement…" : null}
              </span>
            </div>
            <p className="mt-2 text-meta text-ink-muted">
              Un seul rappel regroupé, vers cette heure-là
              {showTimezone ? ` (heure du foyer : ${ctx.householdTimezone})` : ""}. Il peut arriver
              avec quelques minutes de retard.
            </p>
          </div>
        </fieldset>
      </section>
    </div>
  );
}

function pick(source: Preferences, keys: Partial<Preferences>): Partial<Preferences> {
  const out: Partial<Preferences> = {};
  if (keys.enabled !== undefined) out.enabled = source.enabled;
  if (keys.offsets !== undefined) out.offsets = source.offsets;
  if (keys.notifyTime !== undefined) out.notifyTime = source.notifyTime;
  return out;
}

// ---------------------------------------------------------------------------

type DeviceCardProps = {
  device: DevicePushState | null;
  busy: boolean;
  onEnable: () => void;
  onDisable: () => void;
  onRecheck: () => void;
};

function DeviceCard({ device, busy, onEnable, onDisable, onRecheck }: DeviceCardProps) {
  if (!device) {
    return <Skeleton className="h-20 w-full rounded-card" />;
  }

  let icon = Smartphone;
  let title: string;
  let description: string;
  let action: ReactNode = null;

  if (device.support === "ios-install-required") {
    title = "Installe d'abord Frigo";
    description =
      "Sur iPhone et iPad, les rappels ne fonctionnent qu'une fois Frigo ajouté à l'écran d'accueil : touche Partager, puis « Sur l'écran d'accueil », et ouvre Frigo depuis l'icône pour activer les rappels.";
  } else if (device.support === "unsupported") {
    icon = BellOff;
    title = "Pas de rappels sur ce navigateur";
    description =
      "Ce navigateur ne permet pas de recevoir des notifications. Essaie avec une version récente de Chrome, Edge, Firefox ou Safari.";
  } else if (!device.configured) {
    icon = BellOff;
    title = "Rappels indisponibles";
    description = "Les notifications ne sont pas encore configurées sur ce serveur.";
  } else if (device.permission === "denied") {
    icon = BellOff;
    title = "Notifications bloquées";
    description = isIOS()
      ? "Tu as refusé les notifications. Pour les réactiver : Réglages de l'iPhone → Notifications → Frigo."
      : "Tu as bloqué les notifications pour Frigo. Réactive-les dans les paramètres du site (icône à gauche de l'adresse, ou Paramètres → Notifications sur Android), puis vérifie à nouveau.";
    action = (
      <Button variant="secondary" onClick={onRecheck}>
        Vérifier à nouveau
      </Button>
    );
  } else if (device.permission === "granted" && device.subscribed) {
    icon = BellRing;
    title = "Activés sur cet appareil";
    description = "Tu recevras un rappel ici quand des aliments arrivent à expiration.";
    action = (
      <Button variant="secondary" onClick={onDisable} loading={busy}>
        Désactiver sur cet appareil
      </Button>
    );
  } else {
    title = "Recevoir les rappels ici";
    description =
      "On te prévient avant que tes aliments n'expirent, même quand l'app est fermée. Ton navigateur va te demander l'autorisation.";
    action = (
      <Button onClick={onEnable} loading={busy}>
        <BellRing aria-hidden="true" size={18} strokeWidth={1.75} />
        Activer sur cet appareil
      </Button>
    );
  }

  const Icon = icon;
  return (
    <section className="rounded-card border border-line bg-surface p-4" aria-live="polite">
      <div className="flex items-start gap-3">
        <Icon aria-hidden="true" size={22} strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink-muted" />
        <div className="min-w-0 flex-1">
          <p className="text-item font-medium">{title}</p>
          <p className="mt-1 text-body text-ink-muted">{description}</p>
          {action ? <div className="mt-3">{action}</div> : null}
        </div>
      </div>
    </section>
  );
}
