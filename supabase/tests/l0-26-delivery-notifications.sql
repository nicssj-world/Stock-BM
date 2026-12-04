-- L0-26: delivery-note notifications (CHEM-IMMUNO port). Reuses L0-24 users. Synthetic data only.
do $$
declare
  v_admin uuid := '00000000-0000-0000-0000-000000000001';
  v_staff uuid := '24000000-0000-0000-0000-000000000001';
  v_staff2 uuid := '24000000-0000-0000-0000-000000000002';
  v_rep uuid := '24000000-0000-0000-0000-000000000003';
  v_assistant uuid := '24000000-0000-0000-0000-000000000004';
  v_item1 uuid := '30000000-0000-0000-0000-000000000001';
  v_po uuid; v_file uuid; v_inbox jsonb; v_failed boolean;
begin
  if not exists (select 1 from public.bm_user_access where user_id = v_rep and role = 'SalesRep') then raise exception 'L0-26 requires L0-24'; end if;
  v_po := (public.save_bm_purchase_order(v_staff, jsonb_build_object('client_key', gen_random_uuid(), 'confirm', true,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 2)))) ->> 'id')::uuid;
  perform public.confirm_bm_purchase_order_as_seller(v_rep, v_po, false, 0);
  insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po, 'delivery-note', 'l026/rep.xlsx', 'l026.xlsx', v_rep) returning id into v_file;

  -- Admin and Staff get one entry each; the uploader, Assistant and SalesRep do not.
  if (select count(*) from public.bm_notifications where attachment_id = v_file and recipient_id in (v_admin, v_staff, v_staff2)) <> 3 then
    raise exception 'L0-26 Admin and Staff must be notified'; end if;
  if exists (select 1 from public.bm_notifications where attachment_id = v_file and recipient_id in (v_rep, v_assistant)) then
    raise exception 'L0-26 uploader and non-stock roles must not be notified'; end if;

  v_inbox := public.bm_notification_inbox(v_staff, 0);
  if (v_inbox ->> 'unread')::integer < 1 then raise exception 'L0-26 unread count'; end if;
  if (select item ->> 'status' from jsonb_array_elements(v_inbox -> 'items') item where (item ->> 'attachmentId')::uuid = v_file) <> 'pending' then
    raise exception 'L0-26 inbox status must come from the queue'; end if;
  if (public.bm_notification_inbox(v_rep, 0) ->> 'total')::integer <> 0 then raise exception 'L0-26 SalesRep inbox is empty'; end if;

  -- Marking read affects only the caller.
  perform public.bm_notification_mark_read(v_staff, (select id from public.bm_notifications where attachment_id = v_file and recipient_id = v_staff));
  if (select read_at from public.bm_notifications where attachment_id = v_file and recipient_id = v_staff) is null then raise exception 'L0-26 mark read'; end if;
  if (select read_at from public.bm_notifications where attachment_id = v_file and recipient_id = v_staff2) is not null then raise exception 'L0-26 mark read is per user'; end if;
  perform public.bm_notification_mark_read(v_staff2, null);
  if exists (select 1 from public.bm_notifications where recipient_id = v_staff2 and read_at is null) then raise exception 'L0-26 mark all read'; end if;
  v_failed := false;
  begin perform public.bm_notification_mark_read(v_rep, null);
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-26 SalesRep has no inbox'; end if;

  raise notice 'L0-26 DELIVERY NOTIFICATION PASS: recipients, uploader excluded, live status, per-user read state.';
end $$;
