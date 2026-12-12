-- =============================================================================
-- Frigo PWA - Migration initiale
-- Cible : Supabase (Postgres 15+). Une seule migration, idempotente sur une base vide.
--
-- Principes :
--   * Tout est rattaché à un foyer (household). Aucun accès cross-foyer (RLS).
--   * Les fonctions d'aide RLS sont SECURITY DEFINER + search_path = '' pour
--     éviter la récursion RLS sur household_members et le détournement de search_path.
--   * Les écritures "métier" (consommer, plat préparé, rejoindre un foyer) passent
--     par des RPC transactionnelles ; les écritures directes sont limitées par
--     des GRANT au niveau colonne + RLS.
--   * Les dates de péremption sont des `date` (sans heure). Le "jour courant" est
--     calculé dans le fuseau du foyer (households.timezone).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 0. Extensions
-- -----------------------------------------------------------------------------
-- gen_random_uuid() est natif depuis Postgres 13 ; pgcrypto est conservé pour
-- d'éventuels besoins futurs (hash, digest). Supabase l'installe dans `extensions`.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- 1. Types énumérés
-- -----------------------------------------------------------------------------
create type public.household_role as enum ('owner', 'member');

-- Cycle de vie d'un aliment
create type public.food_status as enum ('active', 'consumed', 'discarded', 'used_in_meal');

-- Aliment "brut" ou plat préparé (un plat est aussi un aliment du frigo)
create type public.food_kind as enum ('item', 'prepared_meal');

-- Origine de la date limite
--   package_dlc    : DLC imprimée sur l'emballage ("à consommer jusqu'au")
--   package_ddm    : DDM imprimée ("à consommer de préférence avant")
--   estimated_rule : durée estimée via une règle de conservation
--   manual         : date saisie / corrigée par l'utilisateur
create type public.expiry_source as enum ('package_dlc', 'package_ddm', 'estimated_rule', 'manual');

create type public.storage_location as enum ('fridge', 'freezer', 'pantry');

-- Actions historisées
create type public.consumption_action as enum ('consumed', 'discarded', 'used_in_meal');

-- Types de plats pour les règles de conservation
create type public.prepared_meal_type as enum (
  'cooked_meat',        -- viande cuite (boeuf, porc, agneau)
  'cooked_poultry',     -- volaille cuite
  'cooked_fish',        -- poisson cuit
  'seafood',            -- fruits de mer cuits
  'cooked_vegetables',  -- légumes cuits
  'soup',               -- soupe, potage, bouillon
  'cooked_rice',        -- riz / céréales cuites
  'cooked_pasta',       -- pâtes cuites
  'egg_dish',           -- plat à base d'oeufs (quiche, omelette)
  'dairy_dessert',      -- dessert lacté / crème maison
  'sauce',              -- sauce maison
  'mixed_dish',         -- plat mijoté / mixte
  'other'               -- autre (règle par défaut la plus prudente)
);

create type public.notification_status as enum ('pending', 'sent', 'failed');

-- -----------------------------------------------------------------------------
-- 2. Fonctions utilitaires (sans dépendance aux tables)
-- -----------------------------------------------------------------------------

-- updated_at automatique
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Validation d'un fuseau IANA (ex. 'Europe/Paris')
create or replace function public.is_valid_timezone(p_tz text)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_tz is not null
     and exists (select 1 from pg_catalog.pg_timezone_names t where t.name = p_tz);
$$;

-- Code d'invitation : 8 caractères dans un alphabet sans ambiguïté (pas de I, O, 0, 1).
-- Aléa : octets aléatoires d'un UUID v4 (gen_random_uuid -> pg_strong_random).
-- 32 symboles => 256 % 32 = 0 => aucun biais modulo. 32^8 = 2^40 combinaisons.
create or replace function public.generate_invite_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes bytea := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
  v_positions constant int[] := array[0, 1, 2, 3, 4, 5, 9, 10]; -- on évite les octets 6 et 8 (version / variante)
  v_code text := '';
  v_pos int;
begin
  foreach v_pos in array v_positions loop
    v_code := v_code || substr(v_alphabet, (get_byte(v_bytes, v_pos) % 32) + 1, 1);
  end loop;
  return v_code;
end;
$$;

-- -----------------------------------------------------------------------------
-- 3. Tables
-- -----------------------------------------------------------------------------

-- 3.1 Profils (1-1 avec auth.users)
create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  display_name       text not null default '' check (char_length(display_name) <= 80),
  avatar_url         text check (avatar_url is null or char_length(avatar_url) <= 2048),
  timezone           text not null default 'Europe/Paris',
  last_household_id  uuid, -- FK ajoutée après la création de households
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- 3.2 Foyers
create table public.households (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  timezone    text not null default 'Europe/Paris',
  -- SET NULL (et non CASCADE) : un foyer partagé survit à la suppression du compte de son créateur
  created_by  uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.profiles
  add constraint profiles_last_household_fk
  foreign key (last_household_id) references public.households (id) on delete set null;

-- 3.3 Membres d'un foyer
create table public.household_members (
  household_id  uuid not null references public.households (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  role          public.household_role not null default 'member',
  joined_at     timestamptz not null default now(),
  primary key (household_id, user_id)
);

-- 3.4 Invitations (code / lien avec expiration)
create table public.household_invitations (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  code          text not null default public.generate_invite_code(),
  created_by    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default (now() + interval '7 days'),
  max_uses      int check (max_uses is null or max_uses between 1 and 50),
  use_count     int not null default 0 check (use_count >= 0),
  revoked_at    timestamptz,
  constraint household_invitations_code_key unique (code),
  constraint household_invitations_code_format check (code ~ '^[A-HJ-NP-Z2-9]{8}$'),
  constraint household_invitations_expiry_window
    check (expires_at > created_at and expires_at <= created_at + interval '30 days')
);

-- 3.5 Paramètres du foyer (valeurs par défaut partagées)
create table public.household_settings (
  household_id            uuid primary key references public.households (id) on delete cascade,
  soon_threshold_days     int not null default 3 check (soon_threshold_days between 1 and 14),
  default_notify_offsets  int[] not null default '{3,2,1,0}',
  default_notify_time     time not null default '09:00',
  updated_at              timestamptz not null default now(),
  constraint household_settings_offsets_valid check (
    cardinality(default_notify_offsets) <= 8
    and array_position(default_notify_offsets, null) is null
    and 0 <= all (default_notify_offsets)
    and 14 >= all (default_notify_offsets)
  )
);

-- 3.6 Préférences de notification par membre et par foyer
-- (chacun choisit ses délais / son horaire, éventuellement différents selon le foyer)
create table public.notification_preferences (
  household_id  uuid not null,
  user_id       uuid not null,
  enabled       boolean not null default true,
  offsets       int[] not null default '{3,2,1,0}',
  notify_time   time not null default '09:00',
  updated_at    timestamptz not null default now(),
  primary key (household_id, user_id),
  foreign key (household_id, user_id)
    references public.household_members (household_id, user_id) on delete cascade,
  constraint notification_preferences_offsets_valid check (
    cardinality(offsets) <= 8
    and array_position(offsets, null) is null
    and 0 <= all (offsets)
    and 14 >= all (offsets)
  )
);

-- 3.7 Catégories (globales si household_id IS NULL, sinon propres au foyer)
create table public.food_categories (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid references public.households (id) on delete cascade,
  slug          text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 40),
  name          text not null check (char_length(btrim(name)) between 1 and 40),
  icon          text not null default 'package', -- nom d'icône Lucide (kebab-case)
  sort_order    int not null default 100,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint food_categories_slug_key unique nulls not distinct (household_id, slug)
);

-- 3.8 Règles de conservation (par catégorie OU par type de plat, et par lieu de stockage)
create table public.conservation_rules (
  id               uuid primary key default gen_random_uuid(),
  household_id     uuid references public.households (id) on delete cascade, -- NULL = règle globale
  category_id      uuid references public.food_categories (id) on delete cascade,
  meal_type        public.prepared_meal_type,
  storage          public.storage_location not null default 'fridge',
  shelf_life_days  int not null check (shelf_life_days between 0 and 365),
  label            text not null check (char_length(label) <= 120),
  source           text check (source is null or char_length(source) <= 200),
  notes            text check (notes is null or char_length(notes) <= 500),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint conservation_rules_target_xor check ((category_id is null) <> (meal_type is null)),
  constraint conservation_rules_unique_target
    unique nulls not distinct (household_id, category_id, meal_type, storage)
);

-- 3.9 Aliments (y compris les plats préparés, kind = 'prepared_meal')
create table public.foods (
  id             uuid primary key default gen_random_uuid(),
  household_id   uuid not null references public.households (id) on delete cascade,
  category_id    uuid references public.food_categories (id) on delete set null,
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  quantity       numeric(10, 2) check (quantity is null or quantity > 0),
  unit           text check (unit is null or char_length(unit) <= 20),
  expiry_date    date not null,
  expiry_source  public.expiry_source not null default 'package_dlc',
  storage        public.storage_location not null default 'fridge',
  kind           public.food_kind not null default 'item',
  status         public.food_status not null default 'active',
  notes          text check (notes is null or char_length(notes) <= 500),
  added_by       uuid default auth.uid() references public.profiles (id) on delete set null,
  closed_at      timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- cible des FK composites (garantit qu'un enregistrement lié appartient au même foyer)
  constraint foods_household_id_id_key unique (household_id, id),
  constraint foods_closed_consistency check ((status = 'active') = (closed_at is null))
);

-- 3.10 Plats préparés (métadonnées ; l'item "frigo" est la ligne foods associée)
create table public.prepared_meals (
  id                    uuid primary key default gen_random_uuid(),
  household_id          uuid not null references public.households (id) on delete cascade,
  food_id               uuid not null,
  meal_type             public.prepared_meal_type not null,
  storage               public.storage_location not null default 'fridge',
  prepared_at           date not null,
  rule_id               uuid references public.conservation_rules (id) on delete set null,
  rule_shelf_life_days  int,   -- instantané de la règle appliquée
  computed_expiry_date  date,  -- date calculée par la règle (la date effective est foods.expiry_date)
  created_by            uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint prepared_meals_food_id_key unique (food_id),
  constraint prepared_meals_household_id_id_key unique (household_id, id),
  constraint prepared_meals_food_fk foreign key (household_id, food_id)
    references public.foods (household_id, id) on delete cascade
);

-- 3.11 Ingrédients d'un plat (lien plat <-> aliments d'origine, avec instantané)
create table public.prepared_meal_ingredients (
  id                    uuid primary key default gen_random_uuid(),
  household_id          uuid not null references public.households (id) on delete cascade,
  prepared_meal_id      uuid not null,
  food_id               uuid, -- NULL si l'aliment d'origine a été supprimé définitivement
  food_name             text not null,
  category_id           uuid references public.food_categories (id) on delete set null,
  quantity_used         numeric(10, 2),
  unit                  text,
  ingredient_expiry_date   date,
  ingredient_expiry_source public.expiry_source,
  created_at            timestamptz not null default now(),
  constraint prepared_meal_ingredients_meal_fk foreign key (household_id, prepared_meal_id)
    references public.prepared_meals (household_id, id) on delete cascade,
  constraint prepared_meal_ingredients_food_fk foreign key (household_id, food_id)
    references public.foods (household_id, id) on delete set null (food_id)
);

-- 3.12 Historique des consommations (append-only)
create table public.food_consumptions (
  id                uuid primary key default gen_random_uuid(),
  household_id      uuid not null references public.households (id) on delete cascade,
  food_id           uuid,
  food_name         text not null,      -- instantané (survit à la suppression de l'aliment)
  category_id       uuid references public.food_categories (id) on delete set null,
  food_kind         public.food_kind not null default 'item',
  action            public.consumption_action not null,
  quantity          numeric(10, 2),
  unit              text,
  prepared_meal_id  uuid,               -- renseigné si action = 'used_in_meal'
  user_id           uuid references public.profiles (id) on delete set null,
  occurred_at       timestamptz not null default now(),
  constraint food_consumptions_food_fk foreign key (household_id, food_id)
    references public.foods (household_id, id) on delete set null (food_id),
  constraint food_consumptions_meal_fk foreign key (household_id, prepared_meal_id)
    references public.prepared_meals (household_id, id) on delete set null (prepared_meal_id)
);

-- 3.13 Abonnements Web Push (par appareil / navigateur)
create table public.notification_subscriptions (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references public.profiles (id) on delete cascade,
  endpoint       text not null check (endpoint ~ '^https://' and char_length(endpoint) <= 2048),
  p256dh         text not null check (char_length(p256dh) <= 256),
  auth           text not null check (char_length(auth) <= 64),
  user_agent     text check (user_agent is null or char_length(user_agent) <= 512),
  failure_count  int not null default 0,
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now(),
  constraint notification_subscriptions_endpoint_key unique (endpoint)
);

-- 3.14 Journal des notifications (anti-doublon)
-- L'unicité inclut expiry_date : si l'utilisateur corrige la date, le cycle de
-- rappels J-3..J repart pour la nouvelle date, sans jamais doubler pour une même date.
create table public.notification_logs (
  id            uuid primary key default gen_random_uuid(),
  household_id  uuid not null references public.households (id) on delete cascade,
  food_id       uuid not null,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  offset_days   int not null check (offset_days between 0 and 14),
  expiry_date   date not null,
  status        public.notification_status not null default 'pending',
  error         text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz,
  constraint notification_logs_dedup_key unique (food_id, user_id, offset_days, expiry_date),
  constraint notification_logs_food_fk foreign key (household_id, food_id)
    references public.foods (household_id, id) on delete cascade
);

-- -----------------------------------------------------------------------------
-- 4. Index
-- -----------------------------------------------------------------------------
create index household_members_user_idx         on public.household_members (user_id);
create index household_invitations_household_idx on public.household_invitations (household_id);
create index households_created_by_idx           on public.households (created_by);
create index food_categories_household_idx       on public.food_categories (household_id);
create index conservation_rules_category_idx     on public.conservation_rules (category_id, storage);
create index conservation_rules_meal_type_idx    on public.conservation_rules (meal_type, storage);
create index conservation_rules_household_idx    on public.conservation_rules (household_id);
-- tableau de bord : aliments actifs d'un foyer triés par date
create index foods_active_by_expiry_idx          on public.foods (household_id, expiry_date) where status = 'active';
create index foods_household_status_idx          on public.foods (household_id, status, updated_at desc);
create index foods_category_idx                  on public.foods (category_id);
create index foods_added_by_idx                  on public.foods (added_by);
create index prepared_meals_household_idx        on public.prepared_meals (household_id, prepared_at desc);
create index prepared_meals_rule_idx             on public.prepared_meals (rule_id);
create index prepared_meal_ingredients_meal_idx  on public.prepared_meal_ingredients (household_id, prepared_meal_id);
create index prepared_meal_ingredients_food_idx  on public.prepared_meal_ingredients (household_id, food_id);
create index food_consumptions_household_idx     on public.food_consumptions (household_id, occurred_at desc);
create index food_consumptions_food_idx          on public.food_consumptions (household_id, food_id);
create index food_consumptions_meal_idx          on public.food_consumptions (household_id, prepared_meal_id);
create index food_consumptions_user_idx          on public.food_consumptions (user_id);
create index notification_subscriptions_user_idx on public.notification_subscriptions (user_id);
create index notification_logs_user_idx          on public.notification_logs (user_id, created_at desc);
create index notification_logs_food_idx          on public.notification_logs (household_id, food_id);

-- -----------------------------------------------------------------------------
-- 5. Fonctions d'aide RLS (SECURITY DEFINER : contournent la RLS de
--    household_members => pas de récursion infinie dans les policies)
-- -----------------------------------------------------------------------------
create or replace function public.is_household_member(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
  );
$$;

create or replace function public.is_household_owner(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members m
    where m.household_id = p_household_id
      and m.user_id = auth.uid()
      and m.role = 'owner'
  );
$$;

create or replace function public.shares_household_with(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.household_members a
    join public.household_members b on b.household_id = a.household_id
    where a.user_id = auth.uid()
      and b.user_id = p_user_id
  );
$$;

-- -----------------------------------------------------------------------------
-- 6. Fonctions de triggers
-- -----------------------------------------------------------------------------

-- 6.1 Création automatique du profil à l'inscription (auth.users)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text := new.raw_user_meta_data ->> 'timezone';
begin
  if not public.is_valid_timezone(v_tz) then
    v_tz := 'Europe/Paris';
  end if;

  insert into public.profiles (id, display_name, avatar_url, timezone)
  values (
    new.id,
    left(coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ), 80),
    new.raw_user_meta_data ->> 'avatar_url',
    v_tz
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 6.2 Validation des fuseaux horaires
create or replace function public.validate_timezone()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.is_valid_timezone(new.timezone) then
    raise exception 'invalid_timezone: %', new.timezone using errcode = '22023';
  end if;
  return new;
end;
$$;

-- 6.3 À la création d'un foyer : paramètres par défaut + membership owner
create or replace function public.handle_new_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.household_settings (household_id)
  values (new.id)
  on conflict (household_id) do nothing;

  insert into public.household_members (household_id, user_id, role)
  values (new.id, new.created_by, 'owner')
  on conflict (household_id, user_id) do update set role = 'owner';

  return new;
end;
$$;

-- 6.4 À l'ajout d'un membre : préférences de notification initialisées
--     à partir des valeurs par défaut du foyer
create or replace function public.handle_new_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notification_preferences (household_id, user_id, enabled, offsets, notify_time)
  select new.household_id,
         new.user_id,
         true,
         coalesce(s.default_notify_offsets, '{3,2,1,0}'::int[]),
         coalesce(s.default_notify_time, '09:00'::time)
  from (select 1) as one
  left join public.household_settings s on s.household_id = new.household_id
  on conflict (household_id, user_id) do nothing;

  return new;
end;
$$;

-- 6.5 Interdit de rétrograder le dernier owner
create or replace function public.prevent_last_owner_demotion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner' and new.role <> 'owner' and not exists (
    select 1
    from public.household_members m
    where m.household_id = old.household_id
      and m.role = 'owner'
      and m.user_id <> old.user_id
  ) then
    raise exception 'last_owner_cannot_be_demoted' using errcode = '23514';
  end if;
  return new;
end;
$$;

-- 6.6 Après départ / retrait d'un membre :
--     - foyer vide => supprimé
--     - plus aucun owner => le membre le plus ancien est promu owner
create or replace function public.handle_member_removed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_next uuid;
begin
  -- Suppression en cascade du foyer lui-même : rien à faire
  if not exists (select 1 from public.households h where h.id = old.household_id) then
    return old;
  end if;

  if not exists (select 1 from public.household_members m where m.household_id = old.household_id) then
    delete from public.households h where h.id = old.household_id;
    return old;
  end if;

  if not exists (
    select 1 from public.household_members m
    where m.household_id = old.household_id and m.role = 'owner'
  ) then
    select m.user_id into v_next
    from public.household_members m
    where m.household_id = old.household_id
    order by m.joined_at, m.user_id
    limit 1;

    update public.household_members m
    set role = 'owner'
    where m.household_id = old.household_id
      and m.user_id = v_next;
  end if;

  return old;
end;
$$;

-- 6.7 Une catégorie référencée doit être globale ou appartenir au même foyer
create or replace function public.check_category_scope()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.category_id is not null and not exists (
    select 1
    from public.food_categories c
    where c.id = new.category_id
      and (c.household_id is null or c.household_id = new.household_id)
  ) then
    raise exception 'category_out_of_scope' using errcode = '23503';
  end if;
  return new;
end;
$$;

-- 6.8 Cohérence des aliments à la mise à jour
create or replace function public.foods_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Une date "estimée" corrigée à la main devient "manual"
  if new.expiry_date is distinct from old.expiry_date
     and new.expiry_source = old.expiry_source
     and old.expiry_source = 'estimated_rule' then
    new.expiry_source := 'manual';
  end if;

  -- closed_at suit le statut
  if new.status <> old.status then
    new.closed_at := case when new.status = 'active' then null else coalesce(new.closed_at, now()) end;
  end if;

  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Triggers
-- -----------------------------------------------------------------------------
create trigger profiles_set_updated_at        before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger households_set_updated_at      before update on public.households
  for each row execute function public.set_updated_at();
create trigger household_settings_set_updated_at before update on public.household_settings
  for each row execute function public.set_updated_at();
create trigger notification_preferences_set_updated_at before update on public.notification_preferences
  for each row execute function public.set_updated_at();
create trigger food_categories_set_updated_at before update on public.food_categories
  for each row execute function public.set_updated_at();
create trigger conservation_rules_set_updated_at before update on public.conservation_rules
  for each row execute function public.set_updated_at();
create trigger foods_set_updated_at           before update on public.foods
  for each row execute function public.set_updated_at();
create trigger prepared_meals_set_updated_at  before update on public.prepared_meals
  for each row execute function public.set_updated_at();

create trigger profiles_validate_timezone
  before insert or update of timezone on public.profiles
  for each row execute function public.validate_timezone();
create trigger households_validate_timezone
  before insert or update of timezone on public.households
  for each row execute function public.validate_timezone();

create trigger households_after_insert
  after insert on public.households
  for each row execute function public.handle_new_household();

create trigger household_members_after_insert
  after insert on public.household_members
  for each row execute function public.handle_new_member();
create trigger household_members_before_update_role
  before update of role on public.household_members
  for each row execute function public.prevent_last_owner_demotion();
create trigger household_members_after_delete
  after delete on public.household_members
  for each row execute function public.handle_member_removed();

create trigger foods_check_category
  before insert or update of category_id, household_id on public.foods
  for each row execute function public.check_category_scope();
create trigger conservation_rules_check_category
  before insert or update of category_id, household_id on public.conservation_rules
  for each row execute function public.check_category_scope();
create trigger foods_before_update_consistency
  before update on public.foods
  for each row execute function public.foods_before_update();

-- -----------------------------------------------------------------------------
-- 8. Vue tableau de bord (security_invoker : la RLS des tables s'applique)
-- -----------------------------------------------------------------------------
create view public.foods_with_urgency
with (security_invoker = true)
as
select
  f.id,
  f.household_id,
  f.category_id,
  f.name,
  f.quantity,
  f.unit,
  f.expiry_date,
  f.expiry_source,
  f.storage,
  f.kind,
  f.status,
  f.notes,
  f.added_by,
  f.created_at,
  f.updated_at,
  (f.expiry_date - (now() at time zone h.timezone)::date) as days_left,
  case
    when f.expiry_date < (now() at time zone h.timezone)::date then 'expired'
    when f.expiry_date = (now() at time zone h.timezone)::date then 'today'
    when f.expiry_date - (now() at time zone h.timezone)::date <= coalesce(s.soon_threshold_days, 3) then 'soon'
    else 'ok'
  end as urgency
from public.foods f
join public.households h on h.id = f.household_id
left join public.household_settings s on s.household_id = f.household_id
where f.status = 'active';

-- -----------------------------------------------------------------------------
-- 9. RPC métier
-- -----------------------------------------------------------------------------

-- 9.1 Créer un foyer (évite le piège INSERT ... RETURNING + RLS : la membership
--     owner est créée par un trigger AFTER, donc invisible pour le RETURNING)
create or replace function public.create_household(
  p_name text,
  p_timezone text default null
)
returns public.households
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_household public.households;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  select coalesce(p_timezone, p.timezone, 'Europe/Paris') into v_tz
  from public.profiles p
  where p.id = v_uid;

  insert into public.households (name, timezone, created_by)
  values (btrim(p_name), coalesce(v_tz, 'Europe/Paris'), v_uid)
  returning * into v_household;

  update public.profiles p
  set last_household_id = v_household.id
  where p.id = v_uid;

  return v_household;
end;
$$;

-- 9.2 Prévisualiser une invitation (nom du foyer) sans en être membre
create or replace function public.preview_invitation(p_code text)
returns table (household_name text, expires_at timestamptz, member_count int)
language sql
stable
security definer
set search_path = ''
as $$
  select h.name,
         i.expires_at,
         (select count(*)::int from public.household_members m where m.household_id = h.id)
  from public.household_invitations i
  join public.households h on h.id = i.household_id
  where auth.uid() is not null
    and i.code = upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'))
    and i.revoked_at is null
    and i.expires_at > now()
    and (i.max_uses is null or i.use_count < i.max_uses);
$$;

-- 9.3 Rejoindre un foyer avec un code d'invitation
create or replace function public.join_household_by_code(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_inv public.household_invitations;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  v_code := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));

  select i.* into v_inv
  from public.household_invitations i
  where i.code = v_code
  for update;

  if not found
     or v_inv.revoked_at is not null
     or v_inv.expires_at <= now()
     or (v_inv.max_uses is not null and v_inv.use_count >= v_inv.max_uses) then
    raise exception 'invalid_or_expired_invitation' using errcode = 'P0002';
  end if;

  -- Déjà membre : idempotent, ne consomme pas d'utilisation
  if exists (
    select 1 from public.household_members m
    where m.household_id = v_inv.household_id and m.user_id = v_uid
  ) then
    return v_inv.household_id;
  end if;

  insert into public.household_members (household_id, user_id, role)
  values (v_inv.household_id, v_uid, 'member');

  update public.household_invitations i
  set use_count = i.use_count + 1
  where i.id = v_inv.id;

  update public.profiles p
  set last_household_id = v_inv.household_id
  where p.id = v_uid;

  return v_inv.household_id;
end;
$$;

-- 9.4 Consommer / jeter un aliment (total ou partiel) + historique
create or replace function public.consume_food(
  p_food_id uuid,
  p_quantity numeric default null,
  p_action public.consumption_action default 'consumed'
)
returns public.food_consumptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_food public.foods;
  v_full boolean;
  v_qty numeric;
  v_row public.food_consumptions;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_action not in ('consumed', 'discarded') then
    raise exception 'invalid_action' using errcode = '22023';
  end if;

  if p_quantity is not null and p_quantity <= 0 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;

  select f.* into v_food
  from public.foods f
  where f.id = p_food_id
    and public.is_household_member(f.household_id)
  for update;

  if not found then
    raise exception 'food_not_found' using errcode = 'P0002';
  end if;

  if v_food.status <> 'active' then
    raise exception 'food_not_active' using errcode = '22023';
  end if;

  v_full := p_quantity is null or v_food.quantity is null or p_quantity >= v_food.quantity;
  v_qty  := case when v_full then coalesce(v_food.quantity, p_quantity) else p_quantity end;

  if v_full then
    update public.foods f
    set status = (p_action::text)::public.food_status,
        closed_at = now()
    where f.id = v_food.id;
  else
    update public.foods f
    set quantity = f.quantity - p_quantity
    where f.id = v_food.id;
  end if;

  insert into public.food_consumptions
    (household_id, food_id, food_name, category_id, food_kind, action, quantity, unit, user_id)
  values
    (v_food.household_id, v_food.id, v_food.name, v_food.category_id, v_food.kind, p_action, v_qty, v_food.unit, v_uid)
  returning * into v_row;

  return v_row;
end;
$$;

-- 9.5 Créer un plat préparé à partir d'aliments (transactionnel)
--   p_ingredients : [{"food_id": "<uuid>", "quantity": 1.5}, ...] (quantity facultative ;
--                   absente ou >= quantité restante => l'aliment est entièrement utilisé)
--   p_expiry_date : surcharge utilisateur de la date calculée par la règle
--   p_meal_id     : id client facultatif de la ligne foods du plat (UI optimiste)
create or replace function public.create_prepared_meal(
  p_household_id uuid,
  p_name text,
  p_meal_type public.prepared_meal_type,
  p_ingredients jsonb,
  p_prepared_at date default null,
  p_storage public.storage_location default 'fridge',
  p_expiry_date date default null,
  p_quantity numeric default null,
  p_unit text default null,
  p_category_id uuid default null,
  p_notes text default null,
  p_meal_id uuid default null
)
returns public.prepared_meals
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_tz text;
  v_today date;
  v_prepared_at date;
  v_rule public.conservation_rules;
  v_has_rule boolean := false;
  v_computed date;
  v_expiry date;
  v_category uuid;
  v_food_id uuid;
  v_meal public.prepared_meals;
  v_item jsonb;
  v_ing_id uuid;
  v_ing public.foods;
  v_qty numeric;
  v_full boolean;
  v_used numeric;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  if p_household_id is null or not public.is_household_member(p_household_id) then
    raise exception 'household_access_denied' using errcode = '42501';
  end if;

  if p_name is null or char_length(btrim(p_name)) = 0 then
    raise exception 'name_required' using errcode = '22023';
  end if;

  if p_ingredients is null
     or jsonb_typeof(p_ingredients) <> 'array'
     or jsonb_array_length(p_ingredients) = 0 then
    raise exception 'ingredients_required' using errcode = '22023';
  end if;

  if jsonb_array_length(p_ingredients) > 50 then
    raise exception 'too_many_ingredients' using errcode = '22023';
  end if;

  if (select count(distinct e ->> 'food_id') from jsonb_array_elements(p_ingredients) as e)
     <> jsonb_array_length(p_ingredients) then
    raise exception 'duplicate_ingredient' using errcode = '22023';
  end if;

  -- Date de préparation dans le fuseau du foyer
  select h.timezone into v_tz from public.households h where h.id = p_household_id;
  v_today := (now() at time zone v_tz)::date;
  v_prepared_at := coalesce(p_prepared_at, v_today);

  if v_prepared_at > v_today then
    raise exception 'prepared_at_in_future' using errcode = '22023';
  end if;

  -- Règle de conservation : surcharge du foyer prioritaire sur la règle globale
  select r.* into v_rule
  from public.conservation_rules r
  where r.meal_type = p_meal_type
    and r.storage = p_storage
    and (r.household_id = p_household_id or r.household_id is null)
  order by r.household_id nulls last
  limit 1;
  v_has_rule := found;

  if v_has_rule then
    v_computed := v_prepared_at + v_rule.shelf_life_days;
  end if;

  v_expiry := coalesce(p_expiry_date, v_computed);

  if v_expiry is null then
    raise exception 'no_conservation_rule' using errcode = 'P0002';
  end if;

  if v_expiry < v_prepared_at then
    raise exception 'expiry_before_preparation' using errcode = '22023';
  end if;

  v_category := coalesce(
    p_category_id,
    (select c.id from public.food_categories c where c.household_id is null and c.slug = 'plats-prepares')
  );

  -- 1) Le plat en tant qu'aliment du frigo
  insert into public.foods
    (id, household_id, category_id, name, quantity, unit, expiry_date, expiry_source,
     storage, kind, status, notes, added_by)
  values
    (coalesce(p_meal_id, gen_random_uuid()), p_household_id, v_category, btrim(p_name),
     p_quantity, p_unit, v_expiry,
     case when p_expiry_date is not null then 'manual'::public.expiry_source
          else 'estimated_rule'::public.expiry_source end,
     p_storage, 'prepared_meal', 'active', p_notes, v_uid)
  returning id into v_food_id;

  -- 2) Les métadonnées du plat
  insert into public.prepared_meals
    (household_id, food_id, meal_type, storage, prepared_at, rule_id,
     rule_shelf_life_days, computed_expiry_date, created_by)
  values
    (p_household_id, v_food_id, p_meal_type, p_storage, v_prepared_at,
     case when v_has_rule then v_rule.id end,
     case when v_has_rule then v_rule.shelf_life_days end,
     v_computed, v_uid)
  returning * into v_meal;

  -- 3) Ingrédients : verrouillés, retirés (total/partiel), liés et historisés
  -- ordre déterministe des verrous (évite les interblocages entre deux plats concurrents)
  for v_item in select e from jsonb_array_elements(p_ingredients) as e order by e ->> 'food_id' loop
    v_ing_id := (v_item ->> 'food_id')::uuid;
    v_qty := nullif(v_item ->> 'quantity', '')::numeric;

    if v_qty is not null and v_qty <= 0 then
      raise exception 'invalid_quantity' using errcode = '22023';
    end if;

    select f.* into v_ing
    from public.foods f
    where f.id = v_ing_id
      and f.household_id = p_household_id
    for update;

    if not found then
      raise exception 'ingredient_not_found: %', v_ing_id using errcode = 'P0002';
    end if;

    if v_ing.status <> 'active' or v_ing.id = v_food_id then
      raise exception 'ingredient_not_active: %', v_ing_id using errcode = '22023';
    end if;

    v_full := v_qty is null or v_ing.quantity is null or v_qty >= v_ing.quantity;
    v_used := case when v_full then coalesce(v_ing.quantity, v_qty) else v_qty end;

    if v_full then
      update public.foods f
      set status = 'used_in_meal', closed_at = now()
      where f.id = v_ing.id;
    else
      update public.foods f
      set quantity = f.quantity - v_qty
      where f.id = v_ing.id;
    end if;

    insert into public.prepared_meal_ingredients
      (household_id, prepared_meal_id, food_id, food_name, category_id, quantity_used, unit,
       ingredient_expiry_date, ingredient_expiry_source)
    values
      (p_household_id, v_meal.id, v_ing.id, v_ing.name, v_ing.category_id, v_used, v_ing.unit,
       v_ing.expiry_date, v_ing.expiry_source);

    insert into public.food_consumptions
      (household_id, food_id, food_name, category_id, food_kind, action, quantity, unit,
       prepared_meal_id, user_id)
    values
      (p_household_id, v_ing.id, v_ing.name, v_ing.category_id, v_ing.kind, 'used_in_meal', v_used, v_ing.unit,
       v_meal.id, v_uid);
  end loop;

  return v_meal;
end;
$$;

-- 9.6 Suggestion de date limite pour un aliment sans date imprimée
--     (security invoker : la RLS de conservation_rules s'applique)
create or replace function public.suggest_expiry_date(
  p_household_id uuid,
  p_category_id uuid,
  p_storage public.storage_location default 'fridge',
  p_from date default null
)
returns date
language sql
stable
set search_path = ''
as $$
  select coalesce(p_from, (now() at time zone h.timezone)::date) + r.shelf_life_days
  from public.conservation_rules r
  join public.households h on h.id = p_household_id
  where r.category_id = p_category_id
    and r.storage = p_storage
    and (r.household_id = p_household_id or r.household_id is null)
  order by r.household_id nulls last
  limit 1;
$$;

-- 9.7 Enregistrer / réattribuer un abonnement Web Push à l'utilisateur courant
--     (un même navigateur peut changer de compte : l'endpoint est réattribué)
create or replace function public.register_push_subscription(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  insert into public.notification_subscriptions as s (user_id, endpoint, p256dh, auth, user_agent)
  values (v_uid, p_endpoint, p_p256dh, p_auth, p_user_agent)
  on conflict on constraint notification_subscriptions_endpoint_key do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        failure_count = 0,
        last_seen_at = now()
  returning s.id into v_id;

  return v_id;
end;
$$;

-- 9.8 (service_role uniquement) Réserver les notifications dues.
--     INSERT ... ON CONFLICT DO NOTHING RETURNING : seules les lignes réellement
--     insérées sont renvoyées => deux exécutions concurrentes ne peuvent pas
--     envoyer deux fois la même notification.
create or replace function public.claim_due_notifications(
  p_now timestamptz default now(),
  p_limit int default 1000
)
returns table (
  log_id uuid,
  user_id uuid,
  household_id uuid,
  household_name text,
  food_id uuid,
  food_name text,
  expiry_date date,
  offset_days int
)
language sql
volatile
security definer
set search_path = ''
as $$
  with due as (
    select m.user_id,
           m.household_id,
           f.id as food_id,
           f.expiry_date,
           (f.expiry_date - (p_now at time zone h.timezone)::date) as offset_days
    from public.household_members m
    join public.households h on h.id = m.household_id
    join public.notification_preferences np
      on np.household_id = m.household_id and np.user_id = m.user_id
    join public.foods f
      on f.household_id = m.household_id and f.status = 'active'
    where np.enabled
      and (p_now at time zone h.timezone)::time >= np.notify_time
      and (f.expiry_date - (p_now at time zone h.timezone)::date) = any (np.offsets)
      and exists (
        select 1 from public.notification_subscriptions s where s.user_id = m.user_id
      )
      and not exists (
        select 1 from public.notification_logs l
        where l.food_id = f.id
          and l.user_id = m.user_id
          and l.expiry_date = f.expiry_date
          and l.offset_days = (f.expiry_date - (p_now at time zone h.timezone)::date)
      )
    limit p_limit
  ),
  ins as (
    insert into public.notification_logs as l
      (household_id, food_id, user_id, offset_days, expiry_date)
    select d.household_id, d.food_id, d.user_id, d.offset_days, d.expiry_date
    from due d
    on conflict on constraint notification_logs_dedup_key do nothing
    returning l.id, l.user_id, l.household_id, l.food_id, l.expiry_date, l.offset_days
  )
  select ins.id, ins.user_id, ins.household_id, h.name, ins.food_id, f.name, ins.expiry_date, ins.offset_days
  from ins
  join public.households h on h.id = ins.household_id
  join public.foods f on f.id = ins.food_id;
$$;

-- -----------------------------------------------------------------------------
-- 10. Seed : catégories globales et règles de conservation
--     Durées volontairement PRUDENTES (bas de fourchette), inspirées des
--     recommandations générales ANSES / DGAL (France) et USDA FSIS (États-Unis).
--     Ce sont des estimations indicatives, PAS une garantie sanitaire.
--     Une DLC imprimée sur l'emballage prévaut toujours.
-- -----------------------------------------------------------------------------
insert into public.food_categories (household_id, slug, name, icon, sort_order) values
  (null, 'fruits',            'Fruits',              'apple',       10),
  (null, 'legumes',           'Légumes',             'carrot',      20),
  (null, 'viandes',           'Viandes',             'beef',        30),
  (null, 'volailles',         'Volailles',           'drumstick',   40),
  (null, 'poissons',          'Poissons',            'fish',        50),
  (null, 'fruits-de-mer',     'Fruits de mer',       'shell',       60),
  (null, 'produits-laitiers', 'Produits laitiers',   'milk',        70),
  (null, 'fromages',          'Fromages',            'milk',        80),
  (null, 'oeufs',             'Oeufs',               'egg',         90),
  (null, 'charcuterie',       'Charcuterie',         'ham',        100),
  (null, 'traiteur',          'Traiteur',            'salad',      110),
  (null, 'plats-prepares',    'Plats préparés',      'cooking-pot',120),
  (null, 'sauces-condiments', 'Sauces & condiments', 'soup',       130),
  (null, 'boissons',          'Boissons',            'cup-soda',   140),
  (null, 'boulangerie',       'Boulangerie',         'croissant',  150),
  (null, 'surgeles',          'Surgelés',            'snowflake',  160),
  (null, 'autres',            'Autres',              'package',    999);

-- Règles par catégorie : durée estimée APRÈS ouverture / achat en vrac,
-- utilisée seulement quand aucune date n'est imprimée sur l'emballage.
insert into public.conservation_rules (household_id, category_id, meal_type, storage, shelf_life_days, label, source, notes)
select null, c.id, null, v.storage::public.storage_location, v.days, v.label,
       'Repères généraux ANSES / USDA FSIS - estimation prudente', v.notes
from (values
  ('fruits',            'fridge',   5, 'Fruits frais',                         'Variable selon le fruit ; jeter si moisissure.'),
  ('legumes',           'fridge',   5, 'Légumes frais',                        'Salades et herbes : souvent moins.'),
  ('viandes',           'fridge',   2, 'Viande crue (hors haché)',             'Viande hachée crue : le jour même.'),
  ('volailles',         'fridge',   1, 'Volaille crue',                        null),
  ('poissons',          'fridge',   1, 'Poisson cru',                          null),
  ('fruits-de-mer',     'fridge',   1, 'Fruits de mer crus',                   'Coquillages vivants : le jour même.'),
  ('produits-laitiers', 'fridge',   3, 'Produit laitier ouvert',               'Lait ouvert : 3 jours.'),
  ('fromages',          'fridge',   7, 'Fromage entamé',                       'Fromages au lait cru / pâte molle : plus court.'),
  ('oeufs',             'fridge',  21, 'Oeufs frais',                          'Se référer en priorité à la DDM de la boîte.'),
  ('charcuterie',       'fridge',   3, 'Charcuterie entamée',                  'Jambon cuit tranché ouvert.'),
  ('traiteur',          'fridge',   2, 'Produit traiteur entamé',              null),
  ('plats-prepares',    'fridge',   2, 'Plat préparé (générique)',             'Préférer une règle par type de plat.'),
  ('sauces-condiments', 'fridge',   7, 'Sauce entamée',                        'Mayonnaise maison : 1 jour.'),
  ('boissons',          'fridge',   3, 'Jus / boisson ouverte',                null),
  ('boulangerie',       'pantry',   2, 'Pain / viennoiserie',                  null),
  ('surgeles',          'freezer', 90, 'Produit congelé (hors date fabricant)', 'Ne jamais recongeler un produit décongelé.'),
  ('autres',            'fridge',   3, 'Autre produit entamé',                 null)
) as v(slug, storage, days, label, notes)
join public.food_categories c on c.household_id is null and c.slug = v.slug;

-- Règles par type de plat préparé (après cuisson, refroidi rapidement puis réfrigéré à <= 4 °C)
insert into public.conservation_rules (household_id, category_id, meal_type, storage, shelf_life_days, label, source, notes)
select null, null, v.meal_type::public.prepared_meal_type, v.storage::public.storage_location, v.days, v.label,
       'Repères généraux ANSES / USDA FSIS (restes : 3-4 j max) - estimation prudente', v.notes
from (values
  ('cooked_meat',       'fridge',  3, 'Viande cuite',              null),
  ('cooked_poultry',    'fridge',  2, 'Volaille cuite',            null),
  ('cooked_fish',       'fridge',  2, 'Poisson cuit',              null),
  ('seafood',           'fridge',  1, 'Fruits de mer cuits',       null),
  ('cooked_vegetables', 'fridge',  3, 'Légumes cuits',             null),
  ('soup',              'fridge',  3, 'Soupe / potage',            null),
  ('cooked_rice',       'fridge',  1, 'Riz / céréales cuits',      'Risque Bacillus cereus : refroidir vite, consommer sous 24 h.'),
  ('cooked_pasta',      'fridge',  3, 'Pâtes cuites',              null),
  ('egg_dish',          'fridge',  2, 'Plat à base d''oeufs',      null),
  ('dairy_dessert',     'fridge',  2, 'Dessert lacté / crème',     null),
  ('sauce',             'fridge',  3, 'Sauce maison',              'Mayonnaise maison : 1 jour.'),
  ('mixed_dish',        'fridge',  3, 'Plat mijoté / mixte',       null),
  ('other',             'fridge',  2, 'Autre préparation',         'Règle par défaut la plus prudente.'),
  ('cooked_meat',       'freezer', 60, 'Viande cuite congelée',    null),
  ('cooked_poultry',    'freezer', 60, 'Volaille cuite congelée',  null),
  ('cooked_fish',       'freezer', 60, 'Poisson cuit congelé',     null),
  ('seafood',           'freezer', 60, 'Fruits de mer cuits congelés', null),
  ('cooked_vegetables', 'freezer', 60, 'Légumes cuits congelés',   null),
  ('soup',              'freezer', 90, 'Soupe congelée',           null),
  ('cooked_rice',       'freezer', 30, 'Riz cuit congelé',         null),
  ('cooked_pasta',      'freezer', 60, 'Pâtes cuites congelées',   null),
  ('egg_dish',          'freezer', 30, 'Plat à base d''oeufs congelé', null),
  ('dairy_dessert',     'freezer', 30, 'Dessert lacté congelé',    null),
  ('sauce',             'freezer', 90, 'Sauce maison congelée',    null),
  ('mixed_dish',        'freezer', 90, 'Plat mijoté congelé',      null),
  ('other',             'freezer', 30, 'Autre préparation congelée', null)
) as v(meal_type, storage, days, label, notes);

-- -----------------------------------------------------------------------------
-- 11. Row Level Security
--     Tous les accès client passent par le rôle `authenticated`.
--     `anon` n'a aucun droit. `service_role` contourne la RLS (Edge Functions).
-- -----------------------------------------------------------------------------
alter table public.profiles                   enable row level security;
alter table public.households                 enable row level security;
alter table public.household_members          enable row level security;
alter table public.household_invitations      enable row level security;
alter table public.household_settings         enable row level security;
alter table public.notification_preferences   enable row level security;
alter table public.food_categories            enable row level security;
alter table public.conservation_rules         enable row level security;
alter table public.foods                      enable row level security;
alter table public.prepared_meals             enable row level security;
alter table public.prepared_meal_ingredients  enable row level security;
alter table public.food_consumptions          enable row level security;
alter table public.notification_subscriptions enable row level security;
alter table public.notification_logs          enable row level security;

-- profiles : soi-même + les membres des foyers partagés (lecture) ; écriture sur soi
create policy profiles_select on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.shares_household_with(id));
create policy profiles_update on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- households
create policy households_select on public.households
  for select to authenticated
  using (public.is_household_member(id));
create policy households_insert on public.households
  for insert to authenticated
  with check (created_by = (select auth.uid()));
create policy households_update on public.households
  for update to authenticated
  using (public.is_household_owner(id))
  with check (public.is_household_owner(id));
create policy households_delete on public.households
  for delete to authenticated
  using (public.is_household_owner(id));

-- household_members (lecture via fonction SECURITY DEFINER => pas de récursion)
create policy household_members_select on public.household_members
  for select to authenticated
  using (public.is_household_member(household_id));
create policy household_members_update on public.household_members
  for update to authenticated
  using (public.is_household_owner(household_id))
  with check (public.is_household_owner(household_id));
create policy household_members_delete on public.household_members
  for delete to authenticated
  using (user_id = (select auth.uid()) or public.is_household_owner(household_id));
-- Pas de policy INSERT : on entre dans un foyer uniquement via create_household
-- (trigger) ou join_household_by_code (RPC).

-- household_invitations : gérées par les owners uniquement
create policy household_invitations_select on public.household_invitations
  for select to authenticated
  using (public.is_household_owner(household_id));
create policy household_invitations_insert on public.household_invitations
  for insert to authenticated
  with check (public.is_household_owner(household_id) and created_by = (select auth.uid()));
create policy household_invitations_update on public.household_invitations
  for update to authenticated
  using (public.is_household_owner(household_id))
  with check (public.is_household_owner(household_id));
create policy household_invitations_delete on public.household_invitations
  for delete to authenticated
  using (public.is_household_owner(household_id));

-- household_settings : lecture membres, écriture owners
create policy household_settings_select on public.household_settings
  for select to authenticated
  using (public.is_household_member(household_id));
create policy household_settings_update on public.household_settings
  for update to authenticated
  using (public.is_household_owner(household_id))
  with check (public.is_household_owner(household_id));

-- notification_preferences : chacun ses propres préférences
create policy notification_preferences_select on public.notification_preferences
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy notification_preferences_update on public.notification_preferences
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- food_categories : globales lisibles par tous les connectés ; catégories du foyer gérées par ses membres
create policy food_categories_select on public.food_categories
  for select to authenticated
  using (household_id is null or public.is_household_member(household_id));
create policy food_categories_insert on public.food_categories
  for insert to authenticated
  with check (household_id is not null and public.is_household_member(household_id));
create policy food_categories_update on public.food_categories
  for update to authenticated
  using (household_id is not null and public.is_household_member(household_id))
  with check (household_id is not null and public.is_household_member(household_id));
create policy food_categories_delete on public.food_categories
  for delete to authenticated
  using (household_id is not null and public.is_household_member(household_id));

-- conservation_rules : globales en lecture ; surcharges du foyer gérées par les owners
create policy conservation_rules_select on public.conservation_rules
  for select to authenticated
  using (household_id is null or public.is_household_member(household_id));
create policy conservation_rules_insert on public.conservation_rules
  for insert to authenticated
  with check (household_id is not null and public.is_household_owner(household_id));
create policy conservation_rules_update on public.conservation_rules
  for update to authenticated
  using (household_id is not null and public.is_household_owner(household_id))
  with check (household_id is not null and public.is_household_owner(household_id));
create policy conservation_rules_delete on public.conservation_rules
  for delete to authenticated
  using (household_id is not null and public.is_household_owner(household_id));

-- foods : tout membre du foyer
create policy foods_select on public.foods
  for select to authenticated
  using (public.is_household_member(household_id));
create policy foods_insert on public.foods
  for insert to authenticated
  with check (public.is_household_member(household_id) and added_by = (select auth.uid()));
create policy foods_update on public.foods
  for update to authenticated
  using (public.is_household_member(household_id))
  with check (public.is_household_member(household_id));
create policy foods_delete on public.foods
  for delete to authenticated
  using (public.is_household_member(household_id));

-- prepared_meals / prepared_meal_ingredients / food_consumptions : lecture seule
-- côté client (écritures via RPC SECURITY DEFINER)
create policy prepared_meals_select on public.prepared_meals
  for select to authenticated
  using (public.is_household_member(household_id));
create policy prepared_meal_ingredients_select on public.prepared_meal_ingredients
  for select to authenticated
  using (public.is_household_member(household_id));
create policy food_consumptions_select on public.food_consumptions
  for select to authenticated
  using (public.is_household_member(household_id));

-- notification_subscriptions : uniquement les siennes (insertion via RPC)
create policy notification_subscriptions_select on public.notification_subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy notification_subscriptions_delete on public.notification_subscriptions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- notification_logs : lecture de ses propres logs ; écriture service_role uniquement
create policy notification_logs_select on public.notification_logs
  for select to authenticated
  using (user_id = (select auth.uid()) and public.is_household_member(household_id));

-- -----------------------------------------------------------------------------
-- 12. Privilèges (défense en profondeur, en plus de la RLS)
--     Supabase accorde par défaut ALL à anon/authenticated : on restreint.
--     Les GRANT colonne empêchent un client de modifier status, kind, closed_at,
--     household_id, added_by... (ces colonnes ne changent que via les RPC).
-- -----------------------------------------------------------------------------
revoke all on table
  public.profiles, public.households, public.household_members, public.household_invitations,
  public.household_settings, public.notification_preferences, public.food_categories,
  public.conservation_rules, public.foods, public.prepared_meals, public.prepared_meal_ingredients,
  public.food_consumptions, public.notification_subscriptions, public.notification_logs,
  public.foods_with_urgency
from anon, authenticated;

grant select on table
  public.profiles, public.households, public.household_members, public.household_invitations,
  public.household_settings, public.notification_preferences, public.food_categories,
  public.conservation_rules, public.foods, public.prepared_meals, public.prepared_meal_ingredients,
  public.food_consumptions, public.notification_subscriptions, public.notification_logs,
  public.foods_with_urgency
to authenticated;

grant update (display_name, avatar_url, timezone, last_household_id) on public.profiles to authenticated;

grant insert (id, name, timezone) on public.households to authenticated;
grant update (name, timezone)     on public.households to authenticated;
grant delete                      on public.households to authenticated;

grant update (role) on public.household_members to authenticated;
grant delete        on public.household_members to authenticated;

grant insert (household_id, expires_at, max_uses) on public.household_invitations to authenticated;
grant update (revoked_at)                         on public.household_invitations to authenticated;
grant delete                                      on public.household_invitations to authenticated;

grant update (soon_threshold_days, default_notify_offsets, default_notify_time)
  on public.household_settings to authenticated;

grant update (enabled, offsets, notify_time) on public.notification_preferences to authenticated;

grant insert (id, household_id, slug, name, icon, sort_order) on public.food_categories to authenticated;
grant update (name, icon, sort_order)                         on public.food_categories to authenticated;
grant delete                                                  on public.food_categories to authenticated;

grant insert (id, household_id, category_id, meal_type, storage, shelf_life_days, label, notes)
  on public.conservation_rules to authenticated;
grant update (shelf_life_days, label, notes) on public.conservation_rules to authenticated;
grant delete on public.conservation_rules to authenticated;

grant insert (id, household_id, category_id, name, quantity, unit, expiry_date, expiry_source, storage, notes)
  on public.foods to authenticated;
grant update (category_id, name, quantity, unit, expiry_date, expiry_source, storage, notes)
  on public.foods to authenticated;
grant delete on public.foods to authenticated;

grant delete on public.notification_subscriptions to authenticated;

-- Fonctions : on retire l'EXECUTE implicite (PUBLIC) puis on accorde au cas par cas
revoke execute on function
  public.set_updated_at(),
  public.is_valid_timezone(text),
  public.generate_invite_code(),
  public.is_household_member(uuid),
  public.is_household_owner(uuid),
  public.shares_household_with(uuid),
  public.handle_new_user(),
  public.validate_timezone(),
  public.handle_new_household(),
  public.handle_new_member(),
  public.prevent_last_owner_demotion(),
  public.handle_member_removed(),
  public.check_category_scope(),
  public.foods_before_update(),
  public.create_household(text, text),
  public.preview_invitation(text),
  public.join_household_by_code(text),
  public.consume_food(uuid, numeric, public.consumption_action),
  public.create_prepared_meal(uuid, text, public.prepared_meal_type, jsonb, date, public.storage_location, date, numeric, text, uuid, text, uuid),
  public.suggest_expiry_date(uuid, uuid, public.storage_location, date),
  public.register_push_subscription(text, text, text, text),
  public.claim_due_notifications(timestamptz, int)
from public, anon, authenticated;

-- Nécessaires à l'évaluation des policies / defaults côté client
grant execute on function
  public.is_household_member(uuid),
  public.is_household_owner(uuid),
  public.shares_household_with(uuid),
  public.is_valid_timezone(text),
  public.generate_invite_code()
to authenticated;

-- RPC exposées aux utilisateurs connectés
grant execute on function
  public.create_household(text, text),
  public.preview_invitation(text),
  public.join_household_by_code(text),
  public.consume_food(uuid, numeric, public.consumption_action),
  public.create_prepared_meal(uuid, text, public.prepared_meal_type, jsonb, date, public.storage_location, date, numeric, text, uuid, text, uuid),
  public.suggest_expiry_date(uuid, uuid, public.storage_location, date),
  public.register_push_subscription(text, text, text, text)
to authenticated;

-- Réservée à l'Edge Function d'envoi (clé service_role)
grant execute on function public.claim_due_notifications(timestamptz, int) to service_role;

-- -----------------------------------------------------------------------------
-- 13. Realtime (Postgres Changes ; la RLS est appliquée par abonné)
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  if not exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;

  foreach v_table in array array[
    'foods', 'prepared_meals', 'food_consumptions',
    'households', 'household_members', 'household_settings', 'food_categories'
  ] loop
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = v_table
    ) then
      execute format('alter publication supabase_realtime add table public.%I', v_table);
    end if;
  end loop;
end;
$$;
