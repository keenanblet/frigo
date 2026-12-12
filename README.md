# Frigo

PWA mobile-first pour gérer le réfrigérateur partagé d'un foyer : ce qu'il faut manger en premier, rappels avant péremption, plats préparés, historique.

Stack : Next.js 16 (App Router, Turbopack, `cacheComponents`), React 19, TypeScript, Tailwind CSS v4, Supabase (Postgres + RLS, Auth, Realtime), Lucide, React Hook Form + Zod, déploiement Vercel.

Conception : [`docs/conception/`](docs/conception) (identité, architecture, notifications, UX). Le schéma de référence est [`supabase/migrations/20261212000000_init.sql`](supabase/migrations/20261212000000_init.sql).

## Prérequis

- Node.js 20.9 ou plus récent, npm
- Un projet [Supabase](https://supabase.com) (offre gratuite suffisante)
- La [CLI Supabase](https://supabase.com/docs/guides/local-development/cli/getting-started), facultative mais recommandée (`npx supabase …` fonctionne aussi)

## 1. Créer le projet Supabase

1. Sur supabase.com : **New project**, région proche des utilisateurs (ex. Paris `eu-west-3`).
2. Récupérer dans **Project Settings > API** : l'URL du projet, la clé **publishable** (ou `anon`) et la clé **service_role**.
3. Dans **Authentication > URL Configuration**, ajouter `http://localhost:3000` (et plus tard l'URL Vercel) au *Site URL* et aux *Redirect URLs* (`…/auth/callback`).

## 2. Appliquer la migration

Avec la CLI :

```bash
npx supabase login
npx supabase link --project-ref <ref-du-projet>
npx supabase db push
```

Sans CLI : ouvrir **SQL Editor**, coller le contenu de `supabase/migrations/20261212000000_init.sql` et l'exécuter.

Après chaque migration, régénérer les types (projet lié) :

```bash
npm run db:types
```

`src/lib/database.types.ts` est pour l'instant écrit à la main au même format.

## 3. Variables d'environnement

```bash
cp .env.example .env.local
```

| Variable | Rôle |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | URL du projet Supabase |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Clé publique (ou `NEXT_PUBLIC_SUPABASE_ANON_KEY`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Serveur uniquement (contourne la RLS) |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push (`npx web-push generate-vapid-keys`) |
| `CRON_SECRET` | Authentifie l'appel de la tâche d'envoi des rappels |

Sans les variables Supabase, l'application se construit et démarre quand même : toutes les pages redirigent vers `/login`, qui affiche « Configuration manquante ».

## 4. Développement

```bash
npm install
npm run dev        # http://localhost:3000
npm run lint
npm test             # parseur de saisie et catalogue (node --test, Node 22.15+)
npm run build
npm run icons      # régénère les PNG de public/icons depuis les SVG (sharp)
```

## 5. Déploiement Vercel

1. Importer le dépôt dans Vercel (framework détecté automatiquement, *Root Directory* = `frigo` si le dépôt contient d'autres dossiers).
2. Renseigner les variables d'environnement ci-dessus (Production et Preview).
3. Déployer, puis ajouter l'URL de production dans les *Redirect URLs* de Supabase Auth.

Aucun `vercel.json` n'est nécessaire : les rappels sont planifiés côté Supabase (`pg_cron` + Edge Function, voir `docs/conception/03-notifications.md`).

## 6. Notifications push et PWA

Chaîne complète : `pg_cron` (toutes les 15 min) → `pg_net` → Edge Function `send-expiry-notifications` → `claim_due_notifications()` (réserve les rappels dus, sans doublon) → Web Push → service worker `public/sw.js` → notification. Une seule notification regroupée par utilisateur, par foyer et par jour ; un échec transitoire est retenté au plus 2 fois le même jour (« Tes lardons arrivent à expiration demain », « 3 aliments à consommer bientôt : … »).

### 6.1 Clés VAPID (une seule fois)

```bash
npm run vapid          # = npx web-push generate-vapid-keys
```

- *Public Key* → `NEXT_PUBLIC_VAPID_PUBLIC_KEY` (Vercel + `.env.local`) **et** secret `VAPID_PUBLIC_KEY` de la fonction.
- *Private Key* → secret `VAPID_PRIVATE_KEY` de la fonction uniquement.
- Ne jamais régénérer la paire en production : tous les abonnements existants deviendraient invalides.

### 6.2 Secrets de l'Edge Function et déploiement

```bash
openssl rand -hex 32   # => valeur de CRON_SECRET

npx supabase secrets set \
  VAPID_PUBLIC_KEY='<clé publique>' \
  VAPID_PRIVATE_KEY='<clé privée>' \
  VAPID_SUBJECT='mailto:contact@exemple.fr' \
  CRON_SECRET='<secret>' \
  APP_URL='https://<app>.vercel.app'

npx supabase functions deploy send-expiry-notifications --no-verify-jwt
```

`SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY` sont injectées automatiquement. `APP_URL` est facultatif : avec lui, le message utilise le format *Declarative Web Push* (Safari 18.4+, affiché même si le service worker ne tourne pas) avec une URL absolue. `verify_jwt = false` est aussi déclaré dans `supabase/config.toml` : l'appel est authentifié par le header `x-cron-secret`, comparé en temps constant.

### 6.3 Planification (Vault + pg_cron)

La migration `20261212000100_notifications_cron.sql` (appliquée par `supabase db push`) active `pg_cron` et `pg_net` et planifie l'envoi toutes les 15 min ainsi qu'un nettoyage quotidien. Il reste à créer les deux secrets Vault, une seule fois, dans le **SQL Editor** :

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<même valeur que CRON_SECRET>', 'cron_secret');
-- pour modifier plus tard : select vault.update_secret(id, '<nouvelle valeur>') from vault.secrets where name = 'cron_secret';
```

En local (`supabase start`), `project_url` doit être joignable depuis le conteneur Postgres : `http://host.docker.internal:54321` (ou `http://kong:8000`), et la fonction se sert avec `npx supabase functions serve send-expiry-notifications --no-verify-jwt --env-file supabase/functions/.env`.

Tester / superviser :

```sql
select private.invoke_send_expiry_notifications();                 -- envoi immédiat
select * from cron.job_run_details order by start_time desc limit 20;
select status_code, content from net._http_response order by created desc limit 10;
select status, error, count(*) from public.notification_digests group by 1, 2;
```

### 6.4 Côté application

- `public/sw.js` (écrit à la main) : cache versionné des assets statiques, page `/offline` pour les navigations hors ligne, aucune mise en cache des pages, de `/api`, `/auth` ni de Supabase ; gestion de `push` (formats classique et Declarative Web Push), `notificationclick` et `pushsubscriptionchange`.
- Le SW est enregistré automatiquement en production (`<ServiceWorkerRegistrar />` dans le layout racine), en développement seulement avec `NEXT_PUBLIC_ENABLE_SW=true` ou à l'activation des notifications. Une nouvelle version du SW est proposée par un toast « Mettre à jour ».
- `<NotificationSettings />` (`src/components/notifications`) et `<InstallPrompt />` (`src/components/pwa`) se montent dans Paramètres. Sur iPhone/iPad, les notifications exigent d'ajouter l'app à l'écran d'accueil (iOS 16.4+).
- Lib d'envoi : [`@negrel/webpush`](https://jsr.io/@negrel/webpush) (JSR) : WebCrypto natif Deno, chiffrement standard RFC 8291 `aes128gcm`. `@pushforge/builder` a été écarté car il chiffre encore en `aesgcm` (brouillon obsolète), et `npm:web-push` dépend de la compatibilité Node de Deno (`crypto.createECDH`, `https`), déjà source de pannes dans le runtime Edge.

## Structure

```
src/
├─ proxy.ts                  # convention Next 16 (ex-middleware) : session + redirection /login
├─ app/
│  ├─ layout.tsx             # polices, viewport (safe areas), ToastProvider
│  ├─ manifest.ts            # Web App Manifest
│  ├─ (auth)/login/          # connexion
│  └─ (app)/                 # écrans connectés + barre de navigation (5 onglets)
│     ├─ page.tsx            # Accueil  /
│     ├─ frigo/              # Mon frigo  /frigo
│     ├─ ajouter/            # Ajouter  /ajouter
│     ├─ historique/         # Historique  /historique
│     └─ parametres/         # Paramètres  /parametres
├─ components/
│  ├─ ui/                    # Button, Input, Chip, DateChip, Sheet, Toast, Skeleton, EmptyState, PageHeader
│  └─ layout/bottom-nav.tsx
└─ lib/
   ├─ supabase/              # client.ts, server.ts, proxy.ts, admin.ts, env.ts
   ├─ database.types.ts      # types de la base
   └─ dates.ts               # dates dans le fuseau du foyer, urgence, libellés
```

> **Cache Components** est activé (`next.config.ts`) : un composant serveur qui lit les cookies (client Supabase serveur) doit être placé derrière un `<Suspense>`, ou le segment doit exporter `export const instant = false`.
