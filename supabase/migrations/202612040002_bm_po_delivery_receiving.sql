-- Delivery notes on purchase orders and their link to receiving, ported from CHEM-IMMUNO-QMS (origin/main 2620830):
--   20261202125100 delivery Excel, 20261202144500 Admin upload, 20261202135500 delivery receiving.
-- Differences for Stock-BM:
--   * files live in the existing private bucket bm-quality with metadata in bm_attachments
--     (module 'stock', entity_type 'purchase-order-delivery', entity_id = purchase order id);
--   * receiving creates a bm_receipts draft from the parsed Bill, so one delivery file is linked to at most one
--     receipt that is not cancelled (cancelling the draft frees the file again);
--   * received quantities come from confirmed receipts whose stock transaction was not reversed.
-- The stock ledger is still written only by confirm_bm_receipt. No live receive function is changed here.

-- ---------------------------------------------------------------------------
-- Delivery files: insert-only evidence. Upload only after the seller acknowledged and before cancellation,
-- by the acknowledging sales representative or an Admin.
-- ---------------------------------------------------------------------------
create or replace function public.bm_po_delivery_attachment_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_order public.bm_purchase_orders%rowtype; v_role text;
begin
  if tg_op = 'INSERT' then
    if new.entity_type <> 'purchase-order-delivery' then return new; end if;
    if new.module <> 'stock' or new.entity_id is null or new.uploaded_by is null or new.kind <> 'delivery-note' then
      raise exception 'BM_PO_DELIVERY_INVALID';
    end if;
    select * into v_order from public.bm_purchase_orders where id = new.entity_id for share;
    if not found or v_order.status <> 'ordered' or v_order.acknowledged_at is null then raise exception 'BM_PO_DELIVERY_NOT_ALLOWED'; end if;
    v_role := public.assert_bm_stock_actor(new.uploaded_by);
    if not ((v_role = 'SalesRep' and v_order.acknowledged_by = new.uploaded_by) or v_role = 'Admin') then
      raise exception 'BM_ACCESS_DENIED';
    end if;
    return new;
  end if;
  if old.entity_type = 'purchase-order-delivery' then raise exception 'BM_PO_DELIVERY_IMMUTABLE'; end if;
  if tg_op = 'UPDATE' and new.entity_type = 'purchase-order-delivery' then raise exception 'BM_PO_DELIVERY_IMMUTABLE'; end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
drop trigger if exists bm_po_delivery_attachment_guard on public.bm_attachments;
create trigger bm_po_delivery_attachment_guard before insert or update or delete on public.bm_attachments
  for each row execute function public.bm_po_delivery_attachment_guard();

-- ---------------------------------------------------------------------------
-- Link: delivery file -> receipt. Bill identity is recorded from the server-side parse of the stored file.
-- ---------------------------------------------------------------------------
create table if not exists public.bm_po_delivery_receipts (
  id uuid primary key default gen_random_uuid(),
  purchase_order_id uuid not null references public.bm_purchase_orders(id),
  attachment_id uuid not null references public.bm_attachments(id),
  receipt_id uuid not null unique references public.bm_receipts(id),
  vendor_id uuid not null references public.bm_vendors(id),
  bill_number text not null check (length(btrim(bill_number)) between 1 and 200),
  bill_date date not null,
  created_by uuid not null references public.nipt_users(id),
  created_at timestamptz not null default now()
);
create index if not exists bm_po_delivery_receipts_attachment on public.bm_po_delivery_receipts(attachment_id);
create index if not exists bm_po_delivery_receipts_bill on public.bm_po_delivery_receipts(vendor_id, lower(btrim(bill_number)));
create index if not exists bm_po_delivery_receipts_order on public.bm_po_delivery_receipts(purchase_order_id);

alter table public.bm_po_delivery_receipts enable row level security;
drop policy if exists bm_po_delivery_receipts_read on public.bm_po_delivery_receipts;
create policy bm_po_delivery_receipts_read on public.bm_po_delivery_receipts for select to authenticated
  using (public.current_bm_role() in ('Admin', 'Staff'));
revoke all on public.bm_po_delivery_receipts from public, anon, authenticated;
grant select on public.bm_po_delivery_receipts to authenticated;
grant all on public.bm_po_delivery_receipts to service_role;

-- Links are evidence: never edited or removed.
create or replace function public.bm_po_delivery_link_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'BM_PO_DELIVERY_IMMUTABLE';
end;
$$;
drop trigger if exists bm_po_delivery_link_guard on public.bm_po_delivery_receipts;
create trigger bm_po_delivery_link_guard before update or delete on public.bm_po_delivery_receipts
  for each row execute function public.bm_po_delivery_link_guard();

-- Links a just-created draft receipt to a delivery file. Duplicate and conflicting claims fail closed.
create or replace function public.link_bm_po_delivery_receipt(p_actor uuid, p_order uuid, p_attachment uuid, p_receipt uuid,
  p_vendor uuid, p_bill_number text, p_bill_date date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_order public.bm_purchase_orders%rowtype; v_receipt public.bm_receipts%rowtype; v_prior public.bm_po_delivery_receipts%rowtype;
  v_bill text := btrim(coalesce(p_bill_number, '')); v_id uuid;
begin
  perform public.bm_require_role(p_actor, array['Admin', 'Staff']);
  if v_bill = '' or p_bill_date is null or p_vendor is null then raise exception 'BM_PO_DELIVERY_INVALID'; end if;
  -- Same lock order for every claim of this Bill, then the order row.
  perform pg_advisory_xact_lock(hashtext(p_vendor::text), hashtext(lower(v_bill)));
  select * into v_order from public.bm_purchase_orders where id = p_order for update;
  if not found or v_order.status <> 'ordered' or v_order.acknowledged_at is null then raise exception 'BM_PO_DELIVERY_NOT_RECEIVABLE'; end if;
  if not exists (select 1 from public.bm_attachments a where a.id = p_attachment and a.module = 'stock'
      and a.entity_type = 'purchase-order-delivery' and a.entity_id = p_order) then
    raise exception 'BM_PO_DELIVERY_FILE_NOT_FOUND';
  end if;
  select * into v_receipt from public.bm_receipts where id = p_receipt for update;
  if not found or v_receipt.status <> 'draft' or v_receipt.created_by <> p_actor or v_receipt.vendor_id <> p_vendor then
    raise exception 'BM_PO_DELIVERY_INVALID';
  end if;
  -- One file has one Bill identity, and only one receipt that is not cancelled at a time.
  for v_prior in select l.* from public.bm_po_delivery_receipts l where l.attachment_id = p_attachment loop
    if v_prior.vendor_id <> p_vendor or lower(btrim(v_prior.bill_number)) <> lower(v_bill) or v_prior.bill_date <> p_bill_date then
      raise exception 'BM_PO_DELIVERY_BILL_CONFLICT';
    end if;
    if exists (select 1 from public.bm_receipts r where r.id = v_prior.receipt_id and r.status <> 'cancelled') then
      raise exception 'BM_PO_DELIVERY_BUSY';
    end if;
  end loop;
  -- The same supplier Bill cannot be claimed for a different purchase order or file.
  if exists (select 1 from public.bm_po_delivery_receipts l where l.vendor_id = p_vendor and lower(btrim(l.bill_number)) = lower(v_bill)
      and (l.purchase_order_id <> p_order or l.attachment_id <> p_attachment)) then
    raise exception 'BM_PO_DELIVERY_BILL_CONFLICT';
  end if;
  insert into public.bm_po_delivery_receipts(purchase_order_id, attachment_id, receipt_id, vendor_id, bill_number, bill_date, created_by)
    values (p_order, p_attachment, p_receipt, p_vendor, v_bill, p_bill_date, p_actor) returning id into v_id;
  perform public.bm_write_audit(p_actor, 'purchase-order.delivery.receive', 'stock-purchase-order', p_order,
    jsonb_build_object('poNumber', v_order.po_number, 'attachmentId', p_attachment, 'receiptId', p_receipt, 'billNumber', v_bill));
  return v_id;
end;
$$;

-- A linked receipt keeps its vendor, and cannot be confirmed against a cancelled purchase order.
create or replace function public.bm_po_delivery_receipt_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_link public.bm_po_delivery_receipts%rowtype; v_status text;
begin
  select * into v_link from public.bm_po_delivery_receipts where receipt_id = old.id;
  if not found then return new; end if;
  if new.vendor_id is distinct from old.vendor_id then raise exception 'BM_PO_DELIVERY_HEADER_LOCKED'; end if;
  if old.status = 'draft' and new.status = 'confirmed' then
    select status into v_status from public.bm_purchase_orders where id = v_link.purchase_order_id for share;
    if v_status is distinct from 'ordered' then raise exception 'BM_PO_DELIVERY_NOT_RECEIVABLE'; end if;
  end if;
  return new;
end;
$$;
drop trigger if exists bm_po_delivery_receipt_guard on public.bm_receipts;
create trigger bm_po_delivery_receipt_guard before update on public.bm_receipts
  for each row execute function public.bm_po_delivery_receipt_guard();

-- ---------------------------------------------------------------------------
-- Queue and progress, derived from the receipts, never from a manually set flag.
-- ---------------------------------------------------------------------------
create or replace function public.bm_po_delivery_queue(p_order uuid default null)
returns table(purchase_order_id uuid, po_number text, order_status text, attachment_id uuid, file_name text, size_bytes bigint,
  uploaded_at timestamptz, uploaded_by uuid, uploader_name text, status text, receipt_id uuid, receipt_no text,
  receipt_created_by uuid, receipt_owner_name text, vendor_id uuid, bill_number text)
language sql stable security definer set search_path = public as $$
  select o.id, o.po_number, o.status, a.id, a.file_name, a.size_bytes, a.created_at, a.uploaded_by, u.display_name,
    case when r.status = 'confirmed' then 'received' when r.status = 'draft' then 'draft'
      when o.status = 'cancelled' then 'cancelled' else 'pending' end,
    r.id, r.receipt_no, r.created_by, ru.display_name, l.vendor_id, l.bill_number
  from public.bm_attachments a
  join public.bm_purchase_orders o on o.id = a.entity_id
  left join public.nipt_users u on u.id = a.uploaded_by
  left join lateral (
    select l.* from public.bm_po_delivery_receipts l join public.bm_receipts lr on lr.id = l.receipt_id
    where l.attachment_id = a.id order by (lr.status <> 'cancelled') desc, l.created_at desc limit 1
  ) l on true
  left join public.bm_receipts r on r.id = l.receipt_id and r.status <> 'cancelled'
  left join public.nipt_users ru on ru.id = r.created_by
  where a.module = 'stock' and a.entity_type = 'purchase-order-delivery'
    and (p_order is null or o.id = p_order)
  order by a.created_at desc
$$;

-- Net received per item on the order: confirmed linked receipts whose stock transaction was not reversed.
create or replace function public.bm_po_received_quantities(p_order uuid)
returns table(stock_item_id uuid, received numeric)
language sql stable security definer set search_path = public as $$
  select rl.stock_item_id, sum(rl.received_qty)::numeric
  from public.bm_po_delivery_receipts l
  join public.bm_receipts r on r.id = l.receipt_id and r.status = 'confirmed'
  join public.bm_receipt_lines rl on rl.receipt_id = r.id
  where l.purchase_order_id = p_order
    and exists (select 1 from public.bm_purchase_order_lines pl where pl.purchase_order_id = p_order and pl.stock_item_id = rl.stock_item_id)
    and not exists (select 1 from public.bm_stock_transactions rv where rv.transaction_type = 'reversal'
      and rv.source_transaction_id = r.stock_transaction_id)
  group by rl.stock_item_id
$$;

-- ---------------------------------------------------------------------------
-- Grants: service role only.
-- ---------------------------------------------------------------------------
do $$
declare v_fn text;
begin
  foreach v_fn in array array[
    'bm_po_delivery_attachment_guard()', 'bm_po_delivery_link_guard()', 'bm_po_delivery_receipt_guard()',
    'link_bm_po_delivery_receipt(uuid,uuid,uuid,uuid,uuid,text,date)', 'bm_po_delivery_queue(uuid)', 'bm_po_received_quantities(uuid)'
  ] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', v_fn);
    execute format('grant execute on function public.%s to service_role', v_fn);
  end loop;
end $$;

notify pgrst, 'reload schema';
