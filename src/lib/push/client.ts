/**
 * Abonnement Web Push côté navigateur.
 *
 * Règles :
 *  - `enablePush()` doit être appelé DIRECTEMENT dans un gestionnaire de clic :
 *    la demande de permission est le premier `await` (geste utilisateur exigé
 *    par iOS, et Chrome masque les demandes faites sans geste).
 *  - `syncPushSubscription()` est appelé à chaque ouverture de l'app : il ne
 *    demande jamais la permission, il ré-enregistre l'abonnement existant
 *    (pushsubscriptionchange n'est pas fiable, surtout sur Safari).
 *  - L'enregistrement passe par la RPC `register_push_subscription`, qui
 *    réattribue l'endpoint au compte connecté.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { getPushSupport, isIOS, isStandalone, type PushSupport } from "./platform";
import { ensureServiceWorker, isServiceWorkerSupported } from "./service-worker";

type Client = SupabaseClient<Database>;

export type PushErrorCode =
  | "unsupported"
  | "ios-install-required"
  | "missing-vapid-key"
  | "permission-denied"
  | "permission-dismissed"
  | "not-authenticated"
  | "subscribe-failed"
  | "save-failed"
  | "unsubscribe-failed";

const MESSAGES: Record<PushErrorCode, string> = {
  unsupported: "Ton navigateur ne permet pas de recevoir des notifications.",
  "ios-install-required":
    "Sur iPhone et iPad, ajoute d'abord Frigo à ton écran d'accueil, puis ouvre-le depuis l'icône.",
  "missing-vapid-key":
    "Les notifications ne sont pas encore configurées sur ce serveur (clé VAPID manquante).",
  "permission-denied":
    "Les notifications sont bloquées pour Frigo. Autorise-les dans les réglages de ton navigateur ou de ton téléphone, puis réessaie.",
  "permission-dismissed": "Tu n'as pas autorisé les notifications. Tu peux réessayer quand tu veux.",
  "not-authenticated": "Ta session a expiré. Reconnecte-toi pour activer les rappels.",
  "subscribe-failed": "Impossible d'activer les notifications sur cet appareil. Réessaie dans un instant.",
  "save-failed": "Impossible d'enregistrer cet appareil. Vérifie ta connexion et réessaie.",
  "unsubscribe-failed": "Impossible de désactiver les notifications. Réessaie dans un instant.",
};

export class PushError extends Error {
  readonly code: PushErrorCode;
  constructor(code: PushErrorCode, options?: { cause?: unknown }) {
    super(MESSAGES[code], options);
    this.name = "PushError";
    this.code = code;
  }
}

/** Clé publique VAPID (référence littérale : injectée dans le bundle par Next.js). */
export function getVapidPublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  return key ? key : null;
}

function urlBase64ToUint8Array(base64Url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const view = new Uint8Array(a);
  if (view.length !== b.length) return false;
  return view.every((byte, i) => byte === b[i]);
}

/**
 * Choix explicite « désactivé sur cet appareil ». La permission du navigateur
 * reste accordée après un désabonnement : sans cette trace, la synchronisation
 * à l'ouverture réabonnerait l'appareil.
 */
const OPT_OUT_KEY = "frigo:push-opt-out";

function hasOptedOut(): boolean {
  try {
    return window.localStorage.getItem(OPT_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

function setOptedOut(optedOut: boolean): void {
  try {
    if (optedOut) window.localStorage.setItem(OPT_OUT_KEY, "1");
    else window.localStorage.removeItem(OPT_OUT_KEY);
  } catch {
    // Stockage indisponible (navigation privée) : le choix vaut pour cette session.
  }
}

export type DevicePushState = {
  support: PushSupport;
  /** Permission du navigateur ("default" tant qu'elle n'a pas été demandée). */
  permission: NotificationPermission | "unsupported";
  /** Un abonnement push existe sur cet appareil. */
  subscribed: boolean;
  /** Clé VAPID présente dans la configuration. */
  configured: boolean;
};

/** État courant de l'appareil, sans rien demander à l'utilisateur. */
export async function getDevicePushState(): Promise<DevicePushState> {
  const support = getPushSupport();
  const configured = getVapidPublicKey() !== null;
  if (support !== "supported") {
    return { support, permission: "unsupported", subscribed: false, configured };
  }
  const permission = Notification.permission;
  let subscribed = false;
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    subscribed = Boolean(await registration?.pushManager.getSubscription());
  } catch {
    subscribed = false;
  }
  return { support, permission, subscribed, configured };
}

async function getOrCreateSubscription(
  registration: ServiceWorkerRegistration,
  vapidKey: string,
): Promise<PushSubscription> {
  const applicationServerKey = urlBase64ToUint8Array(vapidKey);
  const existing = await registration.pushManager.getSubscription();
  if (existing) {
    // Clé VAPID changée côté serveur : l'ancien abonnement ne recevra plus rien.
    if (sameKey(existing.options.applicationServerKey, applicationServerKey)) return existing;
    await existing.unsubscribe().catch(() => false);
  }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });
}

async function saveSubscription(supabase: Client, subscription: PushSubscription): Promise<void> {
  const json = subscription.toJSON();
  const endpoint = json.endpoint ?? subscription.endpoint;
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!endpoint || !p256dh || !auth) throw new PushError("subscribe-failed");

  const { error } = await supabase.rpc("register_push_subscription", {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_user_agent: navigator.userAgent.slice(0, 512),
  });
  if (error) {
    throw new PushError(error.code === "28000" ? "not-authenticated" : "save-failed", { cause: error });
  }
}

/**
 * Active les notifications sur cet appareil.
 * À appeler directement dans un onClick (aucun `await` avant).
 */
export async function enablePush(supabase: Client): Promise<void> {
  const support = getPushSupport();
  if (support === "ios-install-required") throw new PushError("ios-install-required");
  if (support !== "supported") throw new PushError("unsupported");
  const vapidKey = getVapidPublicKey();
  if (!vapidKey) throw new PushError("missing-vapid-key");

  // 1er await = la demande de permission, encore dans le geste utilisateur.
  const permission =
    Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission === "denied") throw new PushError("permission-denied");
  if (permission !== "granted") throw new PushError("permission-dismissed");

  let subscription: PushSubscription;
  try {
    const registration = await ensureServiceWorker();
    subscription = await getOrCreateSubscription(registration, vapidKey);
  } catch (cause) {
    throw new PushError("subscribe-failed", { cause });
  }
  await saveSubscription(supabase, subscription);
  setOptedOut(false);
}

/**
 * Re-synchronise l'abonnement à l'ouverture de l'app (silencieux).
 * Ne fait rien si la permission n'est pas accordée, si l'utilisateur a désactivé
 * les rappels sur cet appareil ou si personne n'est connecté.
 * Renvoie true si un abonnement a été enregistré.
 */
export async function syncPushSubscription(supabase: Client): Promise<boolean> {
  if (getPushSupport() !== "supported" || Notification.permission !== "granted") return false;
  if (hasOptedOut()) return false;
  const vapidKey = getVapidPublicKey();
  if (!vapidKey) return false;

  const { data } = await supabase.auth.getSession();
  if (!data.session) return false;

  const registration = await navigator.serviceWorker.getRegistration("/");
  if (!registration) return false;
  // Permission accordée mais abonnement perdu (révocation, nettoyage du navigateur) :
  // on se réabonne ; cela ne déclenche aucune demande à l'utilisateur.
  const subscription = await getOrCreateSubscription(registration, vapidKey);
  await saveSubscription(supabase, subscription);
  return true;
}

/**
 * Désactive les notifications sur cet appareil : désabonnement du navigateur
 * puis suppression de la ligne côté serveur. À appeler aussi à la déconnexion.
 *
 * `remember` : mémorise le choix, pour ne pas réabonner l'appareil à la
 * prochaine ouverture. À ne pas passer à la déconnexion, qui est temporaire.
 */
export async function disablePush(
  supabase: Client,
  { remember = false }: { remember?: boolean } = {},
): Promise<void> {
  if (!isServiceWorkerSupported()) return;
  let subscription: PushSubscription | null = null;
  try {
    const registration = await navigator.serviceWorker.getRegistration("/");
    subscription = (await registration?.pushManager.getSubscription()) ?? null;
  } catch (cause) {
    throw new PushError("unsubscribe-failed", { cause });
  }
  if (!subscription) {
    if (remember) setOptedOut(true);
    return;
  }

  const endpoint = subscription.endpoint;
  const unsubscribed = await subscription.unsubscribe().catch(() => false);
  if (!unsubscribed) throw new PushError("unsubscribe-failed");
  if (remember) setOptedOut(true);

  // Si la suppression échoue, le serveur recevra un 404/410 au prochain envoi
  // et supprimera la ligne lui-même : pas d'erreur bloquante pour l'utilisateur.
  const { error } = await supabase.from("notification_subscriptions").delete().eq("endpoint", endpoint);
  if (error) console.warn("[push] suppression de l'abonnement côté serveur impossible", error);
}

/** Message d'aide adapté à la plateforme quand le push n'est pas disponible. */
export function describeUnsupportedPlatform(): string {
  if (isIOS() && !isStandalone()) return MESSAGES["ios-install-required"];
  return MESSAGES.unsupported;
}

export function toPushError(error: unknown): PushError {
  return error instanceof PushError ? error : new PushError("subscribe-failed", { cause: error });
}
