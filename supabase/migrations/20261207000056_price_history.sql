-- R22 · Preços pagos e histórico de preços (Purchases).
-- Separação de classes de valor: o que o gestor estima no pedido (shop_order_lines.unit_price) NÃO é preço pago.
-- Preço pago só nasce de uma compra CONFIRMADA por um gestor (shop_purchases), com preço efetivo por embalagem = líquido / quantidade.
-- Também deixa pronta a base para uma IA futura (receipt_imports = rascunhos, ai_jobs = trilha de chamadas); nada aqui chama IA.

-- ---------------------------------------------------------------------------
-- 1) Compras confirmadas e linhas
-- ---------------------------------------------------------------------------
create table public.shop_purchases (
  id uuid primary key default gen_random_uuid(),
  supplier_code text not null default 'TSC' check (supplier_code ~ '^[A-Z]{2,5}$'),
  external_ref text check (external_ref is null or length(trim(external_ref)) > 0),
  order_id uuid references public.shop_orders (id),
  purchased_on date not null check (purchased_on >= date '2020-01-01'),
  purchased_at timestamptz,
  currency text not null default 'EUR' check (currency = 'EUR'),
  source_type text not null check (source_type in ('manual', 'receipt_upload', 'tesco_page')),
  confirmation_basis text not null check (confirmation_basis in ('final_document', 'buyer_attestation')),
  evidence_note text,
  delivery_fee_cents integer not null default 0 check (delivery_fee_cents >= 0),
  service_fee_cents integer not null default 0 check (service_fee_cents >= 0),
  order_discount_unallocated_cents integer not null default 0 check (order_discount_unallocated_cents >= 0),
  document_total_cents integer check (document_total_cents is null or document_total_cents >= 0),
  status text not null default 'confirmed' check (status in ('confirmed', 'voided')),
  revision integer not null default 1 check (revision >= 1),
  supersedes_id uuid references public.shop_purchases (id),
  confirmed_by uuid not null references public.staff (id),
  confirmed_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.staff (id),
  void_reason text,
  created_at timestamptz not null default now(),
  check ((status = 'voided') = (voided_at is not null))
);
-- A mesma compra (fornecedor + referência) só pode estar vigente uma vez; anulada, a referência volta a ficar livre.
create unique index shop_purchases_active_ref_key on public.shop_purchases (supplier_code, external_ref) where external_ref is not null and status = 'confirmed';
create index shop_purchases_day_idx on public.shop_purchases (purchased_on desc);

create table public.shop_purchase_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.shop_purchases (id),
  item_id uuid references public.shop_items (id),
  description text not null check (length(trim(description)) > 0),
  pack_label text check (pack_label is null or length(trim(pack_label)) > 0),
  quantity integer not null check (quantity between 1 and 9999),
  gross_cents integer not null check (gross_cents between 0 and 100000000),
  discount_cents integer not null default 0 check (discount_cents >= 0),
  list_price_cents integer check (list_price_cents is null or list_price_cents >= 0),
  price_basis text not null default 'fully_allocated' check (price_basis in ('fully_allocated', 'line_net_excluding_order_discount')),
  net_cents integer generated always as (gross_cents - discount_cents) stored,
  check (discount_cents <= gross_cents)
);
create index shop_purchase_lines_purchase_idx on public.shop_purchase_lines (purchase_id);
create index shop_purchase_lines_item_idx on public.shop_purchase_lines (item_id);

create table public.shop_purchase_refunds (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.shop_purchases (id),
  line_id uuid references public.shop_purchase_lines (id),
  amount_cents integer not null check (amount_cents > 0),
  returned_qty integer check (returned_qty is null or returned_qty > 0),
  reason text not null check (length(trim(reason)) >= 3),
  occurred_on date not null,
  created_by uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  voided_at timestamptz,
  voided_by uuid references public.staff (id),
  void_reason text
);
create index shop_purchase_refunds_purchase_idx on public.shop_purchase_refunds (purchase_id);

-- ---------------------------------------------------------------------------
-- 2) Base para IA futura: rascunhos de importação e jobs (nada é chamado por este código)
-- ---------------------------------------------------------------------------
create table public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  task text not null check (task in ('receipt_extraction', 'product_match', 'exception_explain')),
  provider text,
  model text,
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'paused_quota', 'cancelled')),
  input_ref text,
  result jsonb,
  usage jsonb,
  error text,
  requested_by uuid references public.staff (id),
  created_at timestamptz not null default now(),
  finished_at timestamptz
);

create table public.receipt_imports (
  id uuid primary key default gen_random_uuid(),
  supplier_code text not null default 'TSC' check (supplier_code ~ '^[A-Z]{2,5}$'),
  source_type text not null check (source_type in ('manual', 'receipt_upload', 'tesco_page')),
  document_hash text not null check (length(trim(document_hash)) > 0),
  file_ref text,
  status text not null default 'draft_ready' check (status in ('uploaded', 'extracting', 'draft_ready', 'needs_review', 'confirmed', 'rejected', 'failed')),
  draft jsonb,
  divergences jsonb,
  ai_job_id uuid references public.ai_jobs (id),
  purchase_id uuid references public.shop_purchases (id),
  uploaded_by uuid not null references public.staff (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (supplier_code, document_hash)
);

do $$ declare t text; begin
  foreach t in array array['shop_purchases', 'shop_purchase_lines', 'shop_purchase_refunds', 'ai_jobs', 'receipt_imports'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using (public.is_management())', t || '_read', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_row()', 'audit_' || t, t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3) Histórico (só compras vigentes) e último preço pago por série comparável
--    Série = produto + embalagem + fornecedor + moeda + base de preço: nada disso se mistura.
-- ---------------------------------------------------------------------------
create view public.shop_price_history with (security_invoker = true) as
select l.id as line_id, p.id as purchase_id, p.purchased_on, p.purchased_at, p.supplier_code, p.currency,
       l.item_id, l.description, l.pack_label, l.price_basis, l.quantity, l.gross_cents, l.discount_cents, l.net_cents,
       l.list_price_cents, (l.net_cents::numeric / l.quantity) as unit_price_cents,
       p.source_type, p.confirmation_basis, p.external_ref, p.revision, p.order_id, p.created_at
from public.shop_purchase_lines l
join public.shop_purchases p on p.id = l.purchase_id
where p.status = 'confirmed';

create view public.shop_last_paid with (security_invoker = true) as
select distinct on (h.item_id, coalesce(h.pack_label, ''), h.supplier_code, h.currency, h.price_basis)
       h.*,
       (select count(distinct h2.purchase_id) from public.shop_price_history h2
         where h2.item_id = h.item_id and coalesce(h2.pack_label, '') = coalesce(h.pack_label, '') and h2.supplier_code = h.supplier_code
           and h2.currency = h.currency and h2.price_basis = h.price_basis and h2.purchased_on = h.purchased_on)::integer as same_day_purchases
from public.shop_price_history h
where h.item_id is not null
order by h.item_id, coalesce(h.pack_label, ''), h.supplier_code, h.currency, h.price_basis,
         h.purchased_on desc, h.purchased_at desc nulls last, h.created_at desc;

revoke all on public.shop_price_history, public.shop_last_paid from anon, authenticated;
grant select on public.shop_price_history, public.shop_last_paid to authenticated;

-- ---------------------------------------------------------------------------
-- 4) Escrita (só por funções; só gestão com a segunda etapa concluída)
-- ---------------------------------------------------------------------------
create or replace function public.shop_cents(p_value jsonb, p_default integer default null) returns integer
language plpgsql immutable set search_path = public as $$
declare v text := p_value #>> '{}';
begin
  if v is null or v = '' then
    if p_default is null then return null; end if;
    return p_default;
  end if;
  if v !~ '^[0-9]{1,9}$' then raise exception 'invalid_purchase' using errcode = '22023'; end if;
  return v::integer;
end $$;

-- Valida e grava uma compra confirmada (compartilhada por registrar e corrigir). Não é chamada pela interface.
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
    v_order := (p ->> 'order_id')::uuid;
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
    v_item := nullif(v_l ->> 'item_id', '')::uuid;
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
    v_item := nullif(v_l ->> 'item_id', '')::uuid;
    v_desc := coalesce(nullif(trim(coalesce(v_l ->> 'description', '')), ''), (select name from public.shop_items where id = v_item));
    insert into public.shop_purchase_lines (purchase_id, item_id, description, pack_label, quantity, gross_cents, discount_cents, list_price_cents, price_basis)
    values (v_id, v_item, v_desc, nullif(trim(coalesce(v_l ->> 'pack_label', '')), ''), public.shop_cents(v_l -> 'quantity'), public.shop_cents(v_l -> 'gross_cents'),
      public.shop_cents(v_l -> 'discount_cents', 0), public.shop_cents(v_l -> 'list_price_cents'),
      case when v_od > 0 then 'line_net_excluding_order_discount' else 'fully_allocated' end);
  end loop;
  return v_id;
end $$;
revoke all on function public.shop_purchase_write(jsonb, uuid, integer) from public, anon, authenticated;

create or replace function public.record_shop_purchase(p_payload jsonb, p_import uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_dup boolean := false;
  v_ref text := nullif(trim(coalesce(p_payload ->> 'external_ref', '')), '');
  v_sup text := coalesce(nullif(trim(p_payload ->> 'supplier_code'), ''), 'TSC');
  v_imp public.receipt_imports;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_import is not null then
    select * into v_imp from public.receipt_imports where id = p_import for update;
    if not found then raise exception 'import_not_found' using errcode = 'P0002'; end if;
    if v_imp.status in ('confirmed', 'rejected') and v_imp.purchase_id is null then raise exception 'import_closed' using errcode = '22023'; end if;
  end if;
  if v_ref is not null then
    select id into v_id from public.shop_purchases where supplier_code = v_sup and external_ref = v_ref and status = 'confirmed';
    v_dup := found;
  end if;
  if not v_dup then
    v_id := public.shop_purchase_write(p_payload, null, 1);
  end if;
  if p_import is not null then
    update public.receipt_imports set status = 'confirmed', purchase_id = v_id, updated_at = now() where id = p_import;
  end if;
  return jsonb_build_object('id', v_id, 'duplicate', v_dup);
end $$;

create or replace function public.void_shop_purchase(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_p public.shop_purchases;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into v_p from public.shop_purchases where id = p_id for update;
  if not found then raise exception 'purchase_not_found' using errcode = 'P0002'; end if;
  if v_p.status <> 'confirmed' then raise exception 'already_voided' using errcode = '22023'; end if;
  update public.shop_purchases set status = 'voided', voided_at = now(), voided_by = public.current_staff_id(), void_reason = trim(p_reason) where id = p_id;
end $$;

create or replace function public.correct_shop_purchase(p_id uuid, p_payload jsonb, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_p public.shop_purchases; v_new uuid;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into v_p from public.shop_purchases where id = p_id for update;
  if not found then raise exception 'purchase_not_found' using errcode = 'P0002'; end if;
  if v_p.status <> 'confirmed' then raise exception 'already_voided' using errcode = '22023'; end if;
  if exists (select 1 from public.shop_purchase_refunds where purchase_id = p_id and voided_at is null) then raise exception 'refunds_exist' using errcode = '22023'; end if;
  update public.shop_purchases set status = 'voided', voided_at = now(), voided_by = public.current_staff_id(), void_reason = 'Corrected: ' || trim(p_reason) where id = p_id;
  v_new := public.shop_purchase_write(p_payload, p_id, v_p.revision + 1);
  return jsonb_build_object('id', v_new, 'duplicate', false);
end $$;

create or replace function public.add_shop_refund(p_purchase uuid, p_line uuid, p_amount_cents integer, p_returned_qty integer, p_reason text, p_occurred_on date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_p public.shop_purchases; v_cap bigint; v_used bigint; v_id uuid;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_amount_cents is null or p_amount_cents <= 0 or p_occurred_on is null or p_occurred_on > (now() at time zone 'Europe/Dublin')::date then
    raise exception 'invalid_refund' using errcode = '22023';
  end if;
  select * into v_p from public.shop_purchases where id = p_purchase for update;
  if not found then raise exception 'purchase_not_found' using errcode = 'P0002'; end if;
  if v_p.status <> 'confirmed' then raise exception 'already_voided' using errcode = '22023'; end if;
  if p_line is not null then
    select net_cents into v_cap from public.shop_purchase_lines where id = p_line and purchase_id = p_purchase;
    if not found then raise exception 'invalid_refund' using errcode = '22023'; end if;
    select coalesce(sum(amount_cents), 0) into v_used from public.shop_purchase_refunds where purchase_id = p_purchase and line_id = p_line and voided_at is null;
  else
    select coalesce(sum(net_cents), 0) - v_p.order_discount_unallocated_cents + v_p.delivery_fee_cents + v_p.service_fee_cents into v_cap from public.shop_purchase_lines where purchase_id = p_purchase;
    select coalesce(sum(amount_cents), 0) into v_used from public.shop_purchase_refunds where purchase_id = p_purchase and voided_at is null;
  end if;
  if v_used + p_amount_cents > v_cap then raise exception 'refund_exceeds' using errcode = '22023'; end if;
  insert into public.shop_purchase_refunds (purchase_id, line_id, amount_cents, returned_qty, reason, occurred_on, created_by)
  values (p_purchase, p_line, p_amount_cents, p_returned_qty, trim(p_reason), p_occurred_on, public.current_staff_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.void_shop_refund(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare v_r public.shop_purchase_refunds;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into v_r from public.shop_purchase_refunds where id = p_id for update;
  if not found then raise exception 'purchase_not_found' using errcode = 'P0002'; end if;
  if v_r.voided_at is not null then raise exception 'already_voided' using errcode = '22023'; end if;
  update public.shop_purchase_refunds set voided_at = now(), voided_by = public.current_staff_id(), void_reason = trim(p_reason) where id = p_id;
end $$;

-- Rascunhos: o mesmo formato serve a quem digita agora e à IA depois (ela só preencheria draft/divergences).
create or replace function public.save_receipt_import(p_supplier text, p_hash text, p_source text, p_file_ref text, p_draft jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_status text;
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if length(trim(coalesce(p_hash, ''))) = 0 or p_source not in ('manual', 'receipt_upload', 'tesco_page') or p_supplier !~ '^[A-Z]{2,5}$' or jsonb_typeof(p_draft) is distinct from 'object' then
    raise exception 'invalid_purchase' using errcode = '22023';
  end if;
  select id, status into v_id, v_status from public.receipt_imports where supplier_code = p_supplier and document_hash = trim(p_hash) for update;
  if found then
    if v_status in ('uploaded', 'draft_ready', 'needs_review', 'failed') then
      update public.receipt_imports set draft = p_draft, status = 'draft_ready', updated_at = now() where id = v_id;
    end if;
    return v_id;
  end if;
  insert into public.receipt_imports (supplier_code, source_type, document_hash, file_ref, status, draft, uploaded_by)
  values (p_supplier, p_source, trim(p_hash), p_file_ref, 'draft_ready', p_draft, public.current_staff_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.discard_receipt_import(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.current_staff_id() is null or not public.is_management() then raise exception 'not_authorised' using errcode = '42501'; end if;
  update public.receipt_imports set status = 'rejected', updated_at = now() where id = p_id and status <> 'confirmed';
  if not found then raise exception 'import_not_found' using errcode = 'P0002'; end if;
end $$;

revoke all on function public.record_shop_purchase(jsonb, uuid), public.void_shop_purchase(uuid, text), public.correct_shop_purchase(uuid, jsonb, text),
  public.add_shop_refund(uuid, uuid, integer, integer, text, date), public.void_shop_refund(uuid, text),
  public.save_receipt_import(text, text, text, text, jsonb), public.discard_receipt_import(uuid) from public, anon;
grant execute on function public.record_shop_purchase(jsonb, uuid), public.void_shop_purchase(uuid, text), public.correct_shop_purchase(uuid, jsonb, text),
  public.add_shop_refund(uuid, uuid, integer, integer, text, date), public.void_shop_refund(uuid, text),
  public.save_receipt_import(text, text, text, text, jsonb), public.discard_receipt_import(uuid) to authenticated;
