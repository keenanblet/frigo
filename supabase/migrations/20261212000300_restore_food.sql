-- =============================================================================
-- Frigo PWA - Annuler une consommation (« Annuler » du toast, « Remettre au frigo »)
--
-- Inverse exact de public.consume_food (20261212000000_init.sql, § 9.4) :
--   * consommation TOTALE   : consume_food passe status à consumed/discarded sans
--     toucher à foods.quantity => on remet status = 'active', quantité inchangée.
--   * consommation PARTIELLE : consume_food décrémente foods.quantity
--     => on ré-additionne la quantité de la ligne d'historique.
-- Dans les deux cas la ligne food_consumptions est supprimée : l'action n'a pas
-- eu lieu, elle ne doit compter ni dans l'historique ni dans les bilans.
--
-- p_consumption_id (facultatif) désigne la consommation à annuler. Le client le
-- fournit toujours : un double tap sur « Annuler » ne peut pas annuler par erreur
-- une consommation partielle plus ancienne. Sans lui, la plus récente est annulée.
--
-- Un aliment transformé en plat (used_in_meal) n'est pas restaurable ici : son
-- annulation doit aussi traiter le plat créé.
-- =============================================================================

create or replace function public.restore_food(
  p_food_id uuid,
  p_consumption_id uuid default null
)
returns public.foods
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_food public.foods;
  v_last public.food_consumptions;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;

  -- Même verrou que consume_food : consommation et annulation sont sérialisées
  select f.* into v_food
  from public.foods f
  where f.id = p_food_id
    and public.is_household_member(f.household_id)
  for update;

  if not found then
    raise exception 'food_not_found' using errcode = 'P0002';
  end if;

  if v_food.status = 'used_in_meal' then
    raise exception 'food_used_in_meal' using errcode = '22023';
  end if;

  select c.* into v_last
  from public.food_consumptions c
  where c.household_id = v_food.household_id
    and c.food_id = v_food.id
    and c.action in ('consumed', 'discarded')
    -- Aliment fermé : seule la consommation qui l'a fermé (la dernière) est annulable.
    -- Aliment actif : n'importe quelle consommation partielle peut être ré-additionnée.
    and (p_consumption_id is null or v_food.status <> 'active' or c.id = p_consumption_id)
  order by c.occurred_at desc, c.id
  limit 1;

  if not found or (p_consumption_id is not null and v_last.id <> p_consumption_id) then
    raise exception 'nothing_to_restore' using errcode = 'P0002';
  end if;

  if v_food.status = 'active' then
    -- quantity NULL (effacée entre-temps) reste NULL
    update public.foods f
    set quantity = f.quantity + v_last.quantity
    where f.id = v_food.id
    returning f.* into v_food;
  else
    update public.foods f
    set status = 'active',
        closed_at = null
    where f.id = v_food.id
    returning f.* into v_food;
  end if;

  delete from public.food_consumptions c where c.id = v_last.id;

  return v_food;
end;
$$;

revoke execute on function public.restore_food(uuid, uuid) from public, anon, authenticated;
grant execute on function public.restore_food(uuid, uuid) to authenticated;
