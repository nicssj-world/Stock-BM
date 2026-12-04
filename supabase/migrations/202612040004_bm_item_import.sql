-- Item Master import from supplier Bill files, ported from CHEM-IMMUNO-QMS (origin/main 2620830):
--   src/app/actions/supplier-product-resolution.ts (create a product from an unmatched Bill row)
--   20260929093301_ci_incremental_product_import + 20260929112042_ci_import_batch_lifecycle (staged import, review, apply).
-- Owner decisions (2026-12-04): the file is the same 9-column supplier Bill; category, unit, minimum and Lot/Expiry tracking
-- are entered on the review screen; Admin and Staff may create items.
-- Only new Item Master rows, their vendor link and approved supplier codes are written.
-- No existing item is changed, and no lot, balance or stock transaction is created.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.bm_code_norm(p_value text)
returns text language sql immutable set search_path = public as $$
  select upper(regexp_replace(coalesce(p_value, ''), '[^A-Za-z0-9]', '', 'g'))
$$;

create or replace function public.bm_name_norm(p_value text)
returns text language sql immutable set search_path = public as $$
  select lower(regexp_replace(btrim(coalesce(p_value, '')), '\s+', ' ', 'g'))
$$;

-- Why a new item from this Bill row would be ambiguous, or null. Never guesses: the user must link the existing item instead.
create or replace function public.bm_new_item_conflict(p_vendor uuid, p_item_code text, p_name text, p_rdth text, p_material text)
returns text language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.bm_stock_items i where lower(btrim(i.item_code)) = lower(btrim(p_item_code))) then 'BM_ITEM_CODE_TAKEN'
    when exists (select 1 from public.bm_stock_items i where i.is_active and public.bm_name_norm(i.name) = public.bm_name_norm(p_name)) then 'BM_ITEM_NAME_TAKEN'
    when exists (select 1 from public.bm_stock_items i
      where i.catalog_no_normalized <> '' and (
        i.catalog_no_normalized in (public.bm_code_norm(p_rdth), public.bm_code_norm(p_material))
        or ltrim(i.catalog_no_normalized, '0') in (ltrim(public.bm_code_norm(p_rdth), '0'), ltrim(public.bm_code_norm(p_material), '0')))
      or public.bm_code_norm(i.item_code) in (public.bm_code_norm(p_rdth), public.bm_code_norm(p_material))) then 'BM_ITEM_SUPPLIER_CODE_TAKEN'
    when exists (select 1 from public.bm_supplier_item_codes c where c.vendor_id = p_vendor and c.status in ('pending', 'approved')
      and ((c.code_kind = 'rdth' and c.code_normalized = public.bm_code_norm(p_rdth))
        or (c.code_kind = 'material' and c.code_normalized = public.bm_code_norm(p_material)))) then 'BM_ITEM_SUPPLIER_CODE_TAKEN'
    else null end
$$;

-- Creates one item from a Bill row: the item, its vendor link and both supplier codes (approved), in one transaction.
create or replace function public.bm_create_item_from_bill(p_actor uuid, p_vendor uuid, p_data jsonb, p_source text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_code text := btrim(coalesce(p_data ->> 'item_code', ''));
  v_name text := btrim(coalesce(p_data ->> 'name', ''));
  v_unit text := btrim(coalesce(p_data ->> 'unit', ''));
  v_rdth text := btrim(coalesce(p_data ->> 'rdth_code', ''));
  v_material text := btrim(coalesce(p_data ->> 'material_no', ''));
  v_description text := nullif(btrim(coalesce(p_data ->> 'description', '')), '');
  v_category uuid; v_minimum numeric; v_warning integer; v_lot boolean; v_expiry boolean; v_conflict text; v_id uuid;
begin
  begin
    v_category := (p_data ->> 'category_id')::uuid;
    v_minimum := coalesce((p_data ->> 'minimum_stock')::numeric, 0);
    v_warning := coalesce((p_data ->> 'expiry_warning_days')::integer, 90);
    v_lot := (p_data ->> 'track_lot')::boolean;
    v_expiry := (p_data ->> 'track_expiry')::boolean;
  exception when others then raise exception 'BM_ITEM_INPUT_INVALID'; end;
  if length(v_code) not between 1 and 80 or length(v_name) not between 1 and 180 or length(v_unit) not between 1 and 40
    or v_category is null or v_minimum is null or v_minimum < 0 or v_warning is null or v_warning not between 0 and 3650
    or v_lot is null or v_expiry is null or (v_expiry and not v_lot)
    or length(v_rdth) > 120 or length(v_material) > 120 or public.bm_code_norm(v_rdth) = '' or public.bm_code_norm(v_material) = ''
    or coalesce(length(v_description), 0) > 500 then
    raise exception 'BM_ITEM_INPUT_INVALID';
  end if;
  if not exists (select 1 from public.bm_stock_categories where id = v_category and is_active) then raise exception 'BM_ITEM_CATEGORY_INVALID'; end if;
  if not exists (select 1 from public.bm_vendors where id = p_vendor and is_active) then raise exception 'BM_VENDOR_NOT_FOUND'; end if;
  -- Serialise item creation so two people cannot create the same item from the same Bill at once.
  perform pg_advisory_xact_lock(hashtext('bm-item-create-from-bill'));
  v_conflict := public.bm_new_item_conflict(p_vendor, v_code, v_name, v_rdth, v_material);
  if v_conflict is not null then raise exception '%', v_conflict; end if;

  insert into public.bm_stock_items(item_code, name, category_id, unit, minimum_stock, expiry_warning_days, catalog_no, track_lot, track_expiry, created_by)
    values (v_code, v_name, v_category, v_unit, v_minimum, v_warning, v_rdth, v_lot, v_expiry, p_actor) returning id into v_id;
  insert into public.bm_stock_item_vendors(stock_item_id, vendor_id, vendor_catalog_no, created_by) values (v_id, p_vendor, v_rdth, p_actor);
  insert into public.bm_supplier_item_codes(vendor_id, code_kind, code_raw, code_normalized, stock_item_id, description_text, status, requested_by, reviewed_by, reviewed_at)
    values (p_vendor, 'rdth', v_rdth, public.bm_code_norm(v_rdth), v_id, v_description, 'approved', p_actor, p_actor, now()),
           (p_vendor, 'material', v_material, public.bm_code_norm(v_material), v_id, v_description, 'approved', p_actor, p_actor, now());
  perform public.bm_write_audit(p_actor, 'stock.item.create-from-bill', 'stock-item', v_id,
    jsonb_build_object('source', p_source, 'vendorId', p_vendor, 'itemCode', v_code, 'rdthCode', v_rdth, 'materialNo', v_material));
  return v_id;
end;
$$;

-- Receiving: create one item from an unmatched Bill row (CHEM createSupplierExcelProduct). Admin or Staff.
create or replace function public.create_bm_item_from_supplier(p_actor uuid, p_vendor uuid, p_data jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
begin
  perform public.bm_require_role(p_actor, array['Admin', 'Staff']);
  return public.bm_create_item_from_bill(p_actor, p_vendor, p_data, 'receiving');
end;
$$;

-- ---------------------------------------------------------------------------
-- Staged import of a whole Bill file (CHEM incremental import): preview -> applied | cancelled.
-- ---------------------------------------------------------------------------
create table if not exists public.bm_item_import_batches (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.bm_vendors(id),
  source_filename text not null check (length(btrim(source_filename)) between 1 and 255),
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  bill_number text not null,
  bill_date date not null,
  status text not null default 'preview' check (status in ('preview', 'applied', 'cancelled')),
  row_count integer not null check (row_count between 1 and 500),
  staged_by uuid not null references public.nipt_users(id),
  staged_at timestamptz not null default now(),
  applied_by uuid references public.nipt_users(id),
  applied_at timestamptz,
  cancelled_by uuid references public.nipt_users(id),
  cancelled_at timestamptz,
  check ((status = 'applied') = (applied_by is not null and applied_at is not null)),
  check ((status = 'cancelled') = (cancelled_by is not null and cancelled_at is not null))
);
-- One open review at a time, like CHEM.
create unique index if not exists bm_item_import_one_preview on public.bm_item_import_batches(status) where status = 'preview';

create table if not exists public.bm_item_import_rows (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.bm_item_import_batches(id),
  line_no integer not null check (line_no between 1 and 500),
  excel_rows integer[] not null check (cardinality(excel_rows) between 1 and 500),
  rdth_code text not null,
  material_no text not null,
  description text not null,
  disposition text not null check (disposition in ('New', 'Existing', 'Conflict', 'Duplicate in file')),
  stock_item_id uuid references public.bm_stock_items(id),
  details text,
  created_item_id uuid references public.bm_stock_items(id),
  unique (batch_id, line_no),
  check (disposition <> 'Existing' or stock_item_id is not null)
);

alter table public.bm_item_import_batches enable row level security;
alter table public.bm_item_import_rows enable row level security;
drop policy if exists bm_item_import_batches_read on public.bm_item_import_batches;
create policy bm_item_import_batches_read on public.bm_item_import_batches for select to authenticated using (public.current_bm_role() in ('Admin', 'Staff'));
drop policy if exists bm_item_import_rows_read on public.bm_item_import_rows;
create policy bm_item_import_rows_read on public.bm_item_import_rows for select to authenticated using (public.current_bm_role() in ('Admin', 'Staff'));
revoke all on public.bm_item_import_batches, public.bm_item_import_rows from public, anon, authenticated;
grant select on public.bm_item_import_batches, public.bm_item_import_rows to authenticated;
grant all on public.bm_item_import_batches, public.bm_item_import_rows to service_role;

-- Import evidence is immutable: rows change only while their batch is applied by apply_bm_item_import, and are never deleted.
create or replace function public.bm_item_import_row_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' and coalesce(current_setting('bm.item_import_apply', true), '') = old.batch_id::text
    and new.id = old.id and new.batch_id = old.batch_id and new.line_no = old.line_no and new.excel_rows = old.excel_rows
    and new.rdth_code = old.rdth_code and new.material_no = old.material_no and new.description = old.description
    and new.disposition = old.disposition and new.stock_item_id is not distinct from old.stock_item_id
    and new.details is not distinct from old.details and old.created_item_id is null then
    return new;
  end if;
  raise exception 'BM_ITEM_IMPORT_IMMUTABLE';
end;
$$;
drop trigger if exists bm_item_import_row_guard on public.bm_item_import_rows;
create trigger bm_item_import_row_guard before update or delete on public.bm_item_import_rows
  for each row execute function public.bm_item_import_row_guard();

create or replace function public.bm_item_import_batch_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' or old.status <> 'preview' or new.status = 'preview'
    or new.vendor_id <> old.vendor_id or new.source_sha256 <> old.source_sha256 or new.row_count <> old.row_count
    or new.staged_by <> old.staged_by or new.staged_at <> old.staged_at then
    raise exception 'BM_ITEM_IMPORT_IMMUTABLE';
  end if;
  return new;
end;
$$;
drop trigger if exists bm_item_import_batch_guard on public.bm_item_import_batches;
create trigger bm_item_import_batch_guard before update or delete on public.bm_item_import_batches
  for each row execute function public.bm_item_import_batch_guard();

-- Stages a parsed Bill. p_rows: [{rdth_code, material_no, description, excel_rows[], match_status, stock_item_id?, details?}]
-- (one per product). The database re-checks every proposed new row and every matched item.
create or replace function public.stage_bm_item_import(p_actor uuid, p_vendor uuid, p_file jsonb, p_rows jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid; v_row jsonb; v_line integer := 0; v_disposition text; v_item uuid; v_details text; v_conflict text;
begin
  perform public.bm_require_role(p_actor, array['Admin', 'Staff']);
  if not exists (select 1 from public.bm_vendors where id = p_vendor and is_active) then raise exception 'BM_VENDOR_NOT_FOUND'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 500 or length(p_rows::text) > 400000 then
    raise exception 'BM_ITEM_IMPORT_INVALID';
  end if;
  if exists (select 1 from public.bm_item_import_batches where status = 'preview') then raise exception 'BM_ITEM_IMPORT_PREVIEW_OPEN'; end if;
  begin
    insert into public.bm_item_import_batches(vendor_id, source_filename, source_sha256, bill_number, bill_date, row_count, staged_by)
      values (p_vendor, btrim(p_file ->> 'filename'), lower(p_file ->> 'sha256'), btrim(p_file ->> 'bill_number'), (p_file ->> 'bill_date')::date,
        jsonb_array_length(p_rows), p_actor) returning id into v_id;
  exception
    when unique_violation then raise exception 'BM_ITEM_IMPORT_PREVIEW_OPEN';
    when others then raise exception 'BM_ITEM_IMPORT_INVALID';
  end;
  for v_row in select value from jsonb_array_elements(p_rows) loop
    v_line := v_line + 1;
    v_details := nullif(left(btrim(coalesce(v_row ->> 'details', '')), 500), '');
    v_item := null;
    case v_row ->> 'match_status'
      when 'matched' then
        begin v_item := (v_row ->> 'stock_item_id')::uuid; exception when others then raise exception 'BM_ITEM_IMPORT_INVALID'; end;
        if not exists (select 1 from public.bm_stock_items where id = v_item and is_active) then raise exception 'BM_ITEM_IMPORT_INVALID'; end if;
        v_disposition := 'Existing';
      when 'missing' then
        v_conflict := public.bm_new_item_conflict(p_vendor, v_row ->> 'rdth_code', v_row ->> 'description', v_row ->> 'rdth_code', v_row ->> 'material_no');
        v_disposition := case when v_conflict is null then 'New' else 'Conflict' end;
        v_details := coalesce(v_details, v_conflict);
      when 'conflict' then v_disposition := 'Conflict';
      when 'duplicate' then v_disposition := 'Duplicate in file';
      else raise exception 'BM_ITEM_IMPORT_INVALID';
    end case;
    begin
      insert into public.bm_item_import_rows(batch_id, line_no, excel_rows, rdth_code, material_no, description, disposition, stock_item_id, details)
        values (v_id, v_line, array(select (x)::integer from jsonb_array_elements_text(v_row -> 'excel_rows') x),
          left(btrim(v_row ->> 'rdth_code'), 120), left(btrim(v_row ->> 'material_no'), 120), left(btrim(v_row ->> 'description'), 500),
          v_disposition, v_item, v_details);
    exception when others then raise exception 'BM_ITEM_IMPORT_INVALID';
    end;
  end loop;
  perform public.bm_write_audit(p_actor, 'stock.item-import.stage', 'stock-item-import', v_id,
    jsonb_build_object('fileName', p_file ->> 'filename', 'sha256', p_file ->> 'sha256', 'rows', v_line));
  return v_id;
end;
$$;

-- Applies the review: p_edits = [{row_id, skip?, item_code, name, category_id, unit, minimum_stock, expiry_warning_days, track_lot, track_expiry}]
-- for every New row. All or nothing: any row that now conflicts stops the whole import.
create or replace function public.apply_bm_item_import(p_actor uuid, p_batch uuid, p_edits jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_batch public.bm_item_import_batches%rowtype; v_row public.bm_item_import_rows%rowtype; v_edit jsonb; v_item uuid; v_created integer := 0;
begin
  perform public.bm_require_role(p_actor, array['Admin', 'Staff']);
  select * into v_batch from public.bm_item_import_batches where id = p_batch for update;
  if not found or v_batch.status <> 'preview' then raise exception 'BM_ITEM_IMPORT_STATE_INVALID'; end if;
  if p_edits is null or jsonb_typeof(p_edits) <> 'array' then raise exception 'BM_ITEM_IMPORT_INVALID'; end if;
  perform set_config('bm.item_import_apply', p_batch::text, true);
  for v_row in select * from public.bm_item_import_rows where batch_id = p_batch and disposition = 'New' order by line_no loop
    select value into v_edit from jsonb_array_elements(p_edits) where value ->> 'row_id' = v_row.id::text limit 1;
    if v_edit is null then raise exception 'BM_ITEM_IMPORT_EDIT_MISSING'; end if;
    if coalesce((v_edit ->> 'skip')::boolean, false) then continue; end if;
    v_item := public.bm_create_item_from_bill(p_actor, v_batch.vendor_id,
      v_edit || jsonb_build_object('rdth_code', v_row.rdth_code, 'material_no', v_row.material_no, 'description', v_row.description),
      'item-import:' || p_batch::text);
    update public.bm_item_import_rows set created_item_id = v_item where id = v_row.id;
    v_created := v_created + 1;
  end loop;
  perform set_config('bm.item_import_apply', '', true);
  update public.bm_item_import_batches set status = 'applied', applied_by = p_actor, applied_at = now() where id = p_batch;
  perform public.bm_write_audit(p_actor, 'stock.item-import.apply', 'stock-item-import', p_batch, jsonb_build_object('created', v_created));
  return v_created;
end;
$$;

-- Discards an open review without touching the Item Master. The stager or an Admin.
create or replace function public.cancel_bm_item_import(p_actor uuid, p_batch uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_role text := public.bm_require_role(p_actor, array['Admin', 'Staff']); v_batch public.bm_item_import_batches%rowtype;
begin
  select * into v_batch from public.bm_item_import_batches where id = p_batch for update;
  if not found or v_batch.status <> 'preview' then raise exception 'BM_ITEM_IMPORT_STATE_INVALID'; end if;
  if v_batch.staged_by <> p_actor and v_role <> 'Admin' then raise exception 'BM_ACCESS_DENIED'; end if;
  update public.bm_item_import_batches set status = 'cancelled', cancelled_by = p_actor, cancelled_at = now() where id = p_batch;
  perform public.bm_write_audit(p_actor, 'stock.item-import.cancel', 'stock-item-import', p_batch, '{}'::jsonb);
end;
$$;

do $$
declare v_fn text;
begin
  foreach v_fn in array array[
    'bm_code_norm(text)', 'bm_name_norm(text)', 'bm_new_item_conflict(uuid,text,text,text,text)', 'bm_create_item_from_bill(uuid,uuid,jsonb,text)',
    'create_bm_item_from_supplier(uuid,uuid,jsonb)', 'bm_item_import_row_guard()', 'bm_item_import_batch_guard()',
    'stage_bm_item_import(uuid,uuid,jsonb,jsonb)', 'apply_bm_item_import(uuid,uuid,jsonb)', 'cancel_bm_item_import(uuid,uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', v_fn);
    execute format('grant execute on function public.%s to service_role', v_fn);
  end loop;
end $$;

notify pgrst, 'reload schema';
