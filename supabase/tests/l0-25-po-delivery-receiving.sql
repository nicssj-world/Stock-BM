-- L0-25: delivery notes on purchase orders and their link to receiving (CHEM-IMMUNO port).
-- Reuses L0-24 users. Synthetic data only, disposable local database.
do $$
declare
  v_admin uuid := '00000000-0000-0000-0000-000000000001';
  v_staff uuid := '24000000-0000-0000-0000-000000000001';
  v_staff2 uuid := '24000000-0000-0000-0000-000000000002';
  v_rep uuid := '24000000-0000-0000-0000-000000000003';
  v_rep2 uuid := '25000000-0000-0000-0000-000000000005';
  v_item1 uuid := '30000000-0000-0000-0000-000000000001';
  v_item2 uuid := '30000000-0000-0000-0000-000000000002';
  v_location uuid := '20000000-0000-0000-0000-000000000001';
  v_vendor uuid; v_po uuid; v_po2 uuid; v_file uuid; v_file2 uuid; v_receipt uuid; v_receipt2 uuid; v_tx uuid;
  v_result jsonb; v_failed boolean; v_status text; v_received numeric;
begin
  if not exists (select 1 from public.bm_user_access where user_id = v_rep and role = 'SalesRep') then raise exception 'L0-25 requires L0-24'; end if;
  update public.bm_receiving_policies set is_enabled = true where version = (select max(version) from public.bm_receiving_policies);
  insert into public.nipt_users(id, ephis_id, display_name, role, is_active) values (v_rep2, 'L025-REP2', 'L0-25 Other Rep', 'CBH-Staff', true) on conflict (id) do nothing;
  insert into public.bm_user_access(user_id, role, is_active, created_by) values (v_rep2, 'SalesRep', true, v_admin) on conflict (user_id) do update set role = 'SalesRep', is_active = true;
  insert into public.bm_vendors(code, name, created_by) values ('L0-25-VENDOR', 'L0-25 delivery vendor', v_admin)
    on conflict (code) do update set name = excluded.name returning id into v_vendor;

  v_result := public.save_bm_purchase_order(v_staff, jsonb_build_object('client_key', gen_random_uuid(), 'confirm', true,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 10), jsonb_build_object('stock_item_id', v_item2, 'order_quantity', 3))));
  v_po := (v_result ->> 'id')::uuid;

  -- No file before the seller acknowledges.
  v_failed := false;
  begin insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po, 'delivery-note', 'l025/early.xlsx', 'early.xlsx', v_rep);
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_NOT_ALLOWED%'; end;
  if not v_failed then raise exception 'L0-25 upload must wait for seller acknowledgement'; end if;

  perform public.confirm_bm_purchase_order_as_seller(v_rep, v_po, true, 0);

  -- Only the acknowledging representative or an Admin uploads.
  v_failed := false;
  begin insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po, 'delivery-note', 'l025/other-rep.xlsx', 'other.xlsx', v_rep2);
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-25 another representative must not upload'; end if;
  v_failed := false;
  begin insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po, 'delivery-note', 'l025/staff.xlsx', 'staff.xlsx', v_staff);
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-25 Staff must not upload delivery notes'; end if;
  insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po, 'delivery-note', 'l025/rep.xlsx', 'bill-1.xlsx', v_rep) returning id into v_file;
  insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po, 'delivery-note', 'l025/admin.xlsx', 'bill-2.xlsx', v_admin) returning id into v_file2;

  -- Files are evidence: no update or delete.
  v_failed := false;
  begin delete from public.bm_attachments where id = v_file;
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-25 delivery files must not be deleted'; end if;
  v_failed := false;
  begin update public.bm_attachments set file_name = 'x.xlsx' where id = v_file;
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-25 delivery files must not be edited'; end if;

  if (select status from public.bm_po_delivery_queue(v_po) where attachment_id = v_file) <> 'pending' then raise exception 'L0-25 new file is pending'; end if;

  -- Receive: a draft receipt from the Bill, linked to the file.
  insert into public.bm_receipts(id, receipt_no, vendor_id, received_date, received_by, created_by, source)
    values (gen_random_uuid(), 'L025-BILL-1', v_vendor, current_date, v_staff, v_staff, 'import') returning id into v_receipt;
  insert into public.bm_receipt_lines(receipt_id, line_no, stock_item_id, lot_number, expiry_date, lot_mode, location_id, expected_qty, received_qty, tor_expiry_compliance)
    values (v_receipt, 1, v_item1, 'L025-LOT-1', '2035-01-31', 'new', v_location, 6, 6, 'compliant');
  v_failed := false;
  begin perform public.link_bm_po_delivery_receipt(v_staff2, v_po, v_file, v_receipt, v_vendor, 'L025-BILL-1', current_date);
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_INVALID%'; end;
  if not v_failed then raise exception 'L0-25 only the receipt creator links it'; end if;
  perform public.link_bm_po_delivery_receipt(v_staff, v_po, v_file, v_receipt, v_vendor, 'L025-BILL-1', current_date);
  select status into v_status from public.bm_po_delivery_queue(v_po) where attachment_id = v_file;
  if v_status <> 'draft' then raise exception 'L0-25 linked draft shows as draft, got %', v_status; end if;

  -- A second claim of the same file while the draft is open is refused; the Bill cannot move to another file.
  insert into public.bm_receipts(receipt_no, vendor_id, received_date, received_by, created_by, source)
    values ('L025-BILL-1B', v_vendor, current_date, v_staff, v_staff, 'import') returning id into v_receipt2;
  v_failed := false;
  begin perform public.link_bm_po_delivery_receipt(v_staff, v_po, v_file, v_receipt2, v_vendor, 'L025-BILL-1', current_date);
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_BUSY%'; end;
  if not v_failed then raise exception 'L0-25 duplicate claim must be refused'; end if;
  v_failed := false;
  begin perform public.link_bm_po_delivery_receipt(v_staff, v_po, v_file2, v_receipt2, v_vendor, 'L025-BILL-1', current_date);
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_BILL_CONFLICT%'; end;
  if not v_failed then raise exception 'L0-25 same Bill on another file must be refused'; end if;
  v_failed := false;
  begin perform public.link_bm_po_delivery_receipt(v_staff, v_po, v_file, v_receipt2, v_vendor, 'L025-OTHER', current_date);
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_BILL_CONFLICT%'; end;
  if not v_failed then raise exception 'L0-25 one file has one Bill identity'; end if;
  update public.bm_receipts set status = 'cancelled' where id = v_receipt2;

  -- Linked receipt keeps its vendor; links are immutable.
  v_failed := false;
  begin update public.bm_receipts set vendor_id = gen_random_uuid() where id = v_receipt;
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_HEADER_LOCKED%'; end;
  if not v_failed then raise exception 'L0-25 linked receipt vendor must be locked'; end if;
  v_failed := false;
  begin delete from public.bm_po_delivery_receipts where receipt_id = v_receipt;
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-25 links must be immutable'; end if;

  -- Confirm through the normal path; the order shows the net received quantity.
  v_tx := public.confirm_bm_receipt(v_receipt, v_staff);
  if (select status from public.bm_po_delivery_queue(v_po) where attachment_id = v_file) <> 'received' then raise exception 'L0-25 confirmed receipt shows as received'; end if;
  select received into v_received from public.bm_po_received_quantities(v_po) where stock_item_id = v_item1;
  if v_received is distinct from 6 then raise exception 'L0-25 received quantity, got %', v_received; end if;
  if exists (select 1 from public.bm_po_received_quantities(v_po) where stock_item_id = v_item2) then raise exception 'L0-25 nothing received for item 2'; end if;
  perform public.reverse_bm_stock_transaction(v_tx, 'L0-25 reversal', v_admin);
  if exists (select 1 from public.bm_po_received_quantities(v_po)) then raise exception 'L0-25 reversed receipt must not count'; end if;

  -- A cancelled order cannot be received.
  v_result := public.save_bm_purchase_order(v_staff, jsonb_build_object('client_key', gen_random_uuid(), 'confirm', true,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 1))));
  v_po2 := (v_result ->> 'id')::uuid;
  perform public.confirm_bm_purchase_order_as_seller(v_rep, v_po2, false, 0);
  insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po2, 'delivery-note', 'l025/po2.xlsx', 'po2.xlsx', v_rep) returning id into v_file;
  insert into public.bm_receipts(receipt_no, vendor_id, received_date, received_by, created_by, source)
    values ('L025-BILL-2', v_vendor, current_date, v_staff, v_staff, 'import') returning id into v_receipt;
  insert into public.bm_receipt_lines(receipt_id, line_no, stock_item_id, lot_number, expiry_date, lot_mode, location_id, expected_qty, received_qty, tor_expiry_compliance)
    values (v_receipt, 1, v_item1, 'L025-LOT-2', '2035-01-31', 'new', v_location, 1, 1, 'compliant');
  perform public.link_bm_po_delivery_receipt(v_staff, v_po2, v_file, v_receipt, v_vendor, 'L025-BILL-2', current_date);
  perform public.cancel_bm_purchase_order(v_staff, v_po2);
  v_failed := false;
  begin perform public.confirm_bm_receipt(v_receipt, v_staff);
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_NOT_RECEIVABLE%'; end;
  if not v_failed then raise exception 'L0-25 receipt against a cancelled order must be refused'; end if;
  v_failed := false;
  begin insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'purchase-order-delivery', v_po2, 'delivery-note', 'l025/late.xlsx', 'late.xlsx', v_admin);
  exception when others then v_failed := sqlerrm like '%BM_PO_DELIVERY_NOT_ALLOWED%'; end;
  if not v_failed then raise exception 'L0-25 no upload after cancellation'; end if;

  -- Other attachments are unaffected by the guard.
  insert into public.bm_attachments(module, entity_type, entity_id, kind, storage_path, file_name, uploaded_by)
    values ('stock', 'stock-receipt', v_receipt, 'invoice-image', 'l025/other.png', 'other.png', v_staff);
  delete from public.bm_attachments where storage_path = 'l025/other.png';

  raise notice 'L0-25 PO DELIVERY PASS: upload rules, immutable files and links, claim conflicts, vendor lock, net received, cancelled order.';
end $$;
