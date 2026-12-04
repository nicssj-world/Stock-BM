-- In-app notifications for new delivery notes, ported from CHEM-IMMUNO-QMS 20261202183000_ci_delivery_notifications.
-- Differences for Stock-BM (owner decision 2026-12-04): no Supabase Realtime; the bell reloads when a page opens
-- or the tab becomes visible again. Recipients are active Admin/Staff accounts. Permissions are checked again on read.

create table if not exists public.bm_notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.nipt_users(id),
  kind text not null check (kind = 'po_delivery_uploaded'),
  purchase_order_id uuid not null references public.bm_purchase_orders(id),
  attachment_id uuid not null references public.bm_attachments(id),
  actor_name text,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (recipient_id, kind, attachment_id)
);
create index if not exists bm_notifications_recipient_date on public.bm_notifications(recipient_id, created_at desc, id desc);
create index if not exists bm_notifications_unread on public.bm_notifications(recipient_id) where read_at is null;

alter table public.bm_notifications enable row level security;
revoke all on public.bm_notifications from public, anon, authenticated;
grant all on public.bm_notifications to service_role;

-- One inbox entry per new delivery file and eligible receiver, never for the uploader.
create or replace function public.bm_notify_po_delivery_upload()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.module <> 'stock' or new.entity_type <> 'purchase-order-delivery' or new.entity_id is null then return new; end if;
  insert into public.bm_notifications(recipient_id, kind, purchase_order_id, attachment_id, actor_name)
    select a.user_id, 'po_delivery_uploaded', new.entity_id, new.id, (select display_name from public.nipt_users where id = new.uploaded_by)
    from public.bm_user_access a join public.nipt_users u on u.id = a.user_id
    where a.is_active and u.is_active and a.role in ('Admin', 'Staff') and a.user_id is distinct from new.uploaded_by
  on conflict (recipient_id, kind, attachment_id) do nothing;
  return new;
end;
$$;
drop trigger if exists bm_notify_po_delivery_upload on public.bm_attachments;
create trigger bm_notify_po_delivery_upload after insert on public.bm_attachments
  for each row execute function public.bm_notify_po_delivery_upload();

-- The caller's inbox (30 per page), with the delivery status read live from the queue.
create or replace function public.bm_notification_inbox(p_actor uuid, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_role text := public.assert_bm_stock_actor(p_actor); v_items jsonb; v_total bigint; v_unread bigint;
begin
  if v_role not in ('Admin', 'Staff') then
    return jsonb_build_object('items', '[]'::jsonb, 'total', 0, 'unread', 0);
  end if;
  select count(*), count(*) filter (where read_at is null) into v_total, v_unread from public.bm_notifications where recipient_id = p_actor;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'kind', n.kind, 'purchaseOrderId', n.purchase_order_id, 'poNumber', o.po_number, 'attachmentId', n.attachment_id,
      'fileName', att.file_name, 'actorName', n.actor_name, 'createdAt', n.created_at, 'readAt', n.read_at,
      'status', coalesce(q.status, case when o.status = 'cancelled' then 'cancelled' else 'pending' end), 'receiptId', q.receipt_id
    ) order by n.created_at desc, n.id desc), '[]'::jsonb) into v_items
  from (select * from public.bm_notifications where recipient_id = p_actor order by created_at desc, id desc
        limit 30 offset greatest(coalesce(p_offset, 0), 0)) n
  join public.bm_purchase_orders o on o.id = n.purchase_order_id
  join public.bm_attachments att on att.id = n.attachment_id
  left join lateral (select * from public.bm_po_delivery_queue(n.purchase_order_id) q where q.attachment_id = n.attachment_id) q on true;
  return jsonb_build_object('items', v_items, 'total', v_total, 'unread', v_unread);
end;
$$;

-- Marks one entry (or all, with p_id null) as read for the caller only.
create or replace function public.bm_notification_mark_read(p_actor uuid, p_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare v_changed integer;
begin
  perform public.bm_require_role(p_actor, array['Admin', 'Staff']);
  update public.bm_notifications set read_at = now()
    where recipient_id = p_actor and read_at is null and (p_id is null or id = p_id);
  get diagnostics v_changed = row_count;
  return v_changed;
end;
$$;

do $$
declare v_fn text;
begin
  foreach v_fn in array array['bm_notify_po_delivery_upload()', 'bm_notification_inbox(uuid,integer)', 'bm_notification_mark_read(uuid,uuid)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', v_fn);
    execute format('grant execute on function public.%s to service_role', v_fn);
  end loop;
end $$;

notify pgrst, 'reload schema';
