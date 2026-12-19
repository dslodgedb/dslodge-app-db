-- R21 · Código do pedido de compras: <prefixo do fornecedor>-AAAAMMDDHHMM (hora de Dublin), único e imutável.
-- Hoje todo pedido é do Tesco (TSC); a coluna supplier_code deixa pronto o caminho para novos fornecedores.
alter table public.shop_orders
  add column supplier_code text not null default 'TSC' check (supplier_code ~ '^[A-Z]{2,5}$'),
  add column order_code text;

create or replace function public.shop_order_set_code() returns trigger language plpgsql as $$
declare
  v_base text;
  v_code text;
  v_n integer := 1;
begin
  if new.order_code is not null then return new; end if;
  perform pg_advisory_xact_lock(hashtext('shop_order_code'));
  v_base := new.supplier_code || '-' || to_char(coalesce(new.created_at, now()) at time zone 'Europe/Dublin', 'YYYYMMDDHH24MI');
  v_code := v_base;
  while exists (select 1 from public.shop_orders where order_code = v_code) loop
    v_n := v_n + 1;
    v_code := v_base || '-' || v_n;
  end loop;
  new.order_code := v_code;
  return new;
end $$;
create trigger shop_orders_set_code before insert on public.shop_orders for each row execute function public.shop_order_set_code();

-- Pedidos que já existem ganham o código a partir da própria data de criação (do mais antigo ao mais novo).
-- As travas de usuário ficam desligadas só aqui: pedido cancelado não aceita UPDATE e o preenchimento não deve poluir o Audit.
alter table public.shop_orders disable trigger user;
do $$
declare r record; v_base text; v_code text; v_n integer;
begin
  for r in select id, supplier_code, created_at from public.shop_orders where order_code is null order by created_at, id loop
    v_base := r.supplier_code || '-' || to_char(r.created_at at time zone 'Europe/Dublin', 'YYYYMMDDHH24MI');
    v_code := v_base; v_n := 1;
    while exists (select 1 from public.shop_orders where order_code = v_code) loop
      v_n := v_n + 1; v_code := v_base || '-' || v_n;
    end loop;
    update public.shop_orders set order_code = v_code where id = r.id;
  end loop;
end $$;

alter table public.shop_orders enable trigger user;

alter table public.shop_orders alter column order_code set not null;
create unique index shop_orders_order_code_key on public.shop_orders (order_code);

create or replace function public.shop_order_code_immutable() returns trigger language plpgsql as $$
begin
  if new.order_code is distinct from old.order_code or new.supplier_code is distinct from old.supplier_code then
    raise exception 'order_code_immutable' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger shop_orders_code_immutable before update on public.shop_orders for each row execute function public.shop_order_code_immutable();

-- A nota automática do Handover (entrega do Tesco ligada ao pedido) passa a citar o código do pedido.
do $$ declare r record; d text; begin
  select p.oid into r from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'link_delivery_core';
  d := pg_get_functiondef(r.oid);
  d := replace(d, 'received by %s at %s.''', 'received by %s at %s (order %s).''');
  d := replace(d, E'to_char(v_d.received_at at time zone ''Europe/Dublin'', ''DD/MM/YYYY HH24:MI'')),', E'to_char(v_d.received_at at time zone ''Europe/Dublin'', ''DD/MM/YYYY HH24:MI''), v_o.order_code),');
  if position('v_o.order_code' in d) = 0 then raise exception 'link_delivery_core patch did not apply'; end if;
  execute d;
end $$;
