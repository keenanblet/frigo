# 03 — Notifications de péremption (Web Push)

> Objectif : prévenir l'utilisateur à J-3 / J-2 / J-1 / J (« Attention, tes lardons arrivent bientôt à expiration ! ») **même quand l'app est fermée**, avec des réglages par utilisateur (on/off, délais, heure de réception dans son fuseau).
> Stack : PWA Next.js (Vercel) + Supabase (Postgres, Auth, Edge Functions).
> Recherche à jour au 2026-12-12. Sources en fin de document.

---

## TL;DR — décision

| Sujet | Choix retenu |
|---|---|
| Déclencheur | **Supabase `pg_cron` toutes les 15 min** → `pg_net` → **Edge Function `send-expiry-notifications`** |
| Envoi | Web Push standard (VAPID, RFC 8030/8291/8292) depuis l'Edge Function avec **`@pushforge/builder`** (WebCrypto + `fetch`, compatible Deno). Repli : `npm:web-push` dans une route Next.js (runtime Node). |
| Planification par utilisateur | Le job tourne toutes les 15 min et sélectionne les utilisateurs dont **l'heure locale ≥ heure choisie** et **pas encore notifiés aujourd'hui (date locale)** → rattrapage automatique si un run saute. |
| Anti-spam | **1 notification max par utilisateur et par jour**, regroupant tous les aliments concernés. |
| Idempotence | `notification_digests UNIQUE(user_id, local_date)` (verrou) + `notification_logs UNIQUE(user_id, item_id, days_before)`. |
| Pas retenu | Vercel Cron (plan Hobby : 1 exécution/jour, précision ±59 min), Periodic Background Sync (non fiable, absent d'iOS/Firefox). |

---

## 1. Contraintes réelles des PWA

### 1.1 Pas d'arrière-plan fiable côté client
- Une PWA ne peut pas « se réveiller » d'elle-même pour vérifier les dates. Le service worker est tué par le navigateur dès qu'il est inactif.
- **Periodic Background Sync** n'existe que sur Chromium (Chrome/Edge Android & desktop), uniquement pour une PWA installée, avec une fréquence décidée par le navigateur (score d'engagement, au mieux ~1 fois/jour, jamais sur batterie faible / réseau limité). **Absent de Safari/iOS et Firefox.** Inutilisable pour une alerte à heure fixe.
- **Notification Triggers** (notifications programmées localement) : expérimentation Chrome abandonnée.
- ⇒ **La seule voie fiable est l'envoi côté serveur via Web Push** : le serveur pousse un message chiffré au service de push du navigateur (FCM pour Chrome, Mozilla autopush, Apple APNs pour Safari), qui réveille le service worker, lequel affiche la notification.

### 1.2 Support du Web Push (fin 2026)
| Plateforme | Support | Conditions |
|---|---|---|
| **Android** (Chrome, Edge, Samsung Internet, Firefox) | Oui | Fonctionne même **sans installer** la PWA (onglet navigateur). Android 13+ : permission système `POST_NOTIFICATIONS` déclenchée par la demande du navigateur. |
| **iOS / iPadOS ≥ 16.4** | Oui | **Uniquement si la PWA est ajoutée à l'écran d'accueil** (Safari → Partager → « Sur l'écran d'accueil »). Jamais dans un onglet Safari. `Notification.requestPermission()` **doit être appelé dans un geste utilisateur** (tap sur un bouton) sinon refus silencieux. Manifeste avec `"display": "standalone"` requis. Depuis iOS 26, l'ajout à l'écran d'accueil ouvre par défaut « en tant qu'app web ». Les autres navigateurs iOS (Chrome, Edge… = WebKit) peuvent aussi ajouter à l'écran d'accueil depuis iOS 16.4. |
| **iOS/iPadOS ≥ 18.4, macOS Safari ≥ 18.5** | **Declarative Web Push** | Le payload JSON contient directement la notification (`title`, `body`, `navigate`) : affichée par le système **même si le service worker ne s'exécute pas** (plus robuste, pas de pénalité si le SW échoue). Rétro‑compatible : les navigateurs qui ne le supportent pas livrent le même JSON au SW classique. Optionnel pour nous (voir §5.1). |
| **Desktop** (Chrome, Edge, Firefox, Safari ≥ 16 macOS) | Oui | Navigateur ouvert ou en tâche de fond selon l'OS. |

### 1.3 Limites à gérer
- **Subscriptions qui expirent / sont révoquées** : désinstallation de la PWA, effacement des données, révocation de permission, rotation côté FCM/APNs. Le push service répond alors **`404 Not Found` ou `410 Gone`** ⇒ **supprimer la ligne immédiatement**.
- `pushsubscriptionchange` (renouvellement automatique) : mal supporté (pas sur Safari). ⇒ **re-synchroniser la subscription à chaque ouverture de l'app** (`registration.pushManager.getSubscription()` → upsert si différente).
- **Quotas / débit** : `429 Too Many Requests` (respecter `Retry-After`), payload max **~4 Ko**, `413` si trop gros. TTL : si l'appareil est hors-ligne, le message est conservé jusqu'au TTL puis jeté → TTL ≈ 12 h pour une alerte du jour.
- **iOS** : Apple exige que chaque push affiche une notification visible (pas de push silencieux), sinon la subscription peut être révoquée. ⇒ toujours `showNotification()` dans le SW (ou Declarative Web Push).
- **Économie d'énergie / Doze (Android), Low Power Mode / Focus (iOS)** : la livraison peut être retardée de plusieurs minutes. `Urgency: high` aide sur Android (FCM priorité haute) mais n'est pas garanti. On ne promet donc pas « 9h00 pile » mais « vers 9h ».
- **Chrome Android** peut auto-révoquer la permission des sites peu visités (« abusive / unused site permissions »). Encore une raison de re-synchroniser.
- Un utilisateur = **plusieurs subscriptions** (téléphone + PC) : envoyer à toutes.

---

## 2. Comparatif des options de planification

| Critère | (a) **Supabase pg_cron + pg_net → Edge Function** | (b) **Vercel Cron → route Next.js** | (c1) Cron externe (cron-job.org, Upstash QStash, GitHub Actions) → route | (c2) pg_cron + pg_net → route Next.js (Node) |
|---|---|---|---|---|
| Coût | Gratuit (inclus plan Free : pg_cron/pg_net dispo, Edge Functions 500 k invocations/mois ; ~2 900 invocations/mois à 15 min) | Gratuit en Hobby | Gratuit (quotas) | Gratuit |
| Fréquence possible | Jusqu'à la minute (voire secondes) | **Hobby : 1 fois/jour max**, précision **±59 min** (exécution n'importe quand dans l'heure). 15 min/minute ⇒ plan **Pro**. (Une fonctionnalité « Schedules » en bêta évoque 15 min sur Hobby — non GA, ne pas s'y fier.) | Minute (cron-job.org, QStash) ; GitHub Actions : retards fréquents de 5–30 min, désactivé après 60 j sans activité du dépôt | Minute |
| Heure par utilisateur | ✅ | ❌ (1 run/jour à heure approximative) | ✅ | ✅ |
| Proximité des données | Excellente (tout dans Supabase) | Requêtes via service role | idem (b) | Bonne |
| Fiabilité | Bonne ; observabilité via `cron.job_run_details` et `net._http_response` | Bonne mais inadaptée | Dépend d'un tiers de plus | Bonne |
| Librairie push | Runtime Deno → lib WebCrypto conseillée | Node → `web-push` natif | Node | Node → `web-push` natif |

**Recommandation : (a).** Raisons :
1. C'est la seule option gratuite qui permet un pas de 15 min **sans service tiers** ; Vercel Hobby est éliminé (1 run/jour ±59 min ne permet pas de respecter l'heure choisie par chaque utilisateur).
2. Toute la logique (requête SQL, idempotence, logs) vit à côté des données ; un seul secret à protéger.
3. Observabilité native (`cron.job_run_details`).
4. **Variante de repli (c2)** si la lib Deno pose problème : garder pg_cron/pg_net mais viser `https://<app>.vercel.app/api/cron/notifications` (route en `runtime = 'nodejs'` avec `web-push`). Même SQL, même sécurité par secret partagé.

**Pourquoi toutes les 15 min plutôt que toutes les heures** : les fuseaux à décalage non entier (Inde +5:30, Népal +5:45) et les heures choisies à la demi-heure sont couverts ; et comme la sélection est « heure locale ≥ heure choisie ET pas encore envoyé aujourd'hui », un run raté est rattrapé au suivant. Coût négligeable (la requête ne renvoie rien la plupart du temps).

---

## 3. Librairie d'envoi : ce qui marche réellement

| Option | Runtime | Statut 2026 |
|---|---|---|
| **`web-push`** (npm, Node) | Node.js (route Next.js `runtime='nodejs'`) | Référence historique, fiable **sous Node**. Sous Deno via `npm:web-push` : dépend de `crypto.createECDH`, `https.request` ; des erreurs ont été rapportées par le passé (`Not implemented: crypto.Sign`, échecs AES‑GCM sous Deno 1.4x). Le support Node de Deno 2 s'est amélioré (ECDH implémenté) mais **ce n'est pas une garantie** → à tester avant de s'y fier. Ne fonctionne **pas** dans le runtime Edge de Vercel. |
| **`@pushforge/builder`** (npm) | Deno, Bun, Node 20+, Cloudflare Workers, Vercel Edge | Zéro dépendance, WebCrypto + `fetch`. `buildPushHTTPRequest({ privateJWK, subscription, message })` → `{ endpoint, headers, body }` à envoyer avec `fetch`. Clés : `npx @pushforge/builder vapid` (clé publique base64url + clé privée JWK). **Choix retenu pour l'Edge Function.** |
| **`@negrel/webpush`** (JSR) | Deno, Workers, Bun | Fonctionne, API `ApplicationServer`, mais le README avertit qu'il **n'a pas été audité par des experts crypto**. Alternative acceptable. |
| `web-push-neo`, `web-push-browser` | WebCrypto | Forks/réimplémentations récentes, moins éprouvés. |
| Implémentation maison VAPID (ES256 JWT) + `aes128gcm` (RFC 8291) | WebCrypto | Faisable (~150 lignes) mais inutile et risqué. |

> Les clés VAPID sont **interopérables** entre libs (P‑256). Si on génère avec pushforge, la clé publique (base64url, 65 octets non compressés) sert côté client ; la clé privée JWK reste serveur. Si on passe à `web-push`, il faut la clé privée en base64url brute = champ `d` du JWK.

---

## 4. Architecture détaillée

```
[Client PWA] --(1) subscribe (geste utilisateur)--> PushManager --> endpoint FCM/APNs/Mozilla
      |--(2) upsert subscription (RLS)--> Supabase: notification_subscriptions

[pg_cron */15] --(3) net.http_post + secret--> Edge Function send-expiry-notifications
      Edge Fn --(4) rpc claim_due_notifications()  (SQL : sélection + verrou idempotent)
      Edge Fn --(5) POST chiffré VAPID--> push service --> Service Worker --> notification
      Edge Fn --(6) maj last_success_at / suppression 404-410 / statut digest
```

### 4.1 Clés VAPID
```bash
npx @pushforge/builder vapid
# -> Public key (base64url) : NEXT_PUBLIC_VAPID_PUBLIC_KEY (Vercel, exposée au client)
# -> Private key (JWK)      : secret Edge Function
supabase secrets set VAPID_PRIVATE_JWK='{"kty":"EC","crv":"P-256","x":"…","y":"…","d":"…"}' \
  VAPID_SUBJECT='mailto:contact@frigo.app' CRON_SECRET='<openssl rand -hex 32>'
```
Ne **jamais** régénérer les clés en prod : toutes les subscriptions existantes deviendraient invalides.

### 4.2 Schéma SQL

```sql
-- Préférences (1 ligne par utilisateur)
create table public.notification_settings (
  user_id      uuid primary key references auth.users on delete cascade,
  enabled      boolean not null default true,
  days_before  smallint[] not null default '{3,2,1,0}'
               check (days_before <@ array[0,1,2,3,4,5,6,7]::smallint[]),
  send_at      time not null default '09:00',
  timezone     text not null default 'Europe/Paris'
               check (now() at time zone timezone is not null), -- rejette un fuseau inconnu
  updated_at   timestamptz not null default now()
);

create table public.notification_subscriptions (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users on delete cascade,
  endpoint        text not null unique,
  p256dh          text not null,
  auth            text not null,
  user_agent      text,
  created_at      timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count   int not null default 0
);
create index on public.notification_subscriptions (user_id);

-- Verrou "1 notification / utilisateur / jour local"
create table public.notification_digests (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users on delete cascade,
  local_date  date not null,
  status      text not null default 'pending', -- pending | sent | no_device | failed
  item_count  int not null,
  created_at  timestamptz not null default now(),
  unique (user_id, local_date)
);

-- Trace par aliment et par palier : jamais 2 fois "J-2" pour le même aliment
create table public.notification_logs (
  id          bigint generated always as identity primary key,
  digest_id   bigint not null references public.notification_digests on delete cascade,
  user_id     uuid not null references auth.users on delete cascade,
  item_id     uuid not null references public.items on delete cascade,
  days_before smallint not null,
  sent_at     timestamptz not null default now(),
  unique (user_id, item_id, days_before)
);

-- RLS : l'utilisateur gère ses réglages et ses subscriptions ; logs/digests en lecture seule
alter table public.notification_settings      enable row level security;
alter table public.notification_subscriptions enable row level security;
alter table public.notification_digests       enable row level security;
alter table public.notification_logs          enable row level security;
create policy own_settings on public.notification_settings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_subs on public.notification_subscriptions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy read_own_logs on public.notification_logs for select using (user_id = auth.uid());
create policy read_own_digests on public.notification_digests for select using (user_id = auth.uid());
```
(Hypothèses sur le modèle existant : `items(id, household_id, name, expiry_date date, consumed_at timestamptz null, …)` et `household_members(household_id, user_id)`.)

### 4.3 Algorithme du job — fonction SQL « sélection + verrou »

Tout le calcul de date se fait **dans le fuseau de l'utilisateur** : `today_local = (now() at time zone tz)::date`.

```sql
create or replace function public.claim_due_notifications()
returns table (digest_id bigint, user_id uuid, items jsonb)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column  -- évite l'ambiguïté entre la colonne user_id et le paramètre OUT
begin
  return query
  with users_due as (
    select s.user_id, s.days_before,
           (now() at time zone s.timezone)::date as today_local
    from notification_settings s
    where s.enabled
      and (now() at time zone s.timezone)::time >= s.send_at          -- heure atteinte
      and not exists (select 1 from notification_digests d             -- pas déjà fait aujourd'hui
                      where d.user_id = s.user_id
                        and d.local_date = (now() at time zone s.timezone)::date)
      and exists (select 1 from notification_subscriptions ns where ns.user_id = s.user_id)
  ),
  candidates as (
    select u.user_id, u.today_local, i.id as item_id, i.name,
           (i.expiry_date - u.today_local)::smallint as days_before
    from users_due u
    join household_members hm on hm.user_id = u.user_id
    join items i on i.household_id = hm.household_id
    where i.consumed_at is null
      and (i.expiry_date - u.today_local) = any (u.days_before)
      and not exists (select 1 from notification_logs l
                      where l.user_id = u.user_id and l.item_id = i.id
                        and l.days_before = (i.expiry_date - u.today_local))
  ),
  grouped as (
    select c.user_id, c.today_local,
           jsonb_agg(jsonb_build_object('id', c.item_id, 'name', c.name, 'days', c.days_before)
                     order by c.days_before, c.name) as items
    from candidates c group by c.user_id, c.today_local
  ),
  claimed as (   -- le verrou : si 2 runs se chevauchent, un seul obtient la ligne
    insert into notification_digests (user_id, local_date, item_count)
    select g.user_id, g.today_local, jsonb_array_length(g.items) from grouped g
    on conflict (user_id, local_date) do nothing
    returning id, notification_digests.user_id
  ),
  logged as (
    insert into notification_logs (digest_id, user_id, item_id, days_before)
    select cl.id, cl.user_id, (e->>'id')::uuid, (e->>'days')::smallint
    from claimed cl join grouped g using (user_id)
    cross join lateral jsonb_array_elements(g.items) e
    on conflict do nothing
  )
  select cl.id, cl.user_id, g.items from claimed cl join grouped g using (user_id);
end $$;

revoke all on function public.claim_due_notifications() from public, anon, authenticated;

create or replace function public.increment_subscription_failure(sub_id uuid)
returns void language sql security definer set search_path = public as $$
  update notification_subscriptions set failure_count = failure_count + 1 where id = sub_id;
$$;
revoke all on function public.increment_subscription_failure(uuid) from public, anon, authenticated;
```

Points clés :
- **Idempotence** : la ligne `notification_digests (user_id, local_date)` est le verrou ; `notification_logs` garantit qu'un aliment n'est jamais re-signalé au même palier (même si l'utilisateur change son heure dans la journée).
- **Rattrapage** : `>= send_at` + « pas de digest aujourd'hui » ⇒ un run manqué est rattrapé au suivant (mais pas le lendemain : le `local_date` change).
- **Choix « at-most-once »** : on réserve avant d'envoyer. Si l'envoi échoue, le digest passe en `failed` (pas de double notification). Pour un rappel de péremption c'est préférable au spam.
- Aliment ajouté **après** l'envoi du jour avec une DLC à J ou J-1 : il sera couvert le lendemain (J-1 → J) ; acceptable. (Option : notification immédiate côté client à l'ajout.)
- Si un utilisateur appartient à plusieurs foyers : tous les aliments sont agrégés dans le même digest.

### 4.4 Regroupement — texte de la notification
| Cas | Titre | Corps |
|---|---|---|
| 1 aliment, J-3/J-2/J-1 | « Bientôt périmé » | « Attention, tes lardons arrivent bientôt à expiration ! (dans 2 jours) » |
| 1 aliment, J | « À consommer aujourd'hui » | « Tes lardons expirent aujourd'hui ! » |
| N aliments | « 3 aliments à surveiller » | « Lardons (aujourd'hui), yaourts (demain), poulet (3 j)… » (tronqué ~120 car.) |

`tag: 'expiry-YYYY-MM-DD'` + `renotify: false` : une notification du même jour remplace la précédente au lieu de s'empiler.

### 4.5 Sécurisation de l'endpoint
- Edge Function déployée **avec `verify_jwt = false`** (appel machine) **mais** vérification obligatoire d'un header `x-cron-secret` comparé en temps constant à `CRON_SECRET` (stocké dans **Supabase Vault** côté SQL et dans les secrets de la fonction). Toute requête sans secret → 401.
- La fonction utilise la **clé secrète / service role** (variable `SUPABASE_SERVICE_ROLE_KEY` injectée automatiquement) uniquement côté serveur pour appeler `claim_due_notifications()`, dont l'`EXECUTE` est révoqué pour `anon`/`authenticated`.
- Attention (doc Supabase) : tant qu'une requête `pg_net` est en file, le secret déchiffré est visible dans `net.http_request_queue` par tout rôle pouvant se connecter à la base ⇒ ne pas distribuer d'accès SQL direct ; utiliser un **secret dédié** (pas la service role key) dans le header.
- Clé privée VAPID : uniquement dans les secrets Edge Function, jamais dans le repo ni dans `NEXT_PUBLIC_*`.

### 4.6 Gestion des erreurs et nettoyage
| Réponse push service | Action |
|---|---|
| `201` / `2xx` | `last_success_at = now()`, `failure_count = 0` |
| `404`, `410` | **DELETE** de la subscription |
| `400`, `403` (clés VAPID incohérentes / JWT invalide) | log erreur config, `failure_count++` |
| `413` | payload trop gros → réduire la liste (bug) |
| `429`, `5xx` | `failure_count++` ; retenter une fois après `Retry-After` dans le même run si court, sinon abandon |

Tâches de maintenance (pg_cron quotidien) :
```sql
-- subscriptions mortes : 5 échecs d'affilée ou aucun succès depuis 60 jours
delete from notification_subscriptions
where failure_count >= 5
   or coalesce(last_success_at, created_at) < now() - interval '60 days';
-- purge historique
delete from notification_digests where created_at < now() - interval '90 days';
delete from cron.job_run_details where end_time < now() - interval '7 days';
```
(La purge à 60 jours sans succès suppose qu'un utilisateur actif reçoit au moins une notification de temps en temps ; à défaut, la re-synchronisation à l'ouverture recrée la ligne.)

Statut du digest : `sent` si ≥ 1 appareil a reçu, `failed` sinon, `no_device` si toutes les subscriptions étaient mortes.

---

## 5. Code exemple

### 5.1 Service worker (`public/sw.js`)
```js
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data?.json() ?? {}; } catch { data = { title: 'Frigo', body: event.data?.text() }; }
  // Format compatible Declarative Web Push : { web_push: 8030, notification: {...} }
  const n = data.notification ?? data;
  event.waitUntil(
    self.registration.showNotification(n.title ?? 'Frigo', {
      body: n.body,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-72.png',
      tag: n.tag,                     // regroupe les notifs du même jour
      data: { url: n.navigate ?? '/frigo?filtre=bientot' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url ?? '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin === self.location.origin) { await w.focus(); return w.navigate(url); }
    }
    return clients.openWindow(url);
  })());
});
```
Avec Next.js : servir ce fichier tel quel depuis `public/` (ou via Serwist si on veut aussi du cache offline), enregistré avec `navigator.serviceWorker.register('/sw.js', { scope: '/' })`. Le manifeste (`app/manifest.ts`) doit avoir `display: 'standalone'`, `start_url`, icônes 192/512.

### 5.2 Souscription côté client (`lib/push.ts`)
```ts
const VAPID = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!;

function urlBase64ToUint8Array(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
export const pushSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** À appeler DIRECTEMENT dans un onClick (geste utilisateur obligatoire sur iOS). */
export async function enablePush(supabase: SupabaseClient) {
  if (!pushSupported()) throw new Error(isIOS() && !isStandalone() ? 'INSTALL_REQUIRED' : 'UNSUPPORTED');
  const permission = await Notification.requestPermission(); // 1er await = la demande
  if (permission !== 'granted') return false;

  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true,
         applicationServerKey: urlBase64ToUint8Array(VAPID) }));
  await saveSubscription(supabase, sub);
  return true;
}

/** À appeler à chaque démarrage de l'app si permission === 'granted'. */
export async function syncSubscription(supabase: SupabaseClient) {
  if (!pushSupported() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  if (sub) await saveSubscription(supabase, sub);
}

async function saveSubscription(supabase: SupabaseClient, sub: PushSubscription) {
  const j = sub.toJSON();
  const { data: { user } } = await supabase.auth.getUser();
  await supabase.from('notification_subscriptions').upsert({
    user_id: user!.id, endpoint: j.endpoint!, p256dh: j.keys!.p256dh, auth: j.keys!.auth,
    user_agent: navigator.userAgent, failure_count: 0,
  }, { onConflict: 'endpoint' });
}
```
> Upsert sur `endpoint` : si un autre compte s'est connecté sur le même appareil, la ligne est réattribuée (la policy RLS `with check` impose `user_id = auth.uid()` ; prévoir une RPC `security definer` si l'endpoint appartient déjà à un autre user). À la **déconnexion** : `sub.unsubscribe()` + delete de la ligne.

### 5.3 Edge Function (`supabase/functions/send-expiry-notifications/index.ts`)
```ts
import { createClient } from 'npm:@supabase/supabase-js@2';
import { buildPushHTTPRequest } from 'npm:@pushforge/builder@2';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const PRIVATE_JWK = Deno.env.get('VAPID_PRIVATE_JWK')!;
const SUBJECT = Deno.env.get('VAPID_SUBJECT')!;
const CRON_SECRET = Deno.env.get('CRON_SECRET')!;

const label = (d: number) => d === 0 ? "aujourd'hui" : d === 1 ? 'demain' : `dans ${d} jours`;

function buildMessage(items: { name: string; days: number }[], date: string) {
  const first = items[0];
  const single = items.length === 1;
  return {
    web_push: 8030, // Declarative Web Push (Safari 18.4+) ; ignoré ailleurs, lu par notre SW
    notification: {
      title: single ? (first.days === 0 ? "À consommer aujourd'hui" : 'Bientôt périmé')
                    : `${items.length} aliments à surveiller`,
      body: single
        ? `Attention, tes ${first.name} arrivent bientôt à expiration ! (${label(first.days)})`
        : items.slice(0, 4).map((i) => `${i.name} (${label(i.days)})`).join(', ')
          + (items.length > 4 ? '…' : ''),
      navigate: 'https://frigo.example.app/frigo?filtre=bientot',
      tag: `expiry-${date}`,
    },
  };
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (!safeEqual(req.headers.get('x-cron-secret') ?? '', CRON_SECRET))
    return new Response('Unauthorized', { status: 401 });

  const { data: due, error } = await supabase.rpc('claim_due_notifications');
  if (error) return new Response(error.message, { status: 500 });

  let sent = 0;
  for (const d of due ?? []) {
    const { data: subs } = await supabase.from('notification_subscriptions')
      .select('id, endpoint, p256dh, auth').eq('user_id', d.user_id);
    const message = buildMessage(d.items, new Date().toISOString().slice(0, 10));
    let ok = 0;

    await Promise.all((subs ?? []).map(async (s) => {
      try {
        const { endpoint, headers, body } = await buildPushHTTPRequest({
          privateJWK: PRIVATE_JWK,
          subscription: { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          message: { payload: message, adminContact: SUBJECT,
                     options: { ttl: 12 * 3600, urgency: 'high', topic: 'expiry' } },
        });
        const res = await fetch(endpoint, { method: 'POST', headers, body });
        if (res.ok) {
          ok++;
          await supabase.from('notification_subscriptions')
            .update({ last_success_at: new Date().toISOString(), failure_count: 0 }).eq('id', s.id);
        } else if (res.status === 404 || res.status === 410) {
          await supabase.from('notification_subscriptions').delete().eq('id', s.id);
        } else {
          console.error('push failed', res.status, await res.text());
          await supabase.rpc('increment_subscription_failure', { sub_id: s.id }); // failure_count++
        }
      } catch (e) { console.error('push error', e); }
    }));

    await supabase.from('notification_digests')
      .update({ status: ok > 0 ? 'sent' : (subs?.length ? 'failed' : 'no_device') }).eq('id', d.digest_id);
    sent += ok;
  }
  return Response.json({ users: due?.length ?? 0, sent });
});
```
`supabase/config.toml` :
```toml
[functions.send-expiry-notifications]
verify_jwt = false   # l'authentification est faite par x-cron-secret
```
> Repli Node (variante c2, route `app/api/cron/notifications/route.ts` avec `export const runtime = 'nodejs'`) : même logique avec `webpush.setVapidDetails(subject, publicKey, privateKeyBase64url)` puis `webpush.sendNotification(sub, JSON.stringify(message), { TTL: 43200, urgency: 'high' })` ; l'erreur levée expose `err.statusCode` (404/410 → delete).

### 5.4 SQL pg_cron (toutes les 15 min)
```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;

select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<CRON_SECRET identique au secret de la fonction>', 'cron_secret');

select cron.schedule(
  'send-expiry-notifications',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
           || '/functions/v1/send-expiry-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
    ),
    body := jsonb_build_object('triggered_at', now()),
    timeout_milliseconds := 60000
  );
  $$
);

select cron.schedule('cleanup-notifications', '30 3 * * *', $$ /* requêtes de nettoyage du §4.6 */ $$);

-- Supervision
select * from cron.job_run_details order by start_time desc limit 20;
select status_code, content, created from net._http_response order by created desc limit 20;
```

---

## 6. Parcours d'installation et de permission (UX)

### Principes
1. **Ne jamais demander la permission au chargement** (Chrome affiche alors un prompt « silencieux » / bloque, et iOS refuse sans geste). On demande **au moment où la valeur est évidente**.
2. **Pré‑prompt maison** (carte ou bottom sheet) → seulement si l'utilisateur tape « Activer », on appelle `Notification.requestPermission()` dans le même handler. Un « Plus tard » ne consomme pas la permission native (un refus natif est quasi définitif).
3. Toujours un **interrupteur dans Réglages > Notifications** (on/off, délais J-3/J-2/J-1/J, heure, fuseau pré-rempli avec `Intl.DateTimeFormat().resolvedOptions().timeZone`).

### Moments déclencheurs
| Moment | Message |
|---|---|
| Après l'ajout du **premier aliment avec une date** | « Tu veux qu'on te prévienne avant que tes lardons expirent ? » [Activer] [Plus tard] |
| Écran « Bientôt périmés » non vide | Bandeau discret « Recevoir un rappel le matin » |
| Réglages | Toujours accessible |
| Après « Plus tard » | Ne pas reproposer avant 7 jours / 3 nouvelles sessions |

### Arbre de décision
```
pushSupported() ?
├─ non, iOS et !isStandalone() → afficher le TUTO D'INSTALLATION iOS (pas de demande de permission)
├─ non, autre                  → masquer la fonctionnalité (« non supporté par ce navigateur »)
└─ oui
   ├─ Notification.permission === 'denied'  → expliquer comment réactiver dans les réglages du navigateur/OS
   ├─ 'granted'                             → syncSubscription() silencieux
   └─ 'default'                             → pré‑prompt → enablePush() dans le onClick
```

### iOS / iPadOS
- Détection : `isIOS() && !isStandalone()`.
- Afficher une bottom sheet illustrée (captures) : **1. Touchez « Partager »** (carré avec flèche, en bas dans Safari, ou menu « ⋯ » selon la version) **2. « Sur l'écran d'accueil »** **3. Vérifiez que « Ouvrir en tant qu'app web » est activé (iOS 26) puis « Ajouter »** **4. Ouvrez Frigo depuis l'icône et activez les rappels.**
- Pas d'API pour déclencher l'installation sur iOS : seul le tuto est possible.
- La session Supabase n'est **pas partagée** entre Safari et l'app installée (stockages séparés) → prévoir une reconnexion fluide (magic link / OAuth) dans l'app installée, et ne proposer les notifications qu'**après** cette reconnexion.

### Android / desktop Chromium
- Les notifications fonctionnent **sans installation** : on peut proposer l'activation directement.
- Installation (bonus, pour l'icône et le plein écran) : intercepter `beforeinstallprompt`, le stocker, afficher un bouton « Installer l'app » discret, puis `deferredPrompt.prompt()` au clic ; écouter `appinstalled` pour masquer le bouton.
```ts
let deferred: any;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; showInstallButton(); });
installBtn.onclick = async () => { deferred?.prompt(); await deferred?.userChoice; deferred = null; hideInstallButton(); };
window.addEventListener('appinstalled', hideInstallButton);
```
- Firefox Android / Safari macOS : pas de `beforeinstallprompt` → texte d'aide (menu ⋮ « Installer » / Fichier → « Ajouter au Dock »).

### Après activation
- Notification de test immédiate (« C'est activé ! Prochain rappel demain vers 9 h ») envoyée via un endpoint « test » protégé par le JWT utilisateur : valide la chaîne de bout en bout et rassure l'utilisateur.

---

## 7. Points de vigilance (récap)
- **iOS : rien ne marche tant que la PWA n'est pas sur l'écran d'accueil**, et la demande doit suivre un tap. Tester sur un vrai iPhone (le simulateur macOS récent supporte le push, mais à confirmer pour chaque version).
- **Clés VAPID figées** une fois en prod ; même paire côté client (`NEXT_PUBLIC_VAPID_PUBLIC_KEY`) et serveur.
- **Projet Supabase Free mis en pause après ~7 jours d'inactivité** : pg_cron ne tourne plus. En démo/école, surveiller ou garder une activité régulière.
- **Fuseaux** : stocker un nom IANA (`Europe/Paris`), jamais un offset fixe (changement d'heure). Valider côté SQL.
- **Livraison non garantie à la minute** (Doze, Low Power Mode) : formuler « vers 9 h ».
- **Lib Deno** : tester `@pushforge/builder` en local (`supabase functions serve`) sur Chrome, Firefox et Safari iOS avant de figer ; garder la variante Node `web-push` en repli.
- Le secret de cron est lisible dans `net.http_request_queue` pendant l'envoi : secret dédié, accès SQL restreint.
- RGPD : endpoints = données personnelles ; suppression en cascade avec le compte ; consentement explicite (la permission navigateur + l'interrupteur).

---

## Sources
- Vercel — Cron Jobs usage & pricing (Hobby : 1/jour, précision ±59 min) : https://vercel.com/docs/cron-jobs/usage-and-pricing ; limites : https://vercel.com/docs/limits ; changelog 100 crons/projet : https://vercel.com/changelog/cron-jobs-now-support-100-per-project-on-every-plan
- Supabase — Scheduling Edge Functions (pg_cron + pg_net + Vault) : https://supabase.com/docs/guides/functions/schedule-functions ; dépendances npm/Deno 2 : https://supabase.com/docs/guides/functions/dependencies , https://supabase.com/docs/guides/functions/deno2
- WebKit — Web Push for Web Apps on iOS and iPadOS (16.4) : https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ ; Meet Declarative Web Push : https://webkit.org/?p=16535 ; WWDC25 session 235 : https://developer.apple.com/videos/play/wwdc2025/235/
- Apple — Sending web push notifications in web apps and browsers : https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- OneSignal — Web push for iOS (iOS 26 « Open as Web App ») : https://documentation.onesignal.com/docs/web-push-for-ios
- `@pushforge/builder` : https://github.com/draphy/pushforge ; `@negrel/webpush` : https://jsr.io/@negrel/webpush , https://dev.to/negrel/send-web-push-messages-with-deno-1kcl ; `web-push-neo` : https://github.com/ryoppippi/web-push-neo
- Problèmes `web-push` sous Deno : https://github.com/denoland/deno/issues/23693 , https://www.answeroverflow.com/m/1192557193078243328
