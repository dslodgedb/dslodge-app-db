-- R20 · Purchases como controle real de pedidos:
--  1) entrega do Tesco recebida liga sozinha ao pedido aberto (placed/awaiting) quando só existe UM; com 0 ou 2+ pedidos
--     abertos fica sem vínculo e o Manager é alertado para ligar à mão (notificação delivery_received com open_orders);
--  2) cancelar (e restaurar) pedido, sem apagar: cancelled_at + motivo; pedido cancelado não se altera nem recebe entrega.
alter table public.shop_orders
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid references public.staff(id),
  add column if not exists cancel_reason text;

-- Pedido cancelado fica congelado (cabeçalho e linhas), qualquer que seja a função que tente mexer nele.
create or replace function public.guard_cancelled_order() returns trigger language plpgsql as $$
declare v_order uuid; v_cancelled timestamptz;
begin
  if tg_table_name = 'shop_orders' then
    if old.cancelled_at is not null and new.cancelled_at is not null then raise exception 'order_cancelled' using errcode = '22023'; end if;
    return new;
  end if;
  v_order := coalesce(case when tg_op = 'DELETE' then old.order_id else new.order_id end, old.order_id);
  select cancelled_at into v_cancelled from public.shop_orders where id = v_order;
  if v_cancelled is not null then raise exception 'order_cancelled' using errcode = '22023'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger shop_orders_guard_cancelled before update on public.shop_orders for each row execute function public.guard_cancelled_order();
create trigger shop_order_lines_guard_cancelled before insert or update or delete on public.shop_order_lines for each row execute function public.guard_cancelled_order();

create or replace function public.cancel_shop_order(p_order uuid, p_reason text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_o public.shop_orders;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_o from public.shop_orders where id = p_order for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if v_o.status = 'delivered' then raise exception 'order_delivered' using errcode = '22023'; end if;
  if v_o.cancelled_at is not null then raise exception 'order_cancelled' using errcode = '22023'; end if;
  update public.shop_orders
     set cancelled_at = now(), cancelled_by = public.current_staff_id(), cancel_reason = nullif(trim(coalesce(p_reason, '')), '')
   where id = p_order;
end $$;
revoke all on function public.cancel_shop_order(uuid, text) from public, anon;
grant execute on function public.cancel_shop_order(uuid, text) to authenticated;

create or replace function public.restore_shop_order(p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_o public.shop_orders;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select * into v_o from public.shop_orders where id = p_order for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if v_o.cancelled_at is null then raise exception 'order_not_cancelled' using errcode = '22023'; end if;
  -- o trigger de congelamento só bloqueia quando OLD e NEW estão cancelados; aqui NEW volta a ser nulo.
  update public.shop_orders set cancelled_at = null, cancelled_by = null, cancel_reason = null where id = p_order;
end $$;
revoke all on function public.restore_shop_order(uuid) from public, anon;
grant execute on function public.restore_shop_order(uuid) to authenticated;

-- Núcleo do vínculo (sem checagem de perfil): usado pelo Admin (link_delivery_to_order) e pelo recebimento automático.
create or replace function public.link_delivery_core(p_delivery uuid, p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_d public.food_deliveries;
  v_o public.shop_orders;
  v_who text;
  v_entry uuid;
begin
  select * into v_d from public.food_deliveries where id = p_delivery for update;
  if not found then raise exception 'delivery_not_found' using errcode = 'P0002'; end if;
  if v_d.order_id is not null then raise exception 'already_linked' using errcode = '23505'; end if;
  if not exists (select 1 from public.suppliers s where s.id = v_d.supplier_id and s.links_order) then
    raise exception 'delivery_not_linkable' using errcode = '22023';
  end if;
  select * into v_o from public.shop_orders where id = p_order for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if v_o.cancelled_at is not null or v_o.status not in ('placed', 'awaiting') then raise exception 'order_not_open' using errcode = '22023'; end if;
  select full_name into v_who from public.staff where id = v_d.received_by;
  update public.food_deliveries set order_id = v_o.id where id = v_d.id;
  update public.shop_orders set status = 'delivered', delivered_at = v_d.received_at, delivered_by = v_d.received_by, delivery_id = v_d.id where id = v_o.id;
  v_entry := public.insert_handover_entry(v_d.lodge_id, 'note',
    format('Tesco order for %s delivered: received by %s at %s.', to_char(v_o.delivery_date, 'DD/MM/YYYY'), coalesce(v_who, 'unknown'),
           to_char(v_d.received_at at time zone 'Europe/Dublin', 'DD/MM/YYYY HH24:MI')),
    v_d.received_at, case when v_d.received_by is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('staff_id', v_d.received_by)) end);
  insert into public.handover_entry_tags (entry_id, tag_id) select v_entry, id from public.handover_tags where code = 'delivery';
end $$;
revoke all on function public.link_delivery_core(uuid, uuid) from public, anon, authenticated;

create or replace function public.link_delivery_to_order(p_delivery uuid, p_order uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  perform public.link_delivery_core(p_delivery, p_order);
end $$;

-- Recebimento do Tesco: 1 pedido aberto → liga e entrega; 0 ou 2+ → alerta ao Manager (com a quantidade de pedidos abertos).
do $$
declare d text; r oid;
begin
  select p.oid into r from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'record_food_delivery';
  d := pg_get_functiondef(r);
  d := replace(d, E'  v_sup public.suppliers;\n', E'  v_sup public.suppliers;\n  v_open integer;\n  v_only uuid;\n');
  d := replace(d, E'  if v_sup.links_order then\n    insert into public.notifications (kind, audience, lodge_id, payload)\n    values (''delivery_received'', ''management'', p_lodge, jsonb_build_object(''delivery_id'', v_id, ''supplier'', v_sup.name, ''product'', trim(p_product), ''received_by'', v_me));\n  end if;',
    E'  if v_sup.links_order then\n    select count(*), min(id::text)::uuid into v_open, v_only from public.shop_orders where status in (''placed'', ''awaiting'') and cancelled_at is null;\n    if v_open = 1 then\n      perform public.link_delivery_core(v_id, v_only);\n    else\n      insert into public.notifications (kind, audience, lodge_id, payload)\n      values (''delivery_received'', ''management'', p_lodge, jsonb_build_object(''delivery_id'', v_id, ''supplier'', v_sup.name, ''product'', trim(p_product), ''received_by'', v_me, ''open_orders'', v_open));\n    end if;\n  end if;');
  if position('link_delivery_core' in d) = 0 or position('v_open integer' in d) = 0 then raise exception 'r20: patch de record_food_delivery não aplicado'; end if;
  execute d;
end $$;

-- Relatório de compras: pedido cancelado não conta (nem como rascunho).
do $$
declare d text; r oid;
begin
  select p.oid into r from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'report_purchases';
  d := pg_get_functiondef(r);
  d := replace(d, 'and status <> ''created'')', 'and status <> ''created'' and cancelled_at is null)');
  d := replace(d, 'where status = ''created'' and delivery_date >= p_from', 'where status = ''created'' and cancelled_at is null and delivery_date >= p_from');
  if position('and cancelled_at is null)' in d) = 0 or position('''created'' and cancelled_at is null and' in d) = 0 then raise exception 'r20: patch de report_purchases não aplicado'; end if;
  execute d;
end $$;
