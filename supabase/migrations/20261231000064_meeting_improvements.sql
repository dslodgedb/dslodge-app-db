-- Reunião com o Manager (31/12): Food Delivery nas duas casas, Daily Task assinada no Handover e apagar pedido cancelado.

-- 1) Daily Task assinada vira entrada do Handover -------------------------------------------------
alter table public.handover_entries drop constraint handover_entries_kind_check;
alter table public.handover_entries add constraint handover_entries_kind_check check (kind in
  ('note', 'round', 'maintenance', 'warning', 'laundry', 'shift', 'bed_cancel', 'bed_blacklist', 'bed_out', 'out_withdrawn', 'fw_deactivated', 'fridge_alert', 'task'));
alter table public.task_signatures add column handover_entry_id uuid references public.handover_entries(id);

create or replace function public.sign_task(p_kind text, p_task uuid, p_lodge uuid, p_day date, p_shift text, p_signed_by uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me uuid := public.current_staff_id();
  v_post public.duty_posts := public.my_open_post();
  v_signer uuid;
  v_entry uuid;
  v_title text;
  v_other uuid;
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if v_me is null or not public.can_write_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if public.shift_start_of(p_day, p_shift) > now() + interval '5 minutes' then
    raise exception 'shift_not_started' using errcode = '22023';
  end if;
  select coalesce(t.title ->> 'en-IE', t.title ->> 'pt-PT', 'task') into v_title
  from public.shift_tasks(p_lodge, p_day, p_shift) t where t.kind = p_kind and t.task_id = p_task;
  if not found then raise exception 'task_not_in_shift' using errcode = '22023'; end if;
  v_signer := coalesce(p_signed_by,
    case when public.current_staff_role() = 'station'
         then (select s.staff_id from public.handover_shifts s where s.lodge_id = p_lodge and s.closed_at is null limit 1)
         else v_me end);
  if v_signer is null or not exists (
       select 1 from public.staff where id = v_signer and active and role in ('porter', 'manager', 'owner', 'developer')) then
    raise exception 'invalid_filled_by' using errcode = '22023';
  end if;
  -- Duas pessoas assinando ao mesmo tempo não criam duas entradas.
  perform pg_advisory_xact_lock(hashtextextended(p_task::text || p_day::text || p_shift, 0));
  if exists (select 1 from public.task_signatures s
             where s.lodge_id = p_lodge and s.operational_day = p_day and s.shift = p_shift and s.staff_id = v_signer
               and ((p_kind = 'template' and s.template_id = p_task) or (p_kind = 'extra' and s.extra_id = p_task))) then
    return;
  end if;

  select s.handover_entry_id into v_entry from public.task_signatures s
  where s.lodge_id = p_lodge and s.operational_day = p_day and s.shift = p_shift and s.handover_entry_id is not null
    and ((p_kind = 'template' and s.template_id = p_task) or (p_kind = 'extra' and s.extra_id = p_task))
  limit 1;
  if v_entry is not null then
    -- Segunda assinatura: junta o nome à mesma entrada.
    insert into public.handover_entry_staff (entry_id, staff_id, position)
    select v_entry, v_signer, coalesce(max(c.position), 0) + 1 from public.handover_entry_staff c where c.entry_id = v_entry
    having coalesce(max(c.position), 0) < 3
       and not exists (select 1 from public.handover_entry_staff x where x.entry_id = v_entry and x.staff_id = v_signer)
       and not exists (select 1 from public.handover_entries e where e.id = v_entry and e.filled_by = v_signer);
  else
    perform set_config('app.filled_by', v_signer::text, true);
    v_entry := public.insert_handover_entry(p_lodge, 'task', 'Daily Task done: ' || v_title
      || case when (p_day, p_shift) is distinct from (public.operational_day(now()), public.shift_of(now()))
              then format(' (from %s, %s shift)', to_char(p_day, 'DD/MM/YYYY'), initcap(p_shift)) else '' end,
      now(), '[]'::jsonb);
    perform set_config('app.filled_by', '', true);
    -- O outro nome do turno: o Float escalado agora; se foi o Float quem assinou, o Office da casa.
    select r.staff_id into v_other from public.rota_shifts r join public.staff s on s.id = r.staff_id and s.active
    where r.status = 'published' and r.starts_at <= now() and r.ends_at > now() and r.staff_id <> v_signer
      and (r.function = 'float' or (r.function = 'office' and r.lodge_id = p_lodge and exists (
            select 1 from public.rota_shifts f where f.staff_id = v_signer and f.function = 'float' and f.status = 'published'
              and f.starts_at <= now() and f.ends_at > now())))
    order by (r.function = 'float') desc, r.starts_at desc limit 1;
    if v_other is not null then
      insert into public.handover_entry_staff (entry_id, staff_id, position) values (v_entry, v_other, 1);
    end if;
  end if;
  insert into public.task_signatures (lodge_id, operational_day, shift, template_id, extra_id, staff_id, duty_function, handover_entry_id)
  values (p_lodge, p_day, p_shift,
          case when p_kind = 'template' then p_task end, case when p_kind = 'extra' then p_task end,
          v_signer, coalesce(v_post.function::text, case when public.current_staff_role() = 'station' then
            case when exists (select 1 from public.rota_shifts f where f.staff_id = v_signer and f.function = 'float' and f.status = 'published'
                                and f.starts_at <= now() and f.ends_at > now()) then 'float' else 'office' end else public.current_staff_role()::text end), v_entry);
end
$$;

-- 2) Food Delivery nas duas casas; produtos do Tesco do mesmo dia entram no pedido que chegou ------
create or replace function public.record_food_delivery(p_lodge uuid, p_product text, p_supplier uuid, p_batch text, p_expiry date, p_temperature numeric, p_note text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_sup public.suppliers;
  v_open integer;
  v_only uuid;
  v_today uuid;
  v_days integer := coalesce((public.param_value('delivery.expiry_alert_days') #>> '{}')::integer, 2);
  v_me text := (select full_name from public.staff where id = public.current_staff_id());
begin
  if not public.can_see_lodge(p_lodge) then raise exception 'not_authorised' using errcode = '42501'; end if;
  if public.current_staff_id() is null or not public.can_write_lodge(p_lodge) then
    raise exception 'not_authorised' using errcode = '42501';
  end if;
  select * into v_sup from public.suppliers where id = p_supplier;
  if not found then raise exception 'fields_required' using errcode = '22023'; end if;
  if not v_sup.active then raise exception 'supplier_inactive' using errcode = '22023'; end if;
  if coalesce(trim(p_product), '') = '' then raise exception 'fields_required' using errcode = '22023'; end if;
  if v_sup.require_batch and coalesce(trim(p_batch), '') = '' then raise exception 'batch_required' using errcode = '22023'; end if;
  if v_sup.require_best_before and p_expiry is null then raise exception 'best_before_required' using errcode = '22023'; end if;
  if v_sup.require_temperature and p_temperature is null then raise exception 'temperature_required' using errcode = '22023'; end if;
  if p_temperature is not null and (p_temperature < -40 or p_temperature > 99) then
    raise exception 'invalid_temperature' using errcode = '22023';
  end if;
  insert into public.food_deliveries (lodge_id, product, supplier, supplier_id, batch, expiry_date, temperature, note, received_by)
  values (p_lodge, trim(p_product), v_sup.name, v_sup.id, nullif(trim(coalesce(p_batch, '')), ''), p_expiry, round(p_temperature, 1), nullif(trim(coalesce(p_note, '')), ''), public.current_staff_id())
  returning id into v_id;
  if v_sup.links_order then
    select o.id into v_today from public.shop_orders o
    where o.status = 'delivered' and o.cancelled_at is null
      and (o.delivered_at at time zone 'Europe/Dublin')::date = (now() at time zone 'Europe/Dublin')::date
    order by o.delivered_at desc limit 1;
    if v_today is not null then
      update public.food_deliveries set order_id = v_today where id = v_id;
    else
      select count(*), min(id::text)::uuid into v_open, v_only from public.shop_orders where status in ('placed', 'awaiting') and cancelled_at is null;
      if v_open = 1 then
        perform public.link_delivery_core(v_id, v_only);
      else
        insert into public.notifications (kind, audience, lodge_id, payload)
        values ('delivery_received', 'management', p_lodge, jsonb_build_object('delivery_id', v_id, 'supplier', v_sup.name, 'product', trim(p_product), 'received_by', v_me, 'open_orders', v_open));
      end if;
    end if;
  end if;
  if p_expiry is not null and p_expiry <= current_date + v_days then
    insert into public.notifications (kind, audience, lodge_id, payload)
    values ('delivery_expiring', 'management', p_lodge, jsonb_build_object('delivery_id', v_id, 'supplier', v_sup.name, 'product', trim(p_product), 'expiry', p_expiry));
  end if;
  return v_id;
end $$;

-- Desligar um produto só reabre o pedido quando não sobra nenhum outro ligado a ele.
create or replace function public.unlink_delivery_from_order(p_delivery uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_d public.food_deliveries;
  v_next public.food_deliveries;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_d from public.food_deliveries where id = p_delivery for update;
  if not found then raise exception 'delivery_not_found' using errcode = 'P0002'; end if;
  if v_d.order_id is null then raise exception 'not_linked' using errcode = '22023'; end if;
  update public.food_deliveries set order_id = null where id = p_delivery;
  select * into v_next from public.food_deliveries where order_id = v_d.order_id order by received_at, id limit 1;
  if not found then
    update public.shop_orders set status = 'awaiting', delivered_at = null, delivered_by = null, delivery_id = null where id = v_d.order_id;
  else
    update public.shop_orders set delivered_at = v_next.received_at, delivered_by = v_next.received_by, delivery_id = v_next.id
    where id = v_d.order_id and delivery_id = p_delivery;
  end if;
end $$;

-- 3) A gestão apaga de vez um pedido cancelado; o Audit guarda o pedido e quem apagou --------------
create function public.delete_shop_order(p_order uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_o public.shop_orders;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_o from public.shop_orders where id = p_order for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if v_o.cancelled_at is null then raise exception 'order_not_cancelled' using errcode = '22023'; end if;
  if exists (select 1 from public.food_deliveries where order_id = p_order) or exists (select 1 from public.shop_purchases where order_id = p_order) then
    raise exception 'order_in_use' using errcode = '22023';
  end if;
  delete from public.shop_orders where id = p_order;
end $$;
revoke all on function public.delete_shop_order(uuid) from public, anon;
grant execute on function public.delete_shop_order(uuid) to authenticated;
