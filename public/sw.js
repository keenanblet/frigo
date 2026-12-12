/* Frigo — service worker écrit à la main (pas de dépendance, pas de build).
 *
 * Rôles :
 *  1. Cache des assets statiques (versionné) et page /offline de secours pour
 *     les navigations quand le réseau est absent.
 *  2. Notifications push (payload classique ou Declarative Web Push) et clic.
 *
 * Ce qui n'est JAMAIS mis en cache : les pages HTML (contenu propre à
 * l'utilisateur), les réponses RSC, /api, /auth et tout ce qui n'est pas de
 * la même origine (Supabase, polices externes, push services...).
 *
 * Mise à jour : incrémenter CACHE_VERSION à chaque changement de stratégie.
 * Le nouveau SW attend (waiting) ; l'app propose « Mettre à jour » et envoie
 * { type: "SKIP_WAITING" }.
 */

const CACHE_VERSION = "v1";
const CACHE_PREFIX = "frigo-";
const STATIC_CACHE = `${CACHE_PREFIX}static-${CACHE_VERSION}`;
const OFFLINE_CACHE = `${CACHE_PREFIX}offline-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline";
const STATIC_CACHE_MAX_ENTRIES = 150;

// `/sw.js?cache=off` (enregistré ainsi en développement) : aucun cache d'assets,
// car les chunks de dev ne sont pas versionnés par hash.
const CACHE_DISABLED = new URL(self.location.href).searchParams.get("cache") === "off";

const PRECACHE_URLS = [
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon.svg",
  "/icons/apple-touch-icon.png",
  "/manifest.webmanifest",
];

const DEFAULT_NOTIFICATION_URL = "/frigo";

// ---------------------------------------------------------------------------
// Cycle de vie
// ---------------------------------------------------------------------------

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      // La page hors ligne est indispensable : si elle échoue, l'installation échoue
      // (le navigateur réessaiera plus tard).
      const offline = await caches.open(OFFLINE_CACHE);
      await offline.add(new Request(OFFLINE_URL, { cache: "reload" }));

      if (CACHE_DISABLED) return;
      // Le reste est un bonus : une icône manquante ne doit pas bloquer l'installation.
      const statics = await caches.open(STATIC_CACHE);
      await Promise.all(
        PRECACHE_URLS.map((url) =>
          statics.add(new Request(url, { cache: "reload" })).catch(() => undefined),
        ),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, OFFLINE_CACHE]);
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && !keep.has(name))
          .map((name) => caches.delete(name)),
      );
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable().catch(() => undefined);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

// ---------------------------------------------------------------------------
// Fetch
// ---------------------------------------------------------------------------

/** Assets dont l'URL contient un hash (immuables) : cache d'abord. */
function isImmutableAsset(url) {
  return url.pathname.startsWith("/_next/static/");
}

/** Petits assets publics non hashés : on sert le cache puis on rafraîchit. */
function isPublicAsset(url) {
  return (
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    /\.(?:png|svg|ico|webp|jpg|jpeg|woff2?)$/.test(url.pathname)
  );
}

function isExcluded(url, request) {
  return (
    url.pathname === "/sw.js" ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/") ||
    url.searchParams.has("_rsc") ||
    request.headers.get("RSC") === "1" ||
    request.headers.has("Next-Router-State-Tree")
  );
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
}

async function putInCache(request, response) {
  if (!response || !response.ok || response.type !== "basic") return;
  const cache = await caches.open(STATIC_CACHE);
  await cache.put(request, response);
  await trimCache(STATIC_CACHE, STATIC_CACHE_MAX_ENTRIES);
}

async function cacheFirst(event) {
  const cached = await caches.match(event.request, { cacheName: STATIC_CACHE });
  if (cached) return cached;
  const response = await fetch(event.request);
  event.waitUntil(putInCache(event.request, response.clone()));
  return response;
}

async function staleWhileRevalidate(event) {
  const cached = await caches.match(event.request, { cacheName: STATIC_CACHE });
  const network = fetch(event.request).then((response) => {
    event.waitUntil(putInCache(event.request, response.clone()));
    return response;
  });
  if (cached) {
    // Rafraîchit en arrière-plan sans bloquer ni faire échouer la réponse.
    event.waitUntil(network.catch(() => undefined));
    return cached;
  }
  return network;
}

async function networkFirstNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const offline = await caches.match(OFFLINE_URL, { cacheName: OFFLINE_CACHE });
    return (
      offline ||
      new Response("Tu es hors ligne.", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      })
    );
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // Supabase, push services, CDN... : jamais interceptés.
  if (url.origin !== self.location.origin) return;
  if (isExcluded(url, request)) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirstNavigation(event));
    return;
  }

  if (CACHE_DISABLED) return;

  if (isImmutableAsset(url)) {
    event.respondWith(cacheFirst(event));
  } else if (isPublicAsset(url)) {
    event.respondWith(staleWhileRevalidate(event));
  }
});

// ---------------------------------------------------------------------------
// Push
// ---------------------------------------------------------------------------

/**
 * Accepte deux formats :
 *  - Declarative Web Push (Safari 18.4+) : { web_push: 8030, notification: { title, body, navigate, tag, ... } }
 *  - Classique : { title, body, url, tag }
 * Toujours afficher une notification visible (exigence iOS / Chrome).
 */
function parsePushPayload(event) {
  const fallback = {
    title: "Frigo",
    body: "Des aliments arrivent bientôt à expiration.",
    url: DEFAULT_NOTIFICATION_URL,
    tag: "frigo",
  };
  if (!event.data) return fallback;

  let data;
  try {
    data = event.data.json();
  } catch {
    const text = event.data.text();
    return { ...fallback, body: text || fallback.body };
  }
  if (!data || typeof data !== "object") return fallback;

  const n = data.notification && typeof data.notification === "object" ? data.notification : data;
  return {
    title: typeof n.title === "string" && n.title ? n.title : fallback.title,
    body: typeof n.body === "string" ? n.body : fallback.body,
    url:
      (typeof n.navigate === "string" && n.navigate) ||
      (typeof n.url === "string" && n.url) ||
      (n.data && typeof n.data.url === "string" && n.data.url) ||
      fallback.url,
    tag: typeof n.tag === "string" && n.tag ? n.tag : fallback.tag,
    badgeCount: typeof n.app_badge === "number" ? n.app_badge : undefined,
  };
}

self.addEventListener("push", (event) => {
  const payload = parsePushPayload(event);
  event.waitUntil(
    (async () => {
      await self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: "/icons/icon-192.png",
        badge: "/icons/icon-192.png",
        tag: payload.tag,
        renotify: false,
        lang: "fr",
        data: { url: payload.url },
      });
      if (typeof payload.badgeCount === "number" && "setAppBadge" in self.navigator) {
        await self.navigator.setAppBadge(payload.badgeCount).catch(() => undefined);
      }
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || DEFAULT_NOTIFICATION_URL;

  let target;
  try {
    target = new URL(rawUrl, self.location.origin);
  } catch {
    target = new URL(DEFAULT_NOTIFICATION_URL, self.location.origin);
  }
  // On n'ouvre jamais d'URL externe depuis une notification.
  if (target.origin !== self.location.origin) {
    target = new URL(DEFAULT_NOTIFICATION_URL, self.location.origin);
  }

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const sameOrigin = windows.filter((client) => new URL(client.url).origin === self.location.origin);
      const exact = sameOrigin.find((client) => client.url === target.href);
      const client = exact || sameOrigin[0];

      if (exact) {
        await exact.focus().catch(() => undefined);
        return;
      }
      if (client && "navigate" in client) {
        try {
          const focused = (await client.focus().catch(() => null)) || client;
          await focused.navigate(target.href);
          return;
        } catch {
          // Client non contrôlé par ce SW : on ouvre une nouvelle fenêtre.
        }
      }
      await self.clients.openWindow(target.href);
    })(),
  );
});

// Abonnement renouvelé par le navigateur (Chrome, Firefox ; pas Safari) :
// on se réabonne avec les mêmes options puis on prévient les pages ouvertes,
// qui enregistrent le nouvel abonnement côté serveur (session requise).
self.addEventListener("pushsubscriptionchange", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const options = event.oldSubscription && event.oldSubscription.options;
        if (!event.newSubscription && options && options.applicationServerKey) {
          await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: options.applicationServerKey,
          });
        }
      } catch {
        // La page re-synchronisera à la prochaine ouverture.
      }
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      windows.forEach((client) => client.postMessage({ type: "PUSH_SUBSCRIPTION_CHANGED" }));
    })(),
  );
});
