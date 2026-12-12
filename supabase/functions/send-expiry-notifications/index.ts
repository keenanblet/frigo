// Edge Function (Deno) : envoi des rappels de péremption par Web Push.
//
// Appelée toutes les 15 min par pg_cron + pg_net (migration
// 20261212000100_notifications_cron.sql), avec le header `x-cron-secret`.
//
//  1. vérifie le secret (comparaison en temps constant) ;
//  2. réserve les digests dus via `claim_due_notifications()` (service_role) :
//     au plus un par utilisateur, foyer et jour local, déjà passé en `pending`,
//     deux exécutions concurrentes ne peuvent donc pas doubler un envoi ;
//  3. envoie chaque digest à tous les appareils de l'utilisateur ;
//  4. enregistre le résultat via `finish_notification_digests()` : `sent` si au
//     moins un appareil a reçu, sinon `failed`. Un échec transitoire (5xx, 429,
//     délai dépassé) est repris aux passages suivants du même jour, 2 fois max ;
//  5. supprime les abonnements expirés (404/410) et compte les échecs.
//
// Lib Web Push : @negrel/webpush (JSR, WebCrypto natif Deno, chiffrement
// RFC 8291 `aes128gcm`). Voir README > Notifications pour le choix.
//
// Secrets (supabase secrets set ...) :
//   CRON_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, APP_URL (optionnel)
// SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont injectées par Supabase.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import {
  ApplicationServer,
  importVapidKeys,
  PushMessageError,
  Urgency,
} from "@negrel/webpush";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Ligne renvoyée par public.claim_due_notifications(p_now, p_limit) : un digest. */
type ClaimedDigest = {
  digest_id: string;
  user_id: string;
  household_id: string;
  household_name: string;
  /** Nombre de foyers de l'utilisateur : au-delà de 1, le titre précise lequel. */
  household_count: number;
  local_date: string; // YYYY-MM-DD, jour local du foyer
  attempt: number; // 1 à MAX_ATTEMPTS
  foods: Array<{ name: string; expiry_date: string; offset_days: number }>; // offset 0 = jour J
};

/** Élément attendu par public.finish_notification_digests(p_results). */
type DigestResult = { digest_id: string; sent: boolean; retryable: boolean; error: string | null };

type SubscriptionRow = {
  id: string;
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  failure_count: number;
};

type SendOutcome =
  | { kind: "sent" }
  | { kind: "gone"; status: number }
  /** `cause` est lisible par l'utilisateur (notification_digests.error) ; `detail` reste dans les journaux. */
  | { kind: "failed"; status: number | null; cause: string; detail: string; transient: boolean };

type PushPayload = {
  web_push?: 8030;
  notification: {
    title: string;
    body: string;
    navigate: string;
    tag: string;
    lang: string;
    dir: "ltr";
    silent: boolean;
  };
};

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

/** Digests réservés par lot : borne la perte si la fonction est interrompue. */
const CLAIM_LIMIT = 100;
/** Au-delà, on ne réserve plus de lot : le passage suivant prend le relais. */
const CLAIM_BUDGET_MS = 45_000;
/** 1 envoi + 2 nouvelles tentatives (même valeur dans claim_due_notifications). */
const MAX_ATTEMPTS = 3;
const SEND_CONCURRENCY = 10;
const PUSH_TIMEOUT_MS = 10_000;
/** Rappel du jour : inutile de le livrer après 12 h. */
const PUSH_TTL_SECONDS = 12 * 60 * 60;
const NOTIFICATION_PATH = "/frigo";
const MAX_NAMES_IN_BODY = 3;

/** Même liste que la contrainte notification_subscriptions_endpoint_host (migration 500). */
const ALLOWED_PUSH_HOSTS =
  /^https:\/\/(fcm\.googleapis\.com|([a-z0-9-]+\.)*push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)\//;

function requireEnv(name: string): string {
  const value = Deno.env.get(name)?.trim();
  if (!value) throw new Error(`Variable d'environnement manquante : ${name}`);
  return value;
}

function base64UrlToBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(padded);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let raw = "";
  for (const byte of bytes) raw += String.fromCharCode(byte);
  return btoa(raw).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Importe la paire VAPID générée par `npx web-push generate-vapid-keys`
 * (base64url : clé publique = 0x04 || x || y sur 65 octets, clé privée = d
 * sur 32 octets) en CryptoKeyPair ECDSA P-256 via des JWK.
 */
async function loadVapidKeys(): Promise<CryptoKeyPair> {
  const publicKey = base64UrlToBytes(requireEnv("VAPID_PUBLIC_KEY"));
  const privateKey = base64UrlToBytes(requireEnv("VAPID_PRIVATE_KEY"));
  if (publicKey.length !== 65 || publicKey[0] !== 0x04) {
    throw new Error("VAPID_PUBLIC_KEY invalide (attendu : point P-256 non compressé, 65 octets).");
  }
  if (privateKey.length !== 32) {
    throw new Error("VAPID_PRIVATE_KEY invalide (attendu : 32 octets en base64url).");
  }
  const publicJwk: JsonWebKey = {
    kty: "EC",
    crv: "P-256",
    x: bytesToBase64Url(publicKey.slice(1, 33)),
    y: bytesToBase64Url(publicKey.slice(33, 65)),
    ext: true,
  };
  const privateJwk: JsonWebKey = { ...publicJwk, d: bytesToBase64Url(privateKey) };
  return importVapidKeys({ publicKey: publicJwk, privateKey: privateJwk }, { extractable: false });
}

// ---------------------------------------------------------------------------
// Sécurité : comparaison en temps constant
// ---------------------------------------------------------------------------

/**
 * Compare deux secrets sans fuite par le temps de réponse : on compare les
 * empreintes SHA-256 (longueur fixe, donc pas de fuite sur la longueur) octet
 * par octet sans sortie anticipée.
 */
async function timingSafeEqual(received: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(received)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const left = new Uint8Array(a);
  const right = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i] ^ right[i];
  return diff === 0;
}

// ---------------------------------------------------------------------------
// Rédaction des notifications
// ---------------------------------------------------------------------------

function whenLabel(offsetDays: number): string {
  if (offsetDays <= 0) return "aujourd'hui";
  if (offsetDays === 1) return "demain";
  return `dans ${offsetDays} jours`;
}

function capitalize(value: string): string {
  return value.charAt(0).toLocaleUpperCase("fr-FR") + value.slice(1);
}

function lowerFirst(value: string): string {
  // Ne touche pas aux sigles (« BN », « IGP ») : seulement si la 2e lettre est en minuscule.
  if (value.length > 1 && value.charAt(1) === value.charAt(1).toLocaleUpperCase("fr-FR")) return value;
  return value.charAt(0).toLocaleLowerCase("fr-FR") + value.slice(1);
}

/** « lardons, crème et yaourt » */
function joinFrench(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

/** Un nom terminé par s ou x est très probablement au pluriel (« lardons », « œufs »). */
function looksPlural(name: string): boolean {
  return /[sx]$/i.test(name.trim());
}

type FoodItem = { name: string; offsetDays: number };

export function buildNotification(foods: FoodItem[]): { title: string; body: string } {
  const sorted = [...foods].sort(
    (a, b) => a.offsetDays - b.offsetDays || a.name.localeCompare(b.name, "fr"),
  );
  const soonest = sorted[0].offsetDays;
  const allSameDay = sorted.every((f) => f.offsetDays === soonest);

  if (sorted.length === 1) {
    const food = sorted[0];
    const name = food.name.trim();
    const when = whenLabel(food.offsetDays);
    return {
      title: soonest <= 0 ? "À consommer aujourd'hui" : "Bientôt à expiration",
      body: looksPlural(name)
        ? `Tes ${lowerFirst(name)} arrivent à expiration ${when}.`
        : `${capitalize(name)} arrive à expiration ${when}.`,
    };
  }

  const count = sorted.length;
  const shown = sorted.slice(0, MAX_NAMES_IN_BODY).map((f, index) => {
    const name = index === 0 ? capitalize(f.name.trim()) : lowerFirst(f.name.trim());
    return allSameDay ? name : `${name} (${whenLabel(f.offsetDays)})`;
  });
  const rest = count - shown.length;
  const list = rest > 0 ? `${shown.join(", ")} et ${rest} autre${rest > 1 ? "s" : ""}` : joinFrench(shown);

  return {
    title:
      allSameDay && soonest <= 0
        ? `${count} aliments à consommer aujourd'hui`
        : `${count} aliments à consommer bientôt`,
    body: allSameDay ? `${list} : à consommer ${whenLabel(soonest)}.` : `${list}.`,
  };
}

function buildPayload(digest: ClaimedDigest, appUrl: string | null): PushPayload {
  const { title, body } = buildNotification(
    digest.foods.map((f) => ({ name: f.name, offsetDays: f.offset_days })),
  );
  const notification = {
    title: digest.household_count > 1 ? `${title} · ${digest.household_name}` : title,
    body,
    // Declarative Web Push exige une URL absolue ; notre SW accepte aussi un chemin.
    navigate: appUrl ? new URL(NOTIFICATION_PATH, appUrl).href : NOTIFICATION_PATH,
    // Même tag pour le foyer et la journée : si un envoi en « délai dépassé » était
    // en fait arrivé, la nouvelle tentative le remplace au lieu de s'y ajouter.
    tag: `frigo-expiry-${digest.household_id}-${digest.local_date}`,
    lang: "fr-FR",
    dir: "ltr" as const,
    silent: false,
  };
  // Format Declarative Web Push (Safari 18.4+) seulement avec une URL absolue ;
  // les autres navigateurs livrent le même JSON au service worker.
  return appUrl ? { web_push: 8030, notification } : { notification };
}

// ---------------------------------------------------------------------------
// Envoi
// ---------------------------------------------------------------------------

class PushTimeoutError extends Error {}

/** Échec qui peut se résoudre seul : mérite une nouvelle tentative. */
function isTransientStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new PushTimeoutError(`délai dépassé (${ms} ms)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function sendOne(
  subscription: SubscriptionRow,
  payload: PushPayload,
  topic: string,
  vapidKeys: CryptoKeyPair,
  subject: string,
): Promise<SendOutcome> {
  if (!ALLOWED_PUSH_HOSTS.test(subscription.endpoint)) {
    return { kind: "failed", status: null, cause: "service push non autorisé", detail: "", transient: false };
  }
  try {
    // Un ApplicationServer par message : nouvelle paire ECDH éphémère à chaque
    // envoi (la lib la génère dans `new`), comme le recommande la RFC 8291.
    const server = await ApplicationServer.new({ contactInformation: subject, vapidKeys });
    const subscriber = server.subscribe({
      endpoint: subscription.endpoint,
      keys: { p256dh: subscription.p256dh, auth: subscription.auth },
    });
    await withTimeout(
      subscriber.pushTextMessage(JSON.stringify(payload), {
        ttl: PUSH_TTL_SECONDS,
        urgency: Urgency.High,
        topic,
      }),
      PUSH_TIMEOUT_MS,
    );
    return { kind: "sent" };
  } catch (error) {
    if (error instanceof PushMessageError) {
      const { status } = error.response;
      const detail = (await error.response.text().catch(() => "")).slice(0, 200);
      if (status === 404 || status === 410) return { kind: "gone", status };
      return { kind: "failed", status, cause: `HTTP ${status}`, detail, transient: isTransientStatus(status) };
    }
    const cause =
      error instanceof PushTimeoutError
        ? "délai dépassé"
        : error instanceof TypeError
          ? "erreur réseau"
          : "envoi impossible";
    return {
      kind: "failed",
      status: null,
      cause,
      detail: error instanceof Error ? error.message : String(error),
      // TypeError : échec réseau de fetch (DNS, connexion coupée...).
      transient: error instanceof PushTimeoutError || error instanceof TypeError,
    };
  }
}

function describeOutcome(outcome: SendOutcome): string {
  switch (outcome.kind) {
    case "sent":
      return "envoyé";
    case "gone":
      return `abonnement expiré (HTTP ${outcome.status})`;
    case "failed":
      return outcome.cause;
  }
}

/** Exécute `task` sur chaque élément avec au plus `limit` tâches simultanées. */
async function mapWithConcurrency<T, R>(items: T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

// ---------------------------------------------------------------------------
// Persistance des résultats
// ---------------------------------------------------------------------------

async function finishDigests(supabase: SupabaseClient, results: DigestResult[]): Promise<void> {
  const { error } = await supabase.rpc("finish_notification_digests", { p_results: results });
  // Les digests restent alors `pending` : jamais renvoyés, clos par le nettoyage quotidien.
  if (error) console.error("[send-expiry] finish_notification_digests", error);
}

async function recordSubscriptionResults(
  supabase: SupabaseClient,
  results: Array<{ subscription: SubscriptionRow; outcome: SendOutcome; willRetry: boolean }>,
): Promise<{ removed: number }> {
  // Un appareil peut recevoir plusieurs digests (un par foyer) : un seul bilan par appareil.
  const idsOf = (kind: SendOutcome["kind"]) =>
    new Set(results.filter((r) => r.outcome.kind === kind).map((r) => r.subscription.id));
  const gone = idsOf("gone");
  const sent = idsOf("sent");
  const goneIds = [...gone];
  const subscriptions = [...new Map(results.map((r) => [r.subscription.id, r.subscription])).values()];
  const recoveredIds = subscriptions.filter((s) => sent.has(s.id) && s.failure_count > 0).map((s) => s.id);
  // Un échec qui sera retenté ne compte pas encore : une panne passagère du
  // service de push ne doit pas faire supprimer l'appareil (seuil : 5 échecs).
  const counted = new Set(
    results.filter((r) => r.outcome.kind === "failed" && !r.willRetry).map((r) => r.subscription.id),
  );
  const failed = subscriptions.filter((s) => counted.has(s.id) && !sent.has(s.id) && !gone.has(s.id));

  const tasks: Array<PromiseLike<unknown>> = [];
  if (goneIds.length > 0) {
    tasks.push(
      supabase.from("notification_subscriptions").delete().in("id", goneIds).then(({ error }) => {
        if (error) console.error("[send-expiry] suppression abonnements expirés", error);
      }),
    );
  }
  if (recoveredIds.length > 0) {
    tasks.push(
      supabase.from("notification_subscriptions").update({ failure_count: 0 }).in("id", recoveredIds).then(({ error }) => {
        if (error) console.error("[send-expiry] remise à zéro failure_count", error);
      }),
    );
  }
  for (const subscription of failed) {
    tasks.push(
      supabase
        .from("notification_subscriptions")
        .update({ failure_count: subscription.failure_count + 1 })
        .eq("id", subscription.id)
        .then(({ error }) => {
          if (error) console.error("[send-expiry] incrément failure_count", error);
        }),
    );
  }
  await Promise.all(tasks);
  return { removed: goneIds.length };
}

// ---------------------------------------------------------------------------
// Handler
// ---------------------------------------------------------------------------

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

type Summary = { claimed: number; delivered: number; sent: number; failed: number; removed: number };

type PushConfig = { vapidKeys: CryptoKeyPair; subject: string; appUrl: string | null };

async function processDigests(
  supabase: SupabaseClient,
  digests: ClaimedDigest[],
  { vapidKeys, subject, appUrl }: PushConfig,
): Promise<Summary> {
  const { data: subsData, error: subsError } = await supabase
    .from("notification_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth, failure_count")
    .in("user_id", [...new Set(digests.map((d) => d.user_id))]);
  if (subsError) {
    // Rien n'a été envoyé : nouvelle tentative possible sans risque de doublon.
    await finishDigests(
      supabase,
      digests.map((d) => ({
        digest_id: d.digest_id,
        sent: false,
        retryable: true,
        error: "lecture des abonnements impossible",
      })),
    );
    throw new Error(`notification_subscriptions : ${subsError.message}`);
  }
  const subsByUser = new Map<string, SubscriptionRow[]>();
  for (const sub of (subsData ?? []) as SubscriptionRow[]) {
    const list = subsByUser.get(sub.user_id);
    if (list) list.push(sub);
    else subsByUser.set(sub.user_id, [sub]);
  }

  // Une tâche par couple (digest, appareil).
  const jobs = digests.flatMap((digest) => {
    const payload = buildPayload(digest, appUrl);
    // Topic Web Push (32 caractères max) : un par foyer, sinon le digest d'un
    // foyer remplacerait celui d'un autre tant que l'appareil est hors ligne.
    const topic = digest.household_id.replaceAll("-", "");
    return (subsByUser.get(digest.user_id) ?? []).map((subscription) => ({ digest, subscription, payload, topic }));
  });
  const outcomes = await mapWithConcurrency(jobs, SEND_CONCURRENCY, async (job) => ({
    digest: job.digest,
    subscription: job.subscription,
    outcome: await sendOne(job.subscription, job.payload, job.topic, vapidKeys, subject),
  }));

  // Statut par digest : `sent` dès qu'un appareil a reçu (donc jamais retenté),
  // sinon retenté si au moins un échec est transitoire.
  const results = digests.map((digest): DigestResult => {
    const own = outcomes.filter((o) => o.digest === digest).map((o) => o.outcome);
    if (own.length === 0) {
      return { digest_id: digest.digest_id, sent: false, retryable: false, error: "aucun appareil abonné" };
    }
    if (own.some((o) => o.kind === "sent")) {
      return { digest_id: digest.digest_id, sent: true, retryable: false, error: null };
    }
    return {
      digest_id: digest.digest_id,
      sent: false,
      retryable: digest.attempt < MAX_ATTEMPTS && own.some((o) => o.kind === "failed" && o.transient),
      error: own.map(describeOutcome).join(" ; ").slice(0, 500),
    };
  });
  await finishDigests(supabase, results);

  const retryIds = new Set(results.filter((r) => r.retryable).map((r) => r.digest_id));
  const { removed } = await recordSubscriptionResults(
    supabase,
    outcomes.map(({ digest, subscription, outcome }) => ({
      subscription,
      outcome,
      willRetry: outcome.kind === "failed" && outcome.transient && retryIds.has(digest.digest_id),
    })),
  );

  let failed = 0;
  for (const { digest, subscription, outcome } of outcomes) {
    if (outcome.kind !== "failed") continue;
    failed++;
    console.warn("[send-expiry] échec d'envoi", {
      subscription: subscription.id,
      attempt: digest.attempt,
      status: outcome.status,
      detail: outcome.detail,
    });
  }

  return {
    claimed: digests.length,
    delivered: results.filter((r) => r.sent).length,
    sent: outcomes.filter((o) => o.outcome.kind === "sent").length,
    failed,
    removed,
  };
}

async function run(supabase: SupabaseClient): Promise<Summary> {
  // Configuration vérifiée avant toute réservation.
  const config: PushConfig = {
    vapidKeys: await loadVapidKeys(),
    subject: requireEnv("VAPID_SUBJECT"),
    appUrl: Deno.env.get("APP_URL")?.trim() || null,
  };
  const startedAt = Date.now();
  const total: Summary = { claimed: 0, delivered: 0, sent: 0, failed: 0, removed: 0 };

  while (true) {
    const { data, error } = await supabase.rpc("claim_due_notifications", {
      p_now: new Date().toISOString(),
      p_limit: CLAIM_LIMIT,
    });
    if (error) throw new Error(`claim_due_notifications : ${error.message}`);
    const digests = (data ?? []) as ClaimedDigest[];
    if (digests.length > 0) {
      const batch = await processDigests(supabase, digests, config);
      for (const key of Object.keys(total) as Array<keyof Summary>) total[key] += batch[key];
    }
    if (digests.length < CLAIM_LIMIT || Date.now() - startedAt > CLAIM_BUDGET_MS) return total;
  }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const expectedSecret = Deno.env.get("CRON_SECRET")?.trim();
  if (!expectedSecret) {
    console.error("[send-expiry] CRON_SECRET n'est pas défini");
    return json({ error: "server_misconfigured" }, 500);
  }
  const receivedSecret = req.headers.get("x-cron-secret") ?? "";
  if (!(await timingSafeEqual(receivedSecret, expectedSecret))) {
    return json({ error: "unauthorized" }, 401);
  }

  try {
    const supabase = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const summary = await run(supabase);
    console.log("[send-expiry] terminé", summary);
    return json(summary);
  } catch (error) {
    console.error("[send-expiry] erreur", error);
    return json({ error: error instanceof Error ? error.message : "unknown_error" }, 500);
  }
});
