-- Purchase orders ported from CHEM-IMMUNO-QMS (origin/main 2620830):
--   20261126110000 purchase orders, 20261127095000 seller confirmation,
--   20261201110000/20261201120000 signature snapshots, 20261202103200/20261202104500 revisions.
-- Differences for Stock-BM (see docs/superpowers/specs/2026-12-04-purchase-orders-chem-port.md):
--   * one stock, so warehouse scoping becomes Stock-BM roles (Admin ~ admin/supervisor, Staff ~ staff);
--   * the sales representative is the restricted role SalesRep (202612040000; CHEM: can_confirm_purchase_orders flag);
--   * the reorder point is bm_stock_items.minimum_stock;
--   * functions take p_actor and are callable by the service role only, like every other bm_* function.
-- A purchase order is a planning document. Nothing here writes the stock ledger, balances, lots or receipts.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.bm_purchase_order_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 120),
  created_by uuid not null references public.nipt_users(id),
  created_at timestamptz not null default now(),
  updated_by uuid not null references public.nipt_users(id),
  updated_at timestamptz not null default now()
);
create unique index if not exists bm_purchase_order_templates_name_unique
  on public.bm_purchase_order_templates (lower(btrim(name)));

create table if not exists public.bm_purchase_order_template_lines (
  id uuid primary key default gen_random_uuid(),
  template_id uuid not null references public.bm_purchase_order_templates(id) on delete cascade,
  stock_item_id uuid not null references public.bm_stock_items(id),
  display_order integer not null check (display_order >= 0),
  unique (template_id, stock_item_id)
);

create table if not exists public.bm_purchase_order_counters (
  year_be integer primary key check (year_be between 2500 and 2700),
  last_number integer not null check (last_number between 1 and 9999)
);

create table if not exists public.bm_purchase_orders (
  id uuid primary key default gen_random_uuid(),
  po_number text unique check (po_number is null or po_number ~ '^PO-[0-9]{4}-[0-9]{4}$'),
  status text not null default 'draft' check (status in ('draft', 'ordered', 'cancelled')),
  template_id uuid references public.bm_purchase_order_templates(id) on delete set null,
  template_name_snapshot text,
  client_key uuid not null,
  created_by uuid not null references public.nipt_users(id),
  created_by_name text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  confirmed_by uuid references public.nipt_users(id),
  confirmed_at timestamptz,
  cancelled_by uuid references public.nipt_users(id),
  cancelled_at timestamptz,
  usage_period_start timestamptz,
  usage_period_end timestamptz,
  signer_name_snapshot text,
  signature_png_snapshot text check (signature_png_snapshot is null
    or (signature_png_snapshot ~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' and length(signature_png_snapshot) <= 400000)),
  order_revision integer not null default 0 check (order_revision >= 0),
  acknowledged_at timestamptz,
  acknowledged_by uuid references public.nipt_users(id),
  acknowledged_by_name text,
  acknowledged_signature_png_snapshot text check (acknowledged_signature_png_snapshot is null
    or (acknowledged_signature_png_snapshot ~ '^data:image/png;base64,[A-Za-z0-9+/]+=*$' and length(acknowledged_signature_png_snapshot) <= 400000)),
  unique (created_by, client_key),
  constraint bm_po_status_fields check (
    (status = 'draft' and po_number is null and confirmed_at is null and confirmed_by is null
      and cancelled_at is null and acknowledged_at is null and order_revision = 0)
    or (status in ('ordered', 'cancelled') and po_number is not null and confirmed_at is not null
      and confirmed_by is not null and usage_period_start is not null and usage_period_end is not null)),
  constraint bm_po_cancel_fields check ((status = 'cancelled') = (cancelled_at is not null and cancelled_by is not null)),
  constraint bm_po_ack_fields check (
    (acknowledged_at is null and acknowledged_by is null and acknowledged_by_name is null and acknowledged_signature_png_snapshot is null)
    or (acknowledged_at is not null and acknowledged_by is not null and acknowledged_by_name is not null))
);
create index if not exists bm_purchase_orders_status_idx on public.bm_purchase_orders (status, confirmed_at desc);

create table if not exists public.bm_purchase_order_lines (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.bm_purchase_orders(id) on delete cascade,
  stock_item_id uuid not null references public.bm_stock_items(id),
  display_order integer not null check (display_order >= 0),
  order_quantity numeric(14, 0) not null check (order_quantity >= 0 and order_quantity <= 10000000),
  item_code_snapshot text,
  item_name_snapshot text,
  catalog_no_snapshot text,
  unit_snapshot text,
  issued_30d_snapshot numeric(14, 3),
  stock_balance_snapshot numeric(14, 3),
  minimum_stock_snapshot numeric(14, 3),
  unique (purchase_order_id, stock_item_id)
);
create index if not exists bm_purchase_order_lines_item_idx on public.bm_purchase_order_lines (stock_item_id);

-- RLS: reads for normal stock roles (SalesRep and Signer have no role here). Drafts stay private to their creator.
alter table public.bm_purchase_order_templates enable row level security;
alter table public.bm_purchase_order_template_lines enable row level security;
alter table public.bm_purchase_order_counters enable row level security;
alter table public.bm_purchase_orders enable row level security;
alter table public.bm_purchase_order_lines enable row level security;

drop policy if exists bm_po_templates_read on public.bm_purchase_order_templates;
create policy bm_po_templates_read on public.bm_purchase_order_templates for select to authenticated
  using (public.current_bm_role() in ('Admin', 'Staff'));
drop policy if exists bm_po_template_lines_read on public.bm_purchase_order_template_lines;
create policy bm_po_template_lines_read on public.bm_purchase_order_template_lines for select to authenticated
  using (public.current_bm_role() in ('Admin', 'Staff'));
drop policy if exists bm_po_read on public.bm_purchase_orders;
create policy bm_po_read on public.bm_purchase_orders for select to authenticated
  using (public.current_bm_role() in ('Admin', 'Staff') and (status <> 'draft' or created_by = auth.uid()));
drop policy if exists bm_po_lines_read on public.bm_purchase_order_lines;
create policy bm_po_lines_read on public.bm_purchase_order_lines for select to authenticated
  using (exists (select 1 from public.bm_purchase_orders o where o.id = purchase_order_id
    and public.current_bm_role() in ('Admin', 'Staff') and (o.status <> 'draft' or o.created_by = auth.uid())));

revoke all on public.bm_purchase_order_templates, public.bm_purchase_order_template_lines,
  public.bm_purchase_order_counters, public.bm_purchase_orders, public.bm_purchase_order_lines
  from public, anon, authenticated;
grant select on public.bm_purchase_order_templates, public.bm_purchase_order_template_lines,
  public.bm_purchase_orders, public.bm_purchase_order_lines to authenticated;
grant all on public.bm_purchase_order_templates, public.bm_purchase_order_template_lines,
  public.bm_purchase_order_counters, public.bm_purchase_orders, public.bm_purchase_order_lines to service_role;

-- ---------------------------------------------------------------------------
-- Guards: confirmed evidence cannot be rewritten, even by the service role.
-- Functions announce a revision or seller acknowledgement with a transaction-local setting.
-- ---------------------------------------------------------------------------
create or replace function public.bm_po_guard_order()
returns trigger language plpgsql set search_path = public as $$
declare v_mode text := coalesce(current_setting('bm.po_write', true), '');
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then raise exception 'BM_PO_NOT_EDITABLE'; end if;
    return old;
  end if;
  if old.status = 'draft' then return new; end if;
  if new.status = 'draft' then raise exception 'BM_PO_SNAPSHOT_IMMUTABLE'; end if;
  if new.po_number is distinct from old.po_number or new.created_by is distinct from old.created_by
    or new.created_by_name is distinct from old.created_by_name or new.client_key is distinct from old.client_key
    or new.created_at is distinct from old.created_at or new.confirmed_at is distinct from old.confirmed_at
    or new.template_id is distinct from old.template_id and new.template_id is not null
    or new.template_name_snapshot is distinct from old.template_name_snapshot then
    raise exception 'BM_PO_SNAPSHOT_IMMUTABLE';
  end if;
  if old.status = 'cancelled' and (new.status <> 'cancelled' or new.cancelled_at is distinct from old.cancelled_at
    or new.cancelled_by is distinct from old.cancelled_by) then
    raise exception 'BM_PO_SNAPSHOT_IMMUTABLE';
  end if;
  -- Seller acknowledgement: set once, never changed afterwards.
  if old.acknowledged_at is not null then
    if new.acknowledged_at is distinct from old.acknowledged_at or new.acknowledged_by is distinct from old.acknowledged_by
      or new.acknowledged_by_name is distinct from old.acknowledged_by_name
      or new.acknowledged_signature_png_snapshot is distinct from old.acknowledged_signature_png_snapshot then
      raise exception 'BM_PO_SELLER_SNAPSHOT_IMMUTABLE';
    end if;
  elsif new.acknowledged_at is not null and v_mode <> 'seller-confirm' then
    raise exception 'BM_PO_SELLER_SNAPSHOT_IMMUTABLE';
  end if;
  -- Orderer signature and revision: only a revision before acknowledgement may change them, one step at a time.
  if new.order_revision is distinct from old.order_revision or new.confirmed_by is distinct from old.confirmed_by
    or new.signer_name_snapshot is distinct from old.signer_name_snapshot
    or new.signature_png_snapshot is distinct from old.signature_png_snapshot
    or new.usage_period_start is distinct from old.usage_period_start or new.usage_period_end is distinct from old.usage_period_end then
    if v_mode <> 'revise' or old.status <> 'ordered' or new.status <> 'ordered' or old.acknowledged_at is not null
      or new.acknowledged_at is not null or new.order_revision <> old.order_revision + 1 then
      raise exception 'BM_PO_SNAPSHOT_IMMUTABLE';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists bm_po_guard_order on public.bm_purchase_orders;
create trigger bm_po_guard_order before update or delete on public.bm_purchase_orders
  for each row execute function public.bm_po_guard_order();

-- Lines change while drafting, or during a revision before the seller acknowledges. Afterwards they are evidence.
create or replace function public.bm_po_guard_lines()
returns trigger language plpgsql set search_path = public as $$
declare v_status text; v_ack timestamptz; v_order uuid := case when tg_op = 'INSERT' then new.purchase_order_id else old.purchase_order_id end;
begin
  select status, acknowledged_at into v_status, v_ack from public.bm_purchase_orders where id = v_order;
  if not found then return case when tg_op = 'DELETE' then old else new end; end if; -- cascade from a deleted draft
  if v_status = 'draft' then return case when tg_op = 'DELETE' then old else new end; end if;
  if v_status = 'ordered' and v_ack is null and coalesce(current_setting('bm.po_write', true), '') = 'revise' then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'BM_PO_SNAPSHOT_IMMUTABLE';
end;
$$;
drop trigger if exists bm_po_guard_lines on public.bm_purchase_order_lines;
create trigger bm_po_guard_lines before insert or update or delete on public.bm_purchase_order_lines
  for each row execute function public.bm_po_guard_lines();

-- ---------------------------------------------------------------------------
-- Current numbers for an order: 30-day issues (net of reversed issues), on-hand stock and minimum stock.
-- ---------------------------------------------------------------------------
create or replace function public.bm_purchase_order_metrics(p_item_ids uuid[])
returns table(stock_item_id uuid, issued_30d numeric, stock_balance numeric, minimum_stock numeric,
  usage_start timestamptz, usage_end timestamptz)
language sql stable security definer set search_path = public as $$
  with bounds as (select now() as usage_end, now() - interval '30 days' as usage_start),
  chosen as (select i.id, i.minimum_stock from public.bm_stock_items i where i.id = any(p_item_ids)),
  issued as (
    select l.item_id, sum(-m.quantity) as qty
    from public.bm_stock_transactions tx cross join bounds b
    join public.bm_stock_movement_lines m on m.transaction_id = tx.id
    join public.bm_stock_lots l on l.id = m.lot_id
    where tx.transaction_type = 'issue' and tx.created_at >= b.usage_start and tx.created_at <= b.usage_end
      and l.item_id = any(p_item_ids)
    group by l.item_id),
  -- A reversed issue is removed by its source date, so it is never double counted
  -- and a reversal of an older issue cannot reduce this window (same rule as CHEM-IMMUNO).
  reversed as (
    select l.item_id, sum(m.quantity) as qty
    from public.bm_stock_transactions rv cross join bounds b
    join public.bm_stock_transactions src on src.id = rv.source_transaction_id
    join public.bm_stock_movement_lines m on m.transaction_id = rv.id
    join public.bm_stock_lots l on l.id = m.lot_id
    where rv.transaction_type = 'reversal' and src.transaction_type = 'issue'
      and src.created_at >= b.usage_start and src.created_at <= b.usage_end
      and l.item_id = any(p_item_ids)
    group by l.item_id),
  stock as (
    select l.item_id, sum(m.quantity) as qty
    from public.bm_stock_movement_lines m join public.bm_stock_lots l on l.id = m.lot_id
    where l.item_id = any(p_item_ids)
    group by l.item_id)
  select c.id,
    greatest(coalesce(i.qty, 0) - coalesce(r.qty, 0), 0)::numeric(14, 3),
    coalesce(s.qty, 0)::numeric(14, 3),
    c.minimum_stock::numeric(14, 3), b.usage_start, b.usage_end
  from chosen c cross join bounds b
  left join issued i on i.item_id = c.id
  left join reversed r on r.item_id = c.id
  left join stock s on s.item_id = c.id
$$;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.bm_po_actor_name(p_actor uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(btrim(display_name), '') from public.nipt_users where id = p_actor), '—')
$$;

-- Validates item ids (array of uuid strings) and returns them in order. Inactive items are refused unless already on the record.
create or replace function public.bm_po_parse_items(p_ids jsonb, p_require_active boolean, p_existing uuid[])
returns table(stock_item_id uuid, ord integer)
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid; v_active boolean; v_ord integer := 0; v_seen uuid[] := '{}';
begin
  if p_ids is null or jsonb_typeof(p_ids) <> 'array' or jsonb_array_length(p_ids) > 500 then
    raise exception 'BM_PO_LINES_INVALID'; end if;
  for v_id in select (x)::uuid from jsonb_array_elements_text(p_ids) x loop
    if v_id is null then raise exception 'BM_PO_LINES_INVALID'; end if;
    if v_id = any(v_seen) then raise exception 'BM_PO_DUPLICATE_ITEM'; end if;
    v_seen := v_seen || v_id;
    select i.is_active into v_active from public.bm_stock_items i where i.id = v_id;
    if v_active is null then raise exception 'BM_PO_ITEM_NOT_FOUND'; end if;
    if p_require_active and not v_active and not (v_id = any(coalesce(p_existing, '{}'))) then
      raise exception 'BM_PO_ITEM_INACTIVE'; end if;
    stock_item_id := v_id; ord := v_ord; v_ord := v_ord + 1;
    return next;
  end loop;
exception when invalid_text_representation then raise exception 'BM_PO_LINES_INVALID';
end;
$$;

-- Validates quantities: whole numbers, 0..10,000,000. Zero lines are kept but not printed.
create or replace function public.bm_po_check_quantities(p_lines jsonb)
returns boolean language plpgsql immutable set search_path = public as $$
declare v_line jsonb; v_qty numeric; v_positive boolean := false;
begin
  for v_line in select value from jsonb_array_elements(p_lines) loop
    begin v_qty := (v_line ->> 'order_quantity')::numeric;
    exception when others then raise exception 'BM_PO_QUANTITY_INVALID'; end;
    if v_qty is null or v_qty < 0 or v_qty <> trunc(v_qty) or v_qty > 10000000 then raise exception 'BM_PO_QUANTITY_INVALID'; end if;
    if v_qty > 0 then v_positive := true; end if;
  end loop;
  return v_positive;
end;
$$;

-- Replaces the lines of an order from validated input and (when p_snapshot) freezes the printable values.
create or replace function public.bm_po_write_lines(p_order uuid, p_lines jsonb, p_require_active boolean, p_snapshot boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_ids jsonb; v_existing uuid[];
begin
  select coalesce(jsonb_agg(x -> 'stock_item_id' order by o), '[]'::jsonb) into v_ids
    from jsonb_array_elements(p_lines) with ordinality as t(x, o);
  select array_agg(l.stock_item_id) into v_existing from public.bm_purchase_order_lines l where l.purchase_order_id = p_order;
  create temporary table if not exists pg_temp.bm_po_parsed(stock_item_id uuid, ord integer) on commit drop;
  truncate pg_temp.bm_po_parsed;
  insert into pg_temp.bm_po_parsed select * from public.bm_po_parse_items(v_ids, p_require_active, v_existing);
  delete from public.bm_purchase_order_lines where purchase_order_id = p_order;
  insert into public.bm_purchase_order_lines(purchase_order_id, stock_item_id, display_order, order_quantity)
    select p_order, p.stock_item_id, p.ord, (x ->> 'order_quantity')::numeric
    from pg_temp.bm_po_parsed p
    join jsonb_array_elements(p_lines) x on (x ->> 'stock_item_id')::uuid = p.stock_item_id;
  if p_snapshot then
    update public.bm_purchase_order_lines l set
      item_code_snapshot = i.item_code, item_name_snapshot = i.name, catalog_no_snapshot = i.catalog_no,
      unit_snapshot = i.unit, issued_30d_snapshot = m.issued_30d, stock_balance_snapshot = m.stock_balance,
      minimum_stock_snapshot = m.minimum_stock
    from public.bm_stock_items i,
      public.bm_purchase_order_metrics(array(select stock_item_id from pg_temp.bm_po_parsed)) m
    where l.purchase_order_id = p_order and i.id = l.stock_item_id and m.stock_item_id = l.stock_item_id;
  end if;
end;
$$;

-- The actor's own saved signature, only on an explicit JSON true. Never accepted from the browser.
create or replace function public.bm_po_saved_signature(p_actor uuid, p_use jsonb)
returns text language sql stable security definer set search_path = public as $$
  select case when p_use = 'true'::jsonb then (select s.signature_png from public.bm_user_signers s where s.user_id = p_actor) else null end
$$;

-- ---------------------------------------------------------------------------
-- Templates
-- ---------------------------------------------------------------------------
create or replace function public.save_bm_purchase_order_template(p_actor uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.bm_require_role(p_actor, array['Admin', 'Staff']);
  v_id uuid; v_name text := btrim(coalesce(p_data ->> 'name', ''));
  v_row public.bm_purchase_order_templates%rowtype; v_existing uuid[];
begin
  if length(v_name) not between 1 and 120 then raise exception 'BM_PO_TEMPLATE_NAME_INVALID'; end if;
  begin v_id := nullif(p_data ->> 'id', '')::uuid;
  exception when others then raise exception 'BM_PO_TEMPLATE_NOT_FOUND'; end;
  if v_id is not null then
    select * into v_row from public.bm_purchase_order_templates where id = v_id for update;
    if not found then raise exception 'BM_PO_TEMPLATE_NOT_FOUND'; end if;
    if v_row.created_by <> p_actor and v_role <> 'Admin' then raise exception 'BM_ACCESS_DENIED'; end if;
    if p_data ? 'expected_updated_at' and (p_data ->> 'expected_updated_at')::timestamptz is distinct from v_row.updated_at then
      raise exception 'BM_STALE_UPDATE'; end if;
    select array_agg(stock_item_id) into v_existing from public.bm_purchase_order_template_lines where template_id = v_id;
  end if;
  if exists (select 1 from public.bm_purchase_order_templates t where lower(btrim(t.name)) = lower(v_name) and t.id is distinct from v_id) then
    raise exception 'BM_PO_TEMPLATE_NAME_EXISTS'; end if;

  create temporary table if not exists pg_temp.bm_po_template_parsed(stock_item_id uuid, ord integer) on commit drop;
  truncate pg_temp.bm_po_template_parsed;
  insert into pg_temp.bm_po_template_parsed
    select * from public.bm_po_parse_items(coalesce(p_data -> 'stock_item_ids', '[]'::jsonb), true, v_existing);

  if v_id is null then
    insert into public.bm_purchase_order_templates(name, created_by, updated_by) values (v_name, p_actor, p_actor) returning id into v_id;
  else
    update public.bm_purchase_order_templates set name = v_name, updated_by = p_actor, updated_at = now() where id = v_id;
  end if;
  delete from public.bm_purchase_order_template_lines where template_id = v_id;
  insert into public.bm_purchase_order_template_lines(template_id, stock_item_id, display_order)
    select v_id, stock_item_id, ord from pg_temp.bm_po_template_parsed;
  perform public.bm_write_audit(p_actor, 'purchase-order.template.save', 'stock-purchase-order-template', v_id,
    jsonb_build_object('name', v_name, 'items', (select count(*) from pg_temp.bm_po_template_parsed)));
  return v_id;
end;
$$;

create or replace function public.delete_bm_purchase_order_template(p_actor uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.bm_require_role(p_actor, array['Admin', 'Staff']); v_row public.bm_purchase_order_templates%rowtype;
begin
  select * into v_row from public.bm_purchase_order_templates where id = p_id for update;
  if not found then raise exception 'BM_PO_TEMPLATE_NOT_FOUND'; end if;
  if v_row.created_by <> p_actor and v_role <> 'Admin' then raise exception 'BM_ACCESS_DENIED'; end if;
  -- Orders keep their template name snapshot; drafts simply lose the link.
  delete from public.bm_purchase_order_templates where id = p_id;
  perform public.bm_write_audit(p_actor, 'purchase-order.template.delete', 'stock-purchase-order-template', p_id,
    jsonb_build_object('name', v_row.name));
end;
$$;

-- ---------------------------------------------------------------------------
-- Save a draft or confirm an order (one transaction, idempotent per client key)
-- Input: {id?, client_key, template_id?, confirm, use_saved_signature, lines:[{stock_item_id, order_quantity}]}
-- ---------------------------------------------------------------------------
create or replace function public.save_bm_purchase_order(p_actor uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.bm_require_role(p_actor, array['Admin', 'Staff']);
  v_id uuid; v_key uuid; v_template uuid; v_template_name text; v_confirm boolean;
  v_row public.bm_purchase_orders%rowtype; v_positive boolean;
  v_year integer; v_n integer; v_number text;
begin
  if p_data is null or jsonb_typeof(p_data -> 'lines') is distinct from 'array' or jsonb_array_length(p_data -> 'lines') > 500
    or length(p_data::text) > 200000 then raise exception 'BM_PO_LINES_INVALID'; end if;
  begin
    v_id := nullif(p_data ->> 'id', '')::uuid;
    v_key := nullif(p_data ->> 'client_key', '')::uuid;
    v_template := nullif(p_data ->> 'template_id', '')::uuid;
    v_confirm := coalesce((p_data ->> 'confirm')::boolean, false);
  exception when others then raise exception 'BM_PO_INPUT_INVALID'; end;
  if v_key is null and v_id is null then raise exception 'BM_IDEMPOTENCY_KEY_REQUIRED'; end if;

  if v_id is null then
    -- A retried "create" (lost response, double click) resumes the same order.
    perform pg_advisory_xact_lock(hashtext(p_actor::text), hashtext(v_key::text));
    select * into v_row from public.bm_purchase_orders where created_by = p_actor and client_key = v_key for update;
  else
    select * into v_row from public.bm_purchase_orders where id = v_id for update;
    if not found then raise exception 'BM_PO_NOT_FOUND'; end if;
    if v_row.created_by <> p_actor then raise exception 'BM_ACCESS_DENIED'; end if;
  end if;
  if v_row.id is not null and v_row.status <> 'draft' then
    -- Confirming twice returns the same order and number; nothing is rewritten.
    if v_confirm and v_row.status = 'ordered' then
      return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'po_number', v_row.po_number,
        'already', true, 'order_revision', v_row.order_revision);
    end if;
    raise exception 'BM_PO_NOT_EDITABLE';
  end if;

  if v_template is not null then
    select name into v_template_name from public.bm_purchase_order_templates where id = v_template;
    if v_template_name is null then v_template := null; end if;
  end if;

  v_positive := public.bm_po_check_quantities(p_data -> 'lines');
  if v_confirm and not v_positive then raise exception 'BM_PO_EMPTY'; end if;

  if v_row.id is null then
    if v_key is null then raise exception 'BM_IDEMPOTENCY_KEY_REQUIRED'; end if;
    insert into public.bm_purchase_orders(client_key, created_by, created_by_name, template_id, template_name_snapshot)
      values (v_key, p_actor, public.bm_po_actor_name(p_actor), v_template, v_template_name) returning * into v_row;
  else
    update public.bm_purchase_orders set template_id = v_template, template_name_snapshot = v_template_name, updated_at = now()
      where id = v_row.id returning * into v_row;
  end if;
  perform public.bm_po_write_lines(v_row.id, p_data -> 'lines', v_confirm, v_confirm);

  if v_confirm then
    -- Numbers come from the database under a row lock: unique under concurrent confirmations.
    v_year := extract(year from (now() at time zone 'Asia/Bangkok'))::integer + 543;
    insert into public.bm_purchase_order_counters(year_be, last_number) values (v_year, 1)
      on conflict (year_be) do update set last_number = public.bm_purchase_order_counters.last_number + 1
      returning last_number into v_n;
    v_number := 'PO-' || v_year::text || '-' || lpad(v_n::text, 4, '0');
    -- Same window the metrics used: now() is fixed for the whole transaction.
    update public.bm_purchase_orders set status = 'ordered', po_number = v_number, confirmed_by = p_actor, confirmed_at = now(),
      usage_period_start = now() - interval '30 days', usage_period_end = now(), updated_at = now(),
      signer_name_snapshot = public.bm_po_actor_name(p_actor),
      signature_png_snapshot = public.bm_po_saved_signature(p_actor, p_data -> 'use_saved_signature')
      where id = v_row.id returning * into v_row;
    perform public.bm_write_audit(p_actor, 'purchase-order.confirm', 'stock-purchase-order', v_row.id,
      jsonb_build_object('poNumber', v_number, 'signed', v_row.signature_png_snapshot is not null));
  end if;
  return jsonb_build_object('id', v_row.id, 'status', v_row.status, 'po_number', v_row.po_number,
    'already', false, 'order_revision', v_row.order_revision);
end;
$$;

-- Before the seller acknowledges: the creator, or any Admin, may revise. Number and order date stay; the editor re-signs.
create or replace function public.revise_bm_purchase_order(p_actor uuid, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.bm_require_role(p_actor, array['Admin', 'Staff']);
  v_id uuid; v_revision integer; v_row public.bm_purchase_orders%rowtype;
begin
  if p_data is null or jsonb_typeof(p_data -> 'lines') is distinct from 'array' or jsonb_array_length(p_data -> 'lines') > 500
    or length(p_data::text) > 200000 then raise exception 'BM_PO_LINES_INVALID'; end if;
  begin
    v_id := (p_data ->> 'id')::uuid;
    v_revision := (p_data ->> 'expected_revision')::integer;
  exception when others then raise exception 'BM_PO_INPUT_INVALID'; end;
  if v_id is null or v_revision is null or v_revision < 0 then raise exception 'BM_PO_INPUT_INVALID'; end if;
  select * into v_row from public.bm_purchase_orders where id = v_id for update;
  if not found then raise exception 'BM_PO_NOT_FOUND'; end if;
  if v_row.created_by <> p_actor and v_role <> 'Admin' then raise exception 'BM_ACCESS_DENIED'; end if;
  if v_row.status <> 'ordered' or v_row.acknowledged_at is not null then raise exception 'BM_PO_NOT_EDITABLE'; end if;
  if v_row.order_revision <> v_revision then raise exception 'BM_PO_REVISION_CHANGED'; end if;
  if not public.bm_po_check_quantities(p_data -> 'lines') then raise exception 'BM_PO_EMPTY'; end if;

  perform set_config('bm.po_write', 'revise', true);
  perform public.bm_po_write_lines(v_id, p_data -> 'lines', true, true);
  update public.bm_purchase_orders set
    order_revision = order_revision + 1, updated_at = clock_timestamp(),
    usage_period_start = now() - interval '30 days', usage_period_end = now(), confirmed_by = p_actor,
    signer_name_snapshot = public.bm_po_actor_name(p_actor),
    signature_png_snapshot = public.bm_po_saved_signature(p_actor, p_data -> 'use_saved_signature')
    where id = v_id returning * into v_row;
  perform set_config('bm.po_write', '', true);
  perform public.bm_write_audit(p_actor, 'purchase-order.revise', 'stock-purchase-order', v_id,
    jsonb_build_object('poNumber', v_row.po_number, 'revision', v_row.order_revision, 'signed', v_row.signature_png_snapshot is not null));
  return jsonb_build_object('id', v_id, 'status', v_row.status, 'po_number', v_row.po_number,
    'already', false, 'order_revision', v_row.order_revision);
end;
$$;

create or replace function public.delete_bm_purchase_order_draft(p_actor uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.bm_require_role(p_actor, array['Admin', 'Staff']); v_row public.bm_purchase_orders%rowtype;
begin
  select * into v_row from public.bm_purchase_orders where id = p_id for update;
  if not found or v_row.created_by <> p_actor then raise exception 'BM_PO_NOT_FOUND'; end if;
  if v_row.status <> 'draft' then raise exception 'BM_PO_NOT_EDITABLE'; end if;
  delete from public.bm_purchase_orders where id = p_id;
  perform public.bm_write_audit(p_actor, 'purchase-order.draft.delete', 'stock-purchase-order', p_id, '{}'::jsonb);
end;
$$;

-- The orderer or any Admin may cancel an ordered PO. Cancelling twice does nothing. Not reversible.
create or replace function public.cancel_bm_purchase_order(p_actor uuid, p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.bm_require_role(p_actor, array['Admin', 'Staff']); v_row public.bm_purchase_orders%rowtype;
begin
  select * into v_row from public.bm_purchase_orders where id = p_id for update;
  if not found or (v_row.status = 'draft' and v_row.created_by <> p_actor) then raise exception 'BM_PO_NOT_FOUND'; end if;
  if v_row.status = 'cancelled' then return; end if;
  if v_row.status <> 'ordered' then raise exception 'BM_PO_NOT_EDITABLE'; end if;
  if v_row.created_by <> p_actor and v_role <> 'Admin' then raise exception 'BM_ACCESS_DENIED'; end if;
  update public.bm_purchase_orders set status = 'cancelled', cancelled_by = p_actor, cancelled_at = now(), updated_at = now()
    where id = p_id;
  perform public.bm_write_audit(p_actor, 'purchase-order.cancel', 'stock-purchase-order', p_id,
    jsonb_build_object('poNumber', v_row.po_number));
end;
$$;

-- ---------------------------------------------------------------------------
-- Sales representative acknowledgement (first writer wins; revision checked under the same row lock)
-- ---------------------------------------------------------------------------
create or replace function public.confirm_bm_purchase_order_as_seller(p_actor uuid, p_id uuid, p_use_saved_signature boolean, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_row public.bm_purchase_orders%rowtype;
begin
  perform public.bm_require_role(p_actor, array['SalesRep']);
  select * into v_row from public.bm_purchase_orders where id = p_id for update;
  if not found or v_row.status = 'draft' then raise exception 'BM_PO_NOT_FOUND'; end if;
  if v_row.status <> 'ordered' then raise exception 'BM_PO_SELLER_NOT_ORDERED'; end if;
  -- Retried requests and concurrent confirmations preserve the first actor and timestamp.
  if v_row.acknowledged_at is null then
    if p_expected_revision is distinct from v_row.order_revision then raise exception 'BM_PO_REVISION_CHANGED'; end if;
    perform set_config('bm.po_write', 'seller-confirm', true);
    update public.bm_purchase_orders set acknowledged_at = clock_timestamp(), acknowledged_by = p_actor,
      acknowledged_by_name = public.bm_po_actor_name(p_actor),
      acknowledged_signature_png_snapshot = case when p_use_saved_signature is true
        then (select s.signature_png from public.bm_user_signers s where s.user_id = p_actor) else null end
      where id = p_id returning * into v_row;
    perform set_config('bm.po_write', '', true);
    perform public.bm_write_audit(p_actor, 'purchase-order.seller-confirm', 'stock-purchase-order', p_id,
      jsonb_build_object('poNumber', v_row.po_number, 'revision', v_row.order_revision,
        'signed', v_row.acknowledged_signature_png_snapshot is not null));
  end if;
  return jsonb_build_object('acknowledged_at', v_row.acknowledged_at, 'acknowledged_by', v_row.acknowledged_by,
    'acknowledged_by_name', v_row.acknowledged_by_name,
    'signed', v_row.acknowledged_signature_png_snapshot is not null);
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants: service role only, as every other function in this schema.
-- ---------------------------------------------------------------------------
do $$
declare v_fn text;
begin
  foreach v_fn in array array[
    'bm_po_guard_order()', 'bm_po_guard_lines()', 'bm_purchase_order_metrics(uuid[])', 'bm_po_actor_name(uuid)',
    'bm_po_parse_items(jsonb,boolean,uuid[])', 'bm_po_check_quantities(jsonb)', 'bm_po_write_lines(uuid,jsonb,boolean,boolean)',
    'bm_po_saved_signature(uuid,jsonb)',
    'save_bm_purchase_order_template(uuid,jsonb)', 'delete_bm_purchase_order_template(uuid,uuid)',
    'save_bm_purchase_order(uuid,jsonb)', 'revise_bm_purchase_order(uuid,jsonb)',
    'delete_bm_purchase_order_draft(uuid,uuid)', 'cancel_bm_purchase_order(uuid,uuid)',
    'confirm_bm_purchase_order_as_seller(uuid,uuid,boolean,integer)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', v_fn);
    execute format('grant execute on function public.%s to service_role', v_fn);
  end loop;
end $$;

notify pgrst, 'reload schema';
