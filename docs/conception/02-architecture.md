# 02 — Architecture technique

> **Mise à jour (implémentation)** : D11 a été remplacée. Les routes sont à plat (`/`, `/frigo`, `/ajouter`…) et le foyer actif est mémorisé dans `user_state.last_household_id`, une table lisible par son seul propriétaire (migration 500). Les mentions de `/h/[householdId]` et de `profiles.last_household_id` dans ce document sont historiques.

> Projet : PWA mobile-first de gestion du réfrigérateur (« Frigo »)
> Date : 2026-12-12 — Statut : conception (étape 1, aucun code applicatif)
> Livrable associé : `supabase/migrations/20261212000000_init.sql`

---

## 1. Objectifs et contraintes

| Exigence | Conséquence architecturale |
|---|---|
| Ajout **ultra-rapide et en série** | Écritures directes depuis le navigateur (pas d'aller-retour Vercel), UUID générés côté client, UI optimiste, formulaire qui ne se ferme pas entre deux ajouts. |
| Tableau de bord par **urgence** | Tri par `expiry_date` (type `date`), calcul de `days_left` dans le **fuseau du foyer**. |
| **Plats préparés** avec ingrédients historisés | RPC Postgres transactionnelle `create_prepared_meal` ; un plat est aussi une ligne `foods` (`kind = 'prepared_meal'`). |
| **Règles de conservation** configurables | Table `conservation_rules` (globale + surcharges par foyer), durées prudentes, date modifiable. |
| Notifications **J-3/J-2/J-1/J** sans doublon | Préférences par membre, Edge Function planifiée, journal `notification_logs` avec contrainte d'unicité, réservation atomique. |
| **Foyers partagés** + temps réel | Toutes les données métier portent `household_id` ; RLS stricte ; Supabase Realtime (Postgres Changes). |
| Stack imposée | Next.js (App Router) + React + TypeScript + Tailwind + Supabase + Vercel + Web Push + Lucide + React Hook Form + Zod. |

Version de Next.js : **dernière stable** à l'initialisation (16.x à la date de rédaction, avec React 19.2, Turbopack par défaut et `proxy.ts` qui remplace `middleware.ts`). Vérifier la version exacte au moment du `create-next-app` ; les choix ci-dessous ne dépendent pas d'une version mineure.

---

## 2. Vue d'ensemble

```mermaid
flowchart LR
  subgraph Client["Navigateur / PWA installée"]
    UI["React (Client Components)\nRHF + Zod, Lucide"]
    SB["supabase-js (browser client)"]
    SW["Service Worker\n(push, cache shell)"]
  end

  subgraph Vercel
    RSC["Next.js App Router\nServer Components + Server Actions"]
    PX["proxy.ts\n(rafraîchit la session)"]
  end

  subgraph Supabase
    AUTH["Auth"]
    PG[("Postgres\nRLS + RPC")]
    RT["Realtime\n(Postgres Changes)"]
    EF["Edge Function\nsend-expiry-notifications"]
    CRON["pg_cron + pg_net\n(toutes les 15 min)"]
  end

  PUSH["Services Web Push\n(FCM, Mozilla, Apple)"]

  UI -->|"lecture initiale (HTML/RSC)"| RSC
  PX --> AUTH
  RSC -->|"@supabase/ssr (cookies)"| PG
  UI --> SB
  SB -->|"écritures rapides, RPC"| PG
  RT -->|"changements filtrés par RLS"| SB
  PG --> RT
  CRON --> EF
  EF -->|"claim_due_notifications()"| PG
  EF -->|"VAPID"| PUSH --> SW
```

En résumé : **le serveur sert la première image** (rapide, sans écran vide), **le navigateur gère l'interactivité** (écritures directes sous RLS, temps réel), **Postgres garantit les règles** (RLS, contraintes, RPC transactionnelles).

---

## 3. Décisions structurantes

| # | Décision | Justification | Alternative écartée |
|---|---|---|---|
| D1 | **Postgres est la source de vérité des règles** (RLS, contraintes, RPC) | La même règle protège les appels du navigateur, des Server Actions, du Realtime et des Edge Functions. Aucun contournement par un client malveillant. | Logique d'autorisation dans des routes API Next : contournable via l'API REST Supabase si la RLS est laxiste. |
| D2 | **Écritures CRUD directes depuis le navigateur** (supabase-js), **Server Actions** pour les formulaires « de paramétrage » | La saisie en série exige une latence minimale : navigateur → Supabase en direct, sans passer par une fonction Vercel (et son démarrage à froid). Les Server Actions servent là où une redirection, une revalidation ou un traitement serveur apporte quelque chose. | Tout en Server Actions : un aller-retour de plus et un rafraîchissement RSC à chaque ajout. |
| D3 | **Un plat préparé est aussi un aliment** (`foods.kind = 'prepared_meal'`) + table `prepared_meals` 1-1 pour les métadonnées | Tableau de bord, notifications, consommation et historique fonctionnent sans cas particulier. | Table `prepared_meals` autonome : toute la logique d'urgence et de notification serait en double. |
| D4 | **Les aliments ne sont pas supprimés à la consommation** : `status` passe à `consumed`, `discarded` ou `used_in_meal` | Historique complet, lien plat ↔ ingrédients conservé, statistiques anti-gaspillage possibles. La suppression (`DELETE`) est réservée aux erreurs de saisie. | Suppression physique + table d'archive : plus de code, pas de bénéfice. |
| D5 | **FK composites `(household_id, id)`** entre tables liées | Postgres garantit qu'un ingrédient, une consommation ou un log appartient au **même foyer** que l'aliment référencé. C'est une seconde barrière, en plus de la RLS. | Vérification uniquement applicative. |
| D6 | **Fonctions d'aide RLS en `SECURITY DEFINER`** (`is_household_member`, `is_household_owner`, `shares_household_with`) avec `search_path = ''` | Évite la récursion infinie quand une politique de `household_members` interroge `household_members`, et empêche le détournement du `search_path`. | Sous-requête directe dans la politique : erreur `infinite recursion detected in policy`. |
| D7 | **GRANT au niveau colonne** en plus de la RLS | Un membre peut modifier le nom ou la date d'un aliment, mais pas `status`, `kind`, `household_id` ni `added_by`. Ces colonnes ne changent que via les RPC, ce qui garantit l'historisation. | RLS seule : elle filtre les lignes, pas les colonnes. |
| D8 | **Préférences de notification par membre et par foyer** (`notification_preferences`) ; `household_settings` garde les valeurs par défaut du foyer | Deux membres d'un même foyer peuvent vouloir des horaires différents, et un utilisateur peut régler chacun de ses foyers séparément. | Préférences uniquement au niveau du foyer : on imposerait l'horaire du propriétaire à tous. |
| D9 | **Service Worker écrit à la main** (`public/sw.js`) + `app/manifest.ts` natif | Besoins limités (push, clic sur notification, coquille hors ligne). Aucun plugin de build à faire cohabiter avec Turbopack ; c'est aussi l'approche du guide PWA officiel de Next.js. | Serwist / next-pwa : couplage au bundler (next-pwa n'est plus maintenu, Serwist demande une configuration spécifique selon le bundler), sur-dimensionné pour ce besoin. |
| D10 | **Dates de péremption en `date`** ; le « jour courant » est calculé dans `households.timezone` | Une DLC n'a pas d'heure. Le fuseau du foyer donne la même urgence à tous les membres, même en voyage. | `timestamptz` : décalages d'un jour aux changements de fuseau. |
| D11 | **Foyer actif dans l'URL** (`/h/[householdId]/…`), mémorisé dans `profiles.last_household_id` | URL explicite et partageable, plusieurs onglets possibles sur des foyers différents, pas d'état caché. | Foyer actif uniquement en cookie : incohérences entre onglets, liens profonds ambigus. |
| D12 | **Notifications : réservation atomique puis envoi** (`INSERT … ON CONFLICT DO NOTHING RETURNING`) | Même si deux exécutions de la tâche planifiée se chevauchent, une notification n'est envoyée qu'une fois. | « Vérifier puis envoyer » : condition de course. |

---

## 4. Structure des dossiers Next.js

```
frigo/
├─ app/
│  ├─ layout.tsx                    # RSC : <html>, polices, thème, enregistrement du SW (client island)
│  ├─ manifest.ts                   # Web App Manifest (MetadataRoute.Manifest)
│  ├─ page.tsx                      # RSC : redirige vers /h/{last_household_id} ou /onboarding
│  ├─ offline/page.tsx              # page statique servie hors ligne par le SW
│  ├─ (auth)/
│  │  ├─ login/page.tsx             # magic link / OTP e-mail (+ OAuth facultatif)
│  │  └─ auth/callback/route.ts     # Route Handler : exchangeCodeForSession
│  ├─ (app)/
│  │  ├─ layout.tsx                 # RSC : vérifie l'utilisateur (getClaims), sinon redirect /login
│  │  ├─ onboarding/page.tsx        # créer un foyer ou saisir un code
│  │  ├─ join/[code]/page.tsx       # aperçu (preview_invitation) + bouton « Rejoindre »
│  │  ├─ account/page.tsx           # profil, fuseau, appareils (abonnements push)
│  │  └─ h/[householdId]/
│  │     ├─ layout.tsx              # RSC : vérifie l'appartenance, charge le foyer, monte <HouseholdProvider>
│  │     ├─ page.tsx                # tableau de bord (Aujourd'hui / Bientôt / Tout va bien)
│  │     ├─ add/page.tsx            # ajout en série (aussi disponible en bottom sheet)
│  │     ├─ meals/new/page.tsx      # sélection d'ingrédients -> plat préparé
│  │     ├─ history/page.tsx        # historique des consommations (pagination serveur)
│  │     └─ settings/
│  │        ├─ page.tsx             # nom, fuseau, seuil « bientôt », membres, invitations
│  │        ├─ notifications/page.tsx
│  │        └─ rules/page.tsx       # règles de conservation (surcharges du foyer)
│  └─ api/
│     └─ (aucune route métier : RLS + RPC suffisent)
├─ components/
│  ├─ ui/                           # primitives Tailwind (Button, Sheet, Badge…)
│  ├─ food/                         # FoodCard, FoodList, QuickAddForm, ConsumeSheet…
│  ├─ meals/                        # IngredientPicker, MealExpiryPreview
│  └─ household/                    # HouseholdSwitcher, MemberList, InviteCard
├─ lib/
│  ├─ supabase/
│  │  ├─ client.ts                  # createBrowserClient (singleton)
│  │  ├─ server.ts                  # createServerClient (cookies() de next/headers)
│  │  └─ proxy.ts                   # updateSession() utilisée par /proxy.ts
│  ├─ dates.ts                      # todayInZone(), daysLeft(), urgencyOf() — sans dépendance
│  ├─ schemas/                      # schémas Zod partagés client/serveur
│  ├─ realtime/useHouseholdChannel.ts
│  ├─ store/foods-store.ts          # useReducer + contexte, normalisé par id
│  └─ push/subscribe.ts             # PushManager.subscribe + RPC register_push_subscription
├─ actions/                         # Server Actions ('use server') : household, invitations, settings
├─ types/database.ts                # généré : supabase gen types typescript
├─ public/
│  ├─ sw.js                         # Service Worker écrit à la main
│  └─ icons/                        # 192, 512, maskable, apple-touch-icon
├─ proxy.ts                         # (ex-middleware.ts) rafraîchissement de session
└─ supabase/
   ├─ migrations/20261212000000_init.sql
   └─ functions/send-expiry-notifications/index.ts
```

---

## 5. Server Components et Client Components

| Écran / zone | Type | Raison |
|---|---|---|
| Layouts, garde d'authentification, vérification d'appartenance au foyer | **Server** | Lecture des cookies, redirection avant tout rendu, aucun JavaScript envoyé. |
| Chargement initial des aliments actifs, du foyer, des catégories et des règles | **Server**, passé en props à un provider client | Première image immédiate, sans écran de chargement côté client. |
| Tableau de bord (listes, gestes, filtres) | **Client** (`'use client'`) alimenté par le store | Temps réel, UI optimiste, recalcul de l'urgence à minuit. |
| Formulaire d'ajout en série, sélection d'ingrédients | **Client** (React Hook Form + Zod) | Interaction riche, focus conservé, validation instantanée. |
| Historique | **Server** (pagination par `searchParams`) + petit îlot client | Données froides, souvent longues : pas besoin de temps réel. |
| Paramètres | **Server** + formulaires client qui appellent des **Server Actions** | Mises à jour peu fréquentes, `revalidatePath` utile. |

Règle : un composant client ne reçoit **que des données sérialisables**. Le client Supabase du navigateur est un singleton créé dans `lib/supabase/client.ts`.

---

## 6. Accès aux données : Server Actions, client direct ou RPC

| Opération | Canal | Détail |
|---|---|---|
| Ajouter / modifier / supprimer un aliment | **supabase-js navigateur** (`insert` / `update` / `delete`) | RLS + GRANT colonne. `id = crypto.randomUUID()` généré côté client (UI optimiste). |
| Consommer / jeter (total ou partiel) | **RPC** `consume_food(food_id, quantity?, action)` | Transactionnel : met à jour l'aliment **et** écrit l'historique. |
| Créer un plat préparé | **RPC** `create_prepared_meal(...)` | Transactionnel, verrouille les ingrédients (`FOR UPDATE`), calcule la date limite. |
| Suggérer une date sans DLC imprimée | **RPC** `suggest_expiry_date(...)`, ou calcul local à partir des règles déjà chargées | Les règles sont chargées en RSC, donc le calcul local est instantané. La RPC fait foi en cas de doute. |
| Créer un foyer | **Server Action** → RPC `create_household` | Redirection vers `/h/{id}` après création. La RPC évite le piège « INSERT … RETURNING sous RLS » (la membership owner est créée par un trigger AFTER, donc invisible pour le RETURNING). |
| Créer / révoquer une invitation | **Server Action** (insert / update sous RLS owner) | `revalidatePath` de la page paramètres. |
| Rejoindre un foyer | **Server Action** → RPC `join_household_by_code` | Redirection vers le foyer rejoint. |
| Paramètres foyer / préférences de notification | **Server Action** (update sous RLS) | Validés par les mêmes schémas Zod. |
| Abonnement push | **supabase-js navigateur** → RPC `register_push_subscription` | L'objet `PushSubscription` n'existe que dans le navigateur. |
| Envoi des notifications | **Edge Function** (clé `service_role`) → RPC `claim_due_notifications` | Seule fonction réservée à `service_role`. |

**Validation** : chaque entrée passe par un schéma Zod dans `lib/schemas/` (par exemple `foodInputSchema`), utilisé par React Hook Form (`zodResolver`) **et** revalidé dans les Server Actions. Postgres revalide ensuite (CHECK, FK, RLS) : trois niveaux, la base fait foi.

**Types** : `supabase gen types typescript` → `types/database.ts`, à régénérer à chaque migration (script npm `db:types`).

---

## 7. Authentification : `@supabase/ssr` et proxy

- **Méthode** : magic link ou code OTP par e-mail (aucun mot de passe à gérer sur mobile) ; OAuth Google ou Apple en option.
- **`lib/supabase/server.ts`** : `createServerClient(url, publishableKey, { cookies: { getAll, setAll } })` sur `cookies()` de `next/headers`. `setAll` est entouré d'un `try/catch` (appel depuis un Server Component, où l'écriture des cookies est interdite).
- **`proxy.ts`** (convention Next 16, ex-`middleware.ts`) : appelle `updateSession()`, qui crée un client serveur sur la requête et la réponse puis appelle `supabase.auth.getClaims()` pour **rafraîchir le jeton** et réécrire les cookies. Le `matcher` exclut `_next/static`, `_next/image`, `sw.js`, `manifest.webmanifest`, `icons/*` et `offline`.
- **Contrôle d'accès** : le proxy ne fait **qu'un rafraîchissement et une redirection optimiste** (pas de session → `/login`). La vraie vérification se fait dans `(app)/layout.tsx` (`getClaims()`, qui valide la signature du JWT) **et** dans Postgres (RLS). On n'utilise jamais `getSession()` côté serveur pour autoriser une action.
- **Callback** : `app/(auth)/auth/callback/route.ts` → `exchangeCodeForSession(code)` puis redirection vers `next` (par exemple `/join/ABCD2345` pour finir une invitation commencée sans être connecté).
- **Profil** : créé automatiquement par le trigger `on_auth_user_created` sur `auth.users` (`display_name` et `timezone` lus dans `raw_user_meta_data`, avec repli sûr).

---

## 8. Gestion du foyer actif

1. **Source de vérité = l'URL** `/h/[householdId]`. `h/[householdId]/layout.tsx` (RSC) charge le foyer via le client serveur. Si la RLS ne renvoie rien (non-membre ou foyer inexistant), on appelle `notFound()`, sans distinguer les deux cas pour ne rien révéler.
2. **Mémorisation** : à chaque entrée dans un foyer, une mise à jour silencieuse de `profiles.last_household_id`. La racine `/` redirige vers ce foyer, sinon vers le premier foyer de l'utilisateur, sinon vers `/onboarding`. Le `start_url` de la PWA est `/`, donc l'application rouvre sur le dernier foyer utilisé.
3. **Sélecteur** : `HouseholdSwitcher` (liste des foyers de l'utilisateur) navigue vers `/h/{autre}`. Le provider client est recréé (`key={householdId}`) et le canal Realtime est fermé puis rouvert.
4. **Aucune requête « sans foyer »** : toutes les requêtes client filtrent par `household_id = activeId`. La RLS reste la garantie, ce filtre sert la performance et la clarté.

---

## 9. Temps réel et mises à jour optimistes

### 9.1 Abonnement
- Un **canal par foyer actif** : `supabase.channel('household:' + id)` avec des écoutes `postgres_changes` sur :
  - `foods` (filtre `household_id=eq.{id}`) : cœur du tableau de bord ;
  - `prepared_meals`, `household_members`, `household_settings`, `food_categories` (même filtre) ;
  - `households` (filtre `id=eq.{id}`) : renommage, changement de fuseau.
- Realtime **applique la RLS de chaque abonné** (JWT transmis par supabase-js et rafraîchi automatiquement). Les tables publiées sont listées dans la migration (bloc `supabase_realtime`).
- **Limite connue** : les événements `DELETE` ne sont pas filtrables et ne contiennent que la clé primaire. Le client retire simplement l'`id` s'il est présent dans son store et ignore les autres. Une clé UUID ne révèle rien.
- **Reprise** : Realtime ne rejoue pas les événements manqués. À chaque passage en `SUBSCRIBED` après une erreur, au retour au premier plan (`visibilitychange`) et au retour réseau (`online`), on **recharge la liste complète** des aliments actifs (requête légère, indexée sur `foods_active_by_expiry_idx`).
- Évolution possible si la charge augmente : migrer vers **Realtime Broadcast** depuis la base (`realtime.broadcast_changes` déclenché par trigger, canaux privés autorisés par RLS sur `realtime.messages`). Postgres Changes suffit largement pour des foyers de quelques personnes.

### 9.2 Store client et optimisme
- Store normalisé `Map<id, Food>` (useReducer + contexte ; aucune bibliothèque supplémentaire n'est imposée). Chaque entrée porte éventuellement `pending: 'insert' | 'update' | 'delete'` et `error`.
- **Ajout en série** : à la validation, l'id est généré côté client, l'aliment est inséré **immédiatement** dans le store (état `pending`), le formulaire est vidé en gardant la catégorie et le focus, puis la requête part. Les requêtes s'exécutent en parallèle (pas de verrouillage de l'UI).
- **Réconciliation** : l'écho Realtime ou la réponse de l'insertion portent **le même id**. On remplace l'entrée et on retire `pending`. En cas de conflit, la version au `updated_at` le plus récent l'emporte, ce qui évite qu'un écho tardif écrase une modification locale plus récente.
- **Échec** : rollback de l'entrée, toast « Réessayer », et les données saisies sont conservées pour pouvoir renvoyer.
- **Consommer / plat préparé** : retrait optimiste des cartes concernées, appel RPC, rollback si erreur (par exemple `food_not_active` quand un autre membre l'a déjà consommé : on affiche « déjà consommé par Marie »).
- `useOptimistic` (React 19) peut servir pour des interactions locales dans les écrans à Server Actions (paramètres), mais le tableau de bord utilise le store, plus adapté au temps réel multi-sources.

---

## 10. Dates et fuseaux horaires

- **Stockage** : `expiry_date date` (sans heure) ; `prepared_at date` ; horodatages techniques en `timestamptz` (UTC).
- **Fuseau de référence** : `households.timezone` (IANA, par exemple `Europe/Paris`, validé par trigger contre `pg_timezone_names`). Par défaut, c'est le fuseau du profil du créateur (`profiles.timezone`, alimenté à l'inscription par `Intl.DateTimeFormat().resolvedOptions().timeZone`).
- **Côté serveur (SQL)** : `today := (now() AT TIME ZONE households.timezone)::date`, puis `days_left := expiry_date - today` (soustraction de dates, donc un entier sans ambiguïté). C'est ce qu'utilisent la vue `foods_with_urgency`, `create_prepared_meal` et `claim_due_notifications`.
- **Côté client** (`lib/dates.ts`, sans dépendance) :
  - `todayInZone(tz)` = `new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date())`, qui donne `YYYY-MM-DD` ;
  - `daysLeft(expiry, today)` = différence de deux `Date.UTC(y, m, d)` divisée par 86 400 000 (aucun effet heure d'été) ;
  - **jamais** `new Date('2026-12-12')` suivi d'une conversion locale (interprété en UTC, d'où un décalage d'un jour possible).
- **Urgence** : `days_left < 0` → expiré, `= 0` → aujourd'hui (les deux s'affichent dans « Aujourd'hui »), `1..soon_threshold_days` (3 par défaut) → « Bientôt », au-delà → « Tout va bien ».
- **Bascule à minuit** : un timer client programmé au prochain minuit du fuseau du foyer recalcule les catégories, sans requête réseau.
- `@date-fns/tz` ou `Temporal` (selon la disponibilité navigateur au moment du développement) peuvent servir pour le **formatage**, pas pour la logique d'urgence.

---

## 11. PWA : manifest, Service Worker, Web Push

### 11.1 Manifest (`app/manifest.ts`)
`name`, `short_name: "Frigo"`, `start_url: "/"`, `display: "standalone"`, `orientation: "portrait"`, `theme_color` / `background_color`, icônes 192 et 512 + `purpose: "maskable"`, `shortcuts` (« Ajouter un aliment » → `/h/last/add`, résolu par redirection). Ajouter `apple-touch-icon` et les métadonnées `appleWebApp` dans `layout.tsx` pour iOS.

### 11.2 Service Worker maison (`public/sw.js`)
- **Pourquoi pas une bibliothèque** : besoins limités (push, `notificationclick`, page hors ligne et cache des assets statiques). Un SW d'environ 100 lignes est lisible, testable et indépendant du bundler (Turbopack). next-pwa n'est plus maintenu ; Serwist est solide mais ajoute une étape de build et une configuration de précache inutiles ici. On pourra migrer vers Serwist si un vrai mode hors ligne (file d'attente d'écritures) devient nécessaire.
- **Enregistrement** : `navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })` dans un petit composant client. Pour `sw.js`, en-têtes `Cache-Control: no-cache` et `Content-Security-Policy` stricte via `next.config` `headers()`.
- **Stratégies de cache** :
  - `/_next/static/*` et `/icons/*` : *cache-first* (fichiers versionnés) ;
  - navigations HTML : *network-first* avec repli sur `/offline` ;
  - **jamais** de cache pour les appels Supabase (données d'autorisation, toujours fraîches).
- **Push** :
  - `push` : `self.registration.showNotification(title, { body, tag: 'food-' + foodId + '-' + offset, data: { url }, icon, badge })`. Le `tag` évite aussi l'empilement côté appareil.
  - `notificationclick` : focalise un client existant ou ouvre `data.url` (par exemple `/h/{id}?focus={foodId}`).
  - `pushsubscriptionchange` : se réabonne puis rappelle `register_push_subscription`.
- **Contraintes iOS** : Web Push n'est disponible qu'en **PWA installée sur l'écran d'accueil** (iOS/iPadOS 16.4 et plus). L'UI détecte `display-mode: standalone` et affiche un guide d'installation avant de proposer l'activation.
- **Permission** : demandée **uniquement après un geste explicite** (bouton « Activer les rappels »), jamais au chargement.

### 11.3 Chaîne d'envoi des notifications
1. **Planification** : Supabase Cron (`pg_cron` + `pg_net`) appelle l'Edge Function `send-expiry-notifications` toutes les 15 minutes (le secret d'appel est stocké dans Vault). Alternative équivalente : Vercel Cron vers une route protégée.
2. **Réservation** : l'Edge Function (clé `service_role`) appelle `claim_due_notifications(now())`. Pour chaque membre avec notifications actives et au moins un abonnement push, quand **l'heure locale du foyer** est passée au-delà de son `notify_time`, la fonction sélectionne les aliments actifs dont `expiry_date - today` fait partie de ses `offsets`, puis **insère** les lignes `notification_logs` (`ON CONFLICT DO NOTHING`) et **ne renvoie que les lignes réellement insérées**.
3. **Regroupement** : une seule notification par utilisateur et par foyer et par passage (« 3 aliments expirent demain : yaourts, poulet… »), pour éviter le spam.
4. **Envoi** : bibliothèque Web Push compatible Deno (signature VAPID ; clés en secrets de fonction). Les statuts sont mis à jour à `sent` ou `failed` dans `notification_logs`. Réponse `404` ou `410` : suppression de l'abonnement. Autre échec : `failure_count + 1` (abonnement supprimé au-delà de 5 échecs).
5. **Anti-doublon** : contrainte `UNIQUE (food_id, user_id, offset_days, expiry_date)`. `expiry_date` en fait partie pour qu'une **date corrigée** relance un cycle J-3 à J propre, sans jamais envoyer deux fois la même échéance. Une erreur transitoire peut être retentée en supprimant la ligne `failed` (décision de l'Edge Function).
6. **Rattrapage** : un aliment ajouté à 20 h, qui expire le lendemain, déclenche le rappel J-1 au passage suivant (l'heure locale est déjà au-delà de `notify_time`). C'est le comportement voulu.

---

## 12. Schéma de données

### 12.1 Diagramme

```mermaid
erDiagram
  AUTH_USERS ||--|| PROFILES : "trigger on_auth_user_created"
  PROFILES ||--o{ HOUSEHOLD_MEMBERS : "est membre"
  HOUSEHOLDS ||--o{ HOUSEHOLD_MEMBERS : "a"
  HOUSEHOLDS ||--|| HOUSEHOLD_SETTINGS : "a"
  HOUSEHOLD_MEMBERS ||--|| NOTIFICATION_PREFERENCES : "a"
  HOUSEHOLDS ||--o{ HOUSEHOLD_INVITATIONS : "émet"
  HOUSEHOLDS ||--o{ FOOD_CATEGORIES : "catégories perso (NULL = globales)"
  HOUSEHOLDS ||--o{ CONSERVATION_RULES : "surcharges (NULL = globales)"
  FOOD_CATEGORIES ||--o{ CONSERVATION_RULES : "règle par catégorie"
  HOUSEHOLDS ||--o{ FOODS : "contient"
  FOOD_CATEGORIES ||--o{ FOODS : "classe"
  FOODS ||--o| PREPARED_MEALS : "kind = prepared_meal"
  CONSERVATION_RULES ||--o{ PREPARED_MEALS : "règle appliquée"
  PREPARED_MEALS ||--o{ PREPARED_MEAL_INGREDIENTS : "composé de"
  FOODS ||--o{ PREPARED_MEAL_INGREDIENTS : "utilisé comme"
  FOODS ||--o{ FOOD_CONSUMPTIONS : "historique"
  PREPARED_MEALS ||--o{ FOOD_CONSUMPTIONS : "used_in_meal"
  PROFILES ||--o{ NOTIFICATION_SUBSCRIPTIONS : "appareils"
  FOODS ||--o{ NOTIFICATION_LOGS : "rappels"
  PROFILES ||--o{ NOTIFICATION_LOGS : "destinataire"

  PROFILES {
    uuid id PK
    text display_name
    text timezone
    uuid last_household_id FK
  }
  HOUSEHOLDS {
    uuid id PK
    text name
    text timezone
    uuid created_by FK
  }
  HOUSEHOLD_MEMBERS {
    uuid household_id PK
    uuid user_id PK
    household_role role
    timestamptz joined_at
  }
  HOUSEHOLD_INVITATIONS {
    uuid id PK
    uuid household_id FK
    text code UK
    timestamptz expires_at
    int max_uses
    int use_count
    timestamptz revoked_at
  }
  HOUSEHOLD_SETTINGS {
    uuid household_id PK
    int soon_threshold_days
    int_array default_notify_offsets
    time default_notify_time
  }
  NOTIFICATION_PREFERENCES {
    uuid household_id PK
    uuid user_id PK
    bool enabled
    int_array offsets
    time notify_time
  }
  FOOD_CATEGORIES {
    uuid id PK
    uuid household_id FK
    text slug
    text name
    text icon
  }
  CONSERVATION_RULES {
    uuid id PK
    uuid household_id FK
    uuid category_id FK
    prepared_meal_type meal_type
    storage_location storage
    int shelf_life_days
  }
  FOODS {
    uuid id PK
    uuid household_id FK
    uuid category_id FK
    text name
    numeric quantity
    date expiry_date
    expiry_source expiry_source
    food_kind kind
    food_status status
  }
  PREPARED_MEALS {
    uuid id PK
    uuid food_id FK
    prepared_meal_type meal_type
    date prepared_at
    uuid rule_id FK
    date computed_expiry_date
  }
  PREPARED_MEAL_INGREDIENTS {
    uuid id PK
    uuid prepared_meal_id FK
    uuid food_id FK
    text food_name
    numeric quantity_used
    date ingredient_expiry_date
  }
  FOOD_CONSUMPTIONS {
    uuid id PK
    uuid food_id FK
    text food_name
    consumption_action action
    numeric quantity
    uuid prepared_meal_id FK
    uuid user_id FK
    timestamptz occurred_at
  }
  NOTIFICATION_SUBSCRIPTIONS {
    uuid id PK
    uuid user_id FK
    text endpoint UK
    text p256dh
    text auth
  }
  NOTIFICATION_LOGS {
    uuid id PK
    uuid food_id FK
    uuid user_id FK
    int offset_days
    date expiry_date
    notification_status status
  }
```

### 12.2 Tables et écarts par rapport à la proposition initiale

| Table | Rôle | Remarques |
|---|---|---|
| `profiles` | Profil 1-1 avec `auth.users` | Créé par trigger. `last_household_id` sert à rouvrir le dernier foyer. |
| `households` | Foyer | `timezone` IANA validée. `created_by` en `ON DELETE SET NULL` : un foyer partagé survit à la suppression du compte de son créateur. |
| `household_members` | Appartenance + rôle | PK `(household_id, user_id)`. Aucune insertion directe par le client : entrée uniquement via création de foyer (trigger) ou code d'invitation (RPC). |
| **`household_invitations`** *(ajoutée)* | Codes et liens d'invitation | Voir §14. |
| `household_settings` | Valeurs par défaut du foyer | Seuil « bientôt » et délais/horaire **par défaut** recopiés pour chaque nouveau membre. |
| **`notification_preferences`** *(ajoutée)* | Réglages de rappel **par membre et par foyer** | Activation, délais (0 à 14 jours, au plus 8 valeurs), horaire. FK vers `household_members`, supprimée en cascade au départ du membre. |
| `food_categories` | Catégories | `household_id NULL` = globale (seed). Unicité `NULLS NOT DISTINCT (household_id, slug)` (Postgres 15). Icône = nom Lucide. |
| **`conservation_rules`** *(ajoutée)* | Durées de conservation | Ciblage **exclusif** catégorie **ou** type de plat, par lieu de stockage. Surcharges par foyer. |
| `foods` | Aliments **et plats préparés** | `expiry_source` distingue DLC ou DDM emballage, estimation par règle, saisie manuelle. `status` + `closed_at` cohérents (CHECK). |
| `prepared_meals` | Métadonnées d'un plat | 1-1 avec sa ligne `foods`. Garde `computed_expiry_date` et un instantané de la règle, même si l'utilisateur modifie ensuite la date effective (`foods.expiry_date`). |
| `prepared_meal_ingredients` | Lien plat ↔ ingrédients | **Instantané** (nom, catégorie, quantité utilisée, date et origine de la date de l'ingrédient) : l'historique reste lisible même si l'aliment d'origine est supprimé (`food_id` passe à NULL via `ON DELETE SET NULL (food_id)`). |
| `food_consumptions` | Historique append-only | Actions `consumed`, `discarded` (gaspillage), `used_in_meal`. Instantané du nom. Pas d'écriture client directe. |
| `notification_subscriptions` | Abonnements Web Push par appareil | `endpoint` unique. La RPC réattribue l'endpoint si un autre compte se connecte sur le même navigateur. |
| `notification_logs` | Journal et anti-doublon | `UNIQUE (food_id, user_id, offset_days, expiry_date)`. |
| Vue `foods_with_urgency` | Aliments actifs + `days_left` + `urgency` | `security_invoker = true` : la RLS de l'appelant s'applique. Pratique pour un rendu serveur ou un débogage ; le client recalcule localement pour le temps réel. |

**Intégrité inter-foyers** : `foods` expose `UNIQUE (household_id, id)`, et les tables dépendantes y font référence par **FK composite** (`(household_id, food_id)`). Un ingrédient ou une consommation ne peut donc **physiquement** pas pointer vers un aliment d'un autre foyer. Les catégories, qui peuvent être globales, sont contrôlées par le trigger `check_category_scope`.

**Triggers** : `updated_at` partout où c'est utile ; profil à l'inscription ; paramètres + membership owner à la création d'un foyer ; préférences de notification à l'arrivée d'un membre ; interdiction de rétrograder le dernier owner ; après départ d'un membre, promotion du plus ancien membre si plus aucun owner, ou suppression du foyer devenu vide ; passage automatique d'une date « estimée » à `manual` quand l'utilisateur la corrige.

---

## 13. Plats préparés et règles de conservation

### 13.1 Déroulé de `create_prepared_meal` (une seule transaction)
1. Contrôles : utilisateur authentifié, membre du foyer, nom non vide, 1 à 50 ingrédients sans doublon, date de préparation au plus égale à aujourd'hui (dans le fuseau du foyer).
2. Recherche de la règle `(meal_type, storage)` : **surcharge du foyer d'abord**, sinon règle globale. Calcul `computed = prepared_at + shelf_life_days`.
3. Date effective = date fournie par l'utilisateur (`expiry_source = 'manual'`) **ou** date calculée (`'estimated_rule'`).
4. Création de la ligne `foods` du plat (`kind = 'prepared_meal'`), puis de `prepared_meals`.
5. Pour chaque ingrédient, **dans un ordre déterministe** (pour éviter les interblocages) : `SELECT … FOR UPDATE` limité au foyer ; refus s'il n'est pas actif ; utilisation **totale** (statut `used_in_meal`) ou **partielle** (quantité décrémentée) ; insertion dans `prepared_meal_ingredients` et `food_consumptions` (`action = 'used_in_meal'`, `prepared_meal_id`).
6. La moindre erreur annule **tout** (aucun ingrédient retiré sans plat créé).

### 13.2 DLC d'emballage ou durée estimée après préparation
- La **DLC d'emballage** (`package_dlc`) est une date réglementaire fixée par le fabricant pour un produit **fermé**. Elle prévaut toujours pour un aliment non transformé.
- La **durée après préparation** (`estimated_rule`) part de la date de cuisson. L'UI affiche les deux informations côte à côte : « Calculée : 15/12 (règle *Volaille cuite*, 2 j) ». Si un ingrédient avait une DLC plus proche que la date calculée, l'UI le signale (« Le poulet utilisé expirait le 13/12 : prudence ») et propose d'avancer la date. La décision reste à l'utilisateur, qui peut modifier la date à tout moment (elle passe alors en `manual`).

### 13.3 Durées initiales (seed, réfrigérateur ≤ 4 °C, sauf mention)

| Type de plat | Frigo | Congélateur |
|---|---|---|
| Viande cuite | 3 j | 60 j |
| Volaille cuite | 2 j | 60 j |
| Poisson cuit | 2 j | 60 j |
| Fruits de mer cuits | 1 j | 60 j |
| Légumes cuits | 3 j | 60 j |
| Soupe / potage | 3 j | 90 j |
| Riz / céréales cuits | **1 j** (*Bacillus cereus*) | 30 j |
| Pâtes cuites | 3 j | 60 j |
| Plat à base d'oeufs | 2 j | 30 j |
| Dessert lacté / crème | 2 j | 30 j |
| Sauce maison | 3 j (mayonnaise maison : 1 j) | 90 j |
| Plat mijoté / mixte | 3 j | 90 j |
| Autre (défaut) | 2 j | 30 j |

Règles par **catégorie** (aliment entamé ou sans date imprimée) : fruits et légumes 5 j ; viande crue 2 j (hachée : le jour même) ; volaille, poisson et fruits de mer crus 1 j ; produit laitier ouvert 3 j ; fromage entamé 7 j ; oeufs 21 j (la DDM de la boîte prime) ; charcuterie entamée 3 j ; traiteur 2 j ; sauce entamée 7 j ; boisson ouverte 3 j ; pain 2 j (placard) ; surgelés 90 j (congélateur).

**Sources et limites** : valeurs choisies **en bas des fourchettes** couramment publiées par les autorités sanitaires (repères grand public de l'**ANSES** et de la DGAL en France sur la conservation des restes et la chaîne du froid ; tableaux « Leftovers / Cold Food Storage » de l'**USDA FSIS**, qui recommandent de consommer les restes sous 3 à 4 jours). **Ces durées sont indicatives et ne constituent pas une garantie sanitaire** : elles supposent un refroidissement rapide (moins de 2 h), un réfrigérateur à 4 °C au plus et une hygiène correcte. L'application affiche cet avertissement dans l'écran des règles et lors de la création d'un plat. Un owner peut **raccourcir ou allonger** une durée pour son foyer (surcharge), sans toucher aux règles globales.

---

## 14. Modèle d'invitation

- **Création** (owner uniquement) : ligne `household_invitations` avec code de **8 caractères** dans l'alphabet `A-Z` sans I/O, plus `2-9` (32 symboles, aucun caractère ambigu, 2^40 combinaisons, généré par `generate_invite_code()` à partir de l'aléa cryptographique de `gen_random_uuid()`, sans biais modulo). **Expiration** : 7 jours par défaut, 30 jours au maximum (CHECK). `max_uses` facultatif (1 à 50). Révocation via `revoked_at`.
- **Partage** : lien `https://<app>/join/ABCD2345` (Web Share API sur mobile) ou code saisi à la main (tirets et espaces tolérés, casse ignorée).
- **Aperçu** : `preview_invitation(code)` renvoie seulement le nom du foyer, l'expiration et le nombre de membres, et seulement à un utilisateur connecté.
- **Adhésion** : `join_household_by_code(code)` verrouille l'invitation (`FOR UPDATE`, donc aucun dépassement de `max_uses` en concurrence), vérifie validité, expiration et quota, ajoute le membre (`member`), incrémente `use_count`. **Idempotent** : un membre existant n'est pas recompté.
- **Non connecté** : `/join/[code]` → `/login?next=/join/[code]` → retour automatique après authentification.
- **Anti-force brute** : espace de 2^40 codes, durée de vie courte, et limitation de débit côté Supabase Auth et API (à compléter par une limite sur la Server Action de jointure, par exemple 10 tentatives par heure et par utilisateur).
- **Droits** : `owner` gère le foyer, les membres, les invitations, les règles et les paramètres ; `member` gère les aliments, les plats, la consommation, ses catégories et ses propres préférences. Chacun peut quitter un foyer. Le dernier owner ne peut pas se rétrograder ; s'il part, le membre le plus ancien est promu ; un foyer vide est supprimé.

---

## 15. Stratégie RLS

Principes :
1. **RLS activée sur toutes les tables** ; aucune politique pour `anon` ; `REVOKE ALL` puis `GRANT` minimal (colonnes) pour `authenticated`.
2. Chaque politique se ramène à **`is_household_member(household_id)`** ou **`is_household_owner(household_id)`**, des fonctions `SECURITY DEFINER STABLE` avec `search_path = ''` et des noms qualifiés. Elles lisent `household_members` **sans repasser par sa RLS**, ce qui **élimine la récursion** et garde des politiques courtes.
3. `auth.uid()` est écrit `(select auth.uid())` dans les politiques (évalué une fois par requête et non par ligne).
4. Les écritures sensibles passent par des **RPC `SECURITY DEFINER`** qui **revérifient explicitement** l'appartenance (elles contournent la RLS par construction). Leur `EXECUTE` est retiré à `PUBLIC` et `anon`, puis accordé à `authenticated`. `claim_due_notifications` est réservée à `service_role`.
5. Les vues sont en `security_invoker`, pour ne jamais contourner la RLS.

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| profiles | soi + membres d'un foyer commun | trigger | soi (colonnes limitées) | via `auth.users` |
| households | membre | `created_by = uid` (préférer la RPC) | owner | owner |
| household_members | membre du foyer | ✗ (trigger / RPC) | owner (`role`) | soi (quitter) ou owner |
| household_invitations | owner | owner | owner (`revoked_at`) | owner |
| household_settings | membre | trigger | owner | cascade |
| notification_preferences | soi | trigger | soi | cascade |
| food_categories | globales + membre | membre (foyer non NULL) | membre | membre |
| conservation_rules | globales + membre | owner (foyer non NULL) | owner | owner |
| foods | membre | membre, `added_by = uid` | membre (colonnes limitées) | membre |
| prepared_meals | membre | RPC | ✗ | cascade via foods |
| prepared_meal_ingredients | membre | RPC | ✗ | cascade |
| food_consumptions | membre | RPC | ✗ | ✗ |
| notification_subscriptions | soi | RPC | RPC | soi |
| notification_logs | soi (et encore membre) | service_role | service_role | cascade |

Tests à écrire à l'étape d'implémentation (pgTAP via `supabase test db`) : un utilisateur A ne voit ni ne modifie rien du foyer de B (pour chaque table) ; un `member` ne peut pas créer d'invitation ; impossible de changer `status` ou `household_id` d'un aliment par `UPDATE` direct ; `create_prepared_meal` refuse un ingrédient d'un autre foyer ; deux exécutions concurrentes de `claim_due_notifications` ne renvoient jamais la même ligne.

---

## 16. Sécurité, performance et exploitation

- **Clés** : seule la clé publishable/anon est exposée au navigateur. `service_role` et la clé privée VAPID restent dans les secrets de l'Edge Function. La clé publique VAPID est dans `NEXT_PUBLIC_VAPID_PUBLIC_KEY`.
- **En-têtes** : CSP (connect-src vers le domaine Supabase, wss pour Realtime), `Referrer-Policy`, `Permissions-Policy`.
- **Index** : index partiel `foods (household_id, expiry_date) WHERE status = 'active'` pour le tableau de bord ; index sur toutes les FK ; historique paginé par `(household_id, occurred_at desc)`.
- **Environnements** : Supabase local (CLI) pour le développement, projet de préproduction, production ; migrations versionnées appliquées par CI (`supabase db push`) ; previews Vercel branchées sur la préproduction.
- **Observabilité** : `notification_logs` (taux d'échec), journaux des Edge Functions, Vercel Analytics.

## 17. Risques et points ouverts

| Sujet | Risque | Mitigation / décision à prendre |
|---|---|---|
| Web Push sur iOS | Nécessite une PWA installée | Parcours d'installation guidé ; rappels visibles dans l'application quoi qu'il arrive. |
| Événements `DELETE` Realtime non filtrés | Bruit côté client | Ignorer les ids inconnus (déjà prévu) ; Broadcast si besoin. |
| Hors ligne | Pas de file d'écritures hors ligne en v1 | UI optimiste + message « hors ligne » ; Background Sync / Serwist envisageable en v2. |
| Annulation d'un plat préparé | Non prévue en v1 | RPC future `undo_prepared_meal` (restaure les ingrédients depuis `prepared_meal_ingredients`). |
| Quantités décimales | Arrondi à 2 décimales | Quantités saisies au pas de 0,5 ou en unités entières dans l'UI. |
| Règles de conservation | Responsabilité sanitaire | Avertissement explicite, durées prudentes, la DLC fabricant prime. |
