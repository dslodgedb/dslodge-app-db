-- R22b: item_id/order_id malformados na carga de compra agora recusam com item_not_found/order_not_found
-- (antes vazavam "invalid input syntax for type uuid"). Achado pelo teste de estresse.
create or replace function public.shop_uuid(p_value text, p_code text) returns uuid
language plpgsql immutable as $$
begin
  if p_value is null or btrim(p_value) = '' then return null; end if;
  return p_value::uuid;
exception when invalid_text_representation then
  raise exception '%', p_code using errcode = 'P0002';
end $$;
revoke all on function public.shop_uuid(text, text) from public, anon, authenticated;

create or replace function public.shop_purchase_write(p jsonb, p_supersedes uuid, p_revision integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_lines jsonb := p -> 'lines';
  v_l jsonb;
  v_item uuid;
  v_desc text;
  v_q integer; v_g integer; v_d integer;
  v_sum_net bigint := 0;
  v_od integer := public.shop_cents(p -> 'order_discount_unallocated_cents', 0);
  v_del integer := public.shop_cents(p -> 'delivery_fee_cents', 0);
  v_svc integer := public.shop_cents(p -> 'service_fee_cents', 0);
  v_total integer := public.shop_cents(p -> 'document_total_cents');
  v_supplier text := coalesce(nullif(trim(p ->> 'supplier_code'), ''), 'TSC');
  v_source text := coalesce(p ->> 'source_type', 'manual');
  v_basis text := coalesce(p ->> 'confirmation_basis', 'buyer_attestation');
  v_ref text := nullif(trim(coalesce(p ->> 'external_ref', '')), '');
  v_on date;
  v_at timestamptz;
  v_order uuid;
  v_id uuid;
begin
  if jsonb_typeof(v_lines) is distinct from 'array' or jsonb_array_length(v_lines) = 0 or jsonb_array_length(v_lines) > 300 then
    raise exception 'invalid_purchase' using errcode = '22023';
  end if;
  if v_supplier !~ '^[A-Z]{2,5}$' or v_source not in ('manual', 'receipt_upload', 'tesco_page') or v_basis not in ('final_document', 'buyer_attestation') then
    raise exception 'invalid_purchase' using errcode = '22023';
  end if;
  begin v_on := (p ->> 'purchased_on')::date; exception when others then raise exception 'invalid_date' using errcode = '22023'; end;
  if v_on is null or v_on < date '2020-01-01' or v_on > (now() at time zone 'Europe/Dublin')::date then
    raise exception 'invalid_date' using errcode = '22023';
  end if;
  begin v_at := nullif(p ->> 'purchased_at', '')::timestamptz; exception when others then raise exception 'invalid_date' using errcode = '22023'; end;
  if nullif(p ->> 'order_id', '') is not null then
    v_order := public.shop_uuid(p ->> 'order_id', 'order_not_found');
    if not exists (select 1 from public.shop_orders where id = v_order) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  end if;

  -- 1ª passada: valida todas as linhas e soma o líquido antes de gravar qualquer coisa
  for v_l in select * from jsonb_array_elements(v_lines) loop
    v_q := public.shop_cents(v_l -> 'quantity');
    v_g := public.shop_cents(v_l -> 'gross_cents');
    v_d := public.shop_cents(v_l -> 'discount_cents', 0);
    if v_q is null or v_q < 1 or v_q > 9999 or v_g is null or v_g > 100000000 or v_d > v_g then
      raise exception 'invalid_purchase' using errcode = '22023';
    end if;
    perform public.shop_cents(v_l -> 'list_price_cents');
    v_item := public.shop_uuid(v_l ->> 'item_id', 'item_not_found');
    if v_item is not null and not exists (select 1 from public.shop_items where id = v_item) then raise exception 'item_not_found' using errcode = 'P0002'; end if;
    v_desc := nullif(trim(coalesce(v_l ->> 'description', '')), '');
    if v_desc is null and v_item is null then raise exception 'invalid_purchase' using errcode = '22023'; end if;
    v_sum_net := v_sum_net + (v_g - v_d);
  end loop;
  if v_od > v_sum_net then raise exception 'invalid_purchase' using errcode = '22023'; end if;
  if v_total is not null and v_total <> v_sum_net - v_od + v_del + v_svc then raise exception 'total_mismatch' using errcode = '22023'; end if;

  begin
    insert into public.shop_purchases (supplier_code, external_ref, order_id, purchased_on, purchased_at, source_type, confirmation_basis, evidence_note,
      delivery_fee_cents, service_fee_cents, order_discount_unallocated_cents, document_total_cents, revision, supersedes_id, confirmed_by)
    values (v_supplier, v_ref, v_order, v_on, v_at, v_source, v_basis, nullif(trim(coalesce(p ->> 'evidence_note', '')), ''),
      v_del, v_svc, v_od, v_total, p_revision, p_supersedes, public.current_staff_id())
    returning id into v_id;
  exception when unique_violation then
    raise exception 'duplicate_reference' using errcode = '23505';
  end;

  for v_l in select * from jsonb_array_elements(v_lines) loop
    v_item := public.shop_uuid(v_l ->> 'item_id', 'item_not_found');
    v_desc := coalesce(nullif(trim(coalesce(v_l ->> 'description', '')), ''), (select name from public.shop_items where id = v_item));
    insert into public.shop_purchase_lines (purchase_id, item_id, description, pack_label, quantity, gross_cents, discount_cents, list_price_cents, price_basis)
    values (v_id, v_item, v_desc, nullif(trim(coalesce(v_l ->> 'pack_label', '')), ''), public.shop_cents(v_l -> 'quantity'), public.shop_cents(v_l -> 'gross_cents'),
      public.shop_cents(v_l -> 'discount_cents', 0), public.shop_cents(v_l -> 'list_price_cents'),
      case when v_od > 0 then 'line_net_excluding_order_discount' else 'fully_allocated' end);
  end loop;
  return v_id;
end $$;
revoke all on function public.shop_purchase_write(jsonb, uuid, integer) from public, anon, authenticated;
