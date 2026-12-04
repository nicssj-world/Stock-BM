-- L0-24: purchase orders ported from CHEM-IMMUNO (drafts, confirmation, revisions, seller acknowledgement).
-- Synthetic users and items only. Runs against a disposable local database; never Production.
do $$
declare
  v_admin uuid := '00000000-0000-0000-0000-000000000001';
  v_staff uuid := '24000000-0000-0000-0000-000000000001';
  v_staff2 uuid := '24000000-0000-0000-0000-000000000002';
  v_rep uuid := '24000000-0000-0000-0000-000000000003';
  v_assistant uuid := '24000000-0000-0000-0000-000000000004';
  v_item1 uuid := '30000000-0000-0000-0000-000000000001';
  v_item2 uuid := '30000000-0000-0000-0000-000000000002';
  v_location uuid := '20000000-0000-0000-0000-000000000001';
  v_png text := 'data:image/png;base64,iVBORw0KGgo=';
  v_rep_png text := 'data:image/png;base64,UkVQUE5H';
  v_key uuid := gen_random_uuid();
  v_result jsonb; v_again jsonb; v_po uuid; v_po2 uuid; v_number text; v_tx uuid; v_issue uuid; v_lot uuid;
  v_line public.bm_purchase_order_lines%rowtype; v_failed boolean; v_ledger_before bigint; v_template uuid;
begin
  insert into public.nipt_users(id, ephis_id, display_name, role, is_active) values
    (v_staff, 'L024-STAFF', 'L0-24 Staff', 'CBH-Staff', true),
    (v_staff2, 'L024-STAFF2', 'L0-24 Staff Two', 'CBH-Staff', true),
    (v_rep, 'L024-REP', 'L0-24 Sales Rep', 'CBH-Staff', true),
    (v_assistant, 'L024-ASSIST', 'L0-24 Assistant', 'CBH-Staff', true)
  on conflict (id) do nothing;
  insert into public.bm_user_access(user_id, role, is_active, created_by) values
    (v_staff, 'Staff', true, v_admin), (v_staff2, 'Staff', true, v_admin),
    (v_rep, 'SalesRep', true, v_admin), (v_assistant, 'Assistant', true, v_admin)
  on conflict (user_id) do update set role = excluded.role, is_active = true;
  insert into public.bm_user_signers(user_id, signature_png) values (v_staff, v_png), (v_rep, v_rep_png)
  on conflict (user_id) do update set signature_png = excluded.signature_png;
  update public.bm_stock_items set minimum_stock = 4.2 where id = v_item1;

  -- 30-day usage: receive 20, issue 5 and 3, reverse the 3 -> issued_30d = 5, balance = 15.
  perform public.receive_bm_stock(v_item1, 'L024-LOT', '2035-01-31', 20, v_location, null, 'L0-24', null, null, v_admin);
  select id into v_lot from public.bm_stock_lots where item_id = v_item1 and lot_number = 'L024-LOT';
  perform public.issue_bm_stock(v_lot, v_location, 5, 'L0-24', null, null, null, false, v_admin);
  v_issue := public.issue_bm_stock(v_lot, v_location, 3, 'L0-24', null, null, null, false, v_admin);
  perform public.reverse_bm_stock_transaction(v_issue, 'L0-24 reversal', v_admin);
  if (select issued_30d from public.bm_purchase_order_metrics(array[v_item1])) <> 5 then
    raise exception 'L0-24 30-day usage must exclude reversed issues'; end if;
  if (select stock_balance from public.bm_purchase_order_metrics(array[v_item1]))
     <> (select coalesce(sum(m.quantity), 0) from public.bm_stock_movement_lines m join public.bm_stock_lots l on l.id = m.lot_id where l.item_id = v_item1) then
    raise exception 'L0-24 stock balance must equal the ledger'; end if;

  -- Roles: Assistant and SalesRep cannot create orders; SalesRep cannot read through RLS.
  v_failed := false;
  begin perform public.save_bm_purchase_order(v_assistant, jsonb_build_object('client_key', gen_random_uuid(), 'lines', '[]'::jsonb));
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-24 Assistant must not create purchase orders'; end if;
  v_failed := false;
  begin perform public.save_bm_purchase_order(v_rep, jsonb_build_object('client_key', gen_random_uuid(), 'lines', '[]'::jsonb));
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-24 SalesRep must not create purchase orders'; end if;

  -- Draft, then validation.
  v_result := public.save_bm_purchase_order(v_staff, jsonb_build_object('client_key', v_key,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 5),
                               jsonb_build_object('stock_item_id', v_item2, 'order_quantity', 0))));
  v_po := (v_result ->> 'id')::uuid;
  if v_result ->> 'status' <> 'draft' or v_result ->> 'po_number' is not null then raise exception 'L0-24 draft has no number'; end if;
  v_again := public.save_bm_purchase_order(v_staff, jsonb_build_object('client_key', v_key, 'lines', '[]'::jsonb));
  if (v_again ->> 'id')::uuid <> v_po then raise exception 'L0-24 retried create must resume the same draft'; end if;
  v_failed := false;
  begin perform public.save_bm_purchase_order(v_staff2, jsonb_build_object('id', v_po, 'lines', '[]'::jsonb));
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-24 only the creator edits a draft'; end if;
  v_failed := false;
  begin perform public.save_bm_purchase_order(v_staff, jsonb_build_object('id', v_po, 'confirm', true,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 1.5))));
  exception when others then v_failed := sqlerrm like '%BM_PO_QUANTITY_INVALID%'; end;
  if not v_failed then raise exception 'L0-24 fractional quantity must be refused'; end if;
  v_failed := false;
  begin perform public.save_bm_purchase_order(v_staff, jsonb_build_object('id', v_po, 'confirm', true,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 0))));
  exception when others then v_failed := sqlerrm like '%BM_PO_EMPTY%'; end;
  if not v_failed then raise exception 'L0-24 confirming an all-zero order must be refused'; end if;
  v_failed := false;
  begin perform public.save_bm_purchase_order(v_staff, jsonb_build_object('id', v_po,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 1),
                               jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 2))));
  exception when others then v_failed := sqlerrm like '%BM_PO_DUPLICATE_ITEM%'; end;
  if not v_failed then raise exception 'L0-24 duplicate items must be refused'; end if;

  -- Confirm with the saved signature (explicit JSON true only). A purchase order never touches stock.
  select count(*) into v_ledger_before from public.bm_stock_movement_lines;
  v_result := public.save_bm_purchase_order(v_staff, jsonb_build_object('id', v_po, 'confirm', true, 'use_saved_signature', true,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 5),
                               jsonb_build_object('stock_item_id', v_item2, 'order_quantity', 0))));
  v_number := v_result ->> 'po_number';
  if v_number !~ '^PO-[0-9]{4}-[0-9]{4}$' or v_result ->> 'status' <> 'ordered' then raise exception 'L0-24 confirm must assign PO-BE-NNNN'; end if;
  if (select count(*) from public.bm_stock_movement_lines) <> v_ledger_before then raise exception 'L0-24 purchase orders must not write stock'; end if;
  if (select signature_png_snapshot from public.bm_purchase_orders where id = v_po) is distinct from v_png then
    raise exception 'L0-24 confirmed order must carry the orderer saved signature'; end if;
  select * into v_line from public.bm_purchase_order_lines where purchase_order_id = v_po and stock_item_id = v_item1;
  if v_line.item_code_snapshot <> 'HARNESS-ITEM-001' or v_line.issued_30d_snapshot <> 5 or v_line.minimum_stock_snapshot <> 4.2 then
    raise exception 'L0-24 line snapshots wrong: %', row_to_json(v_line); end if;
  v_again := public.save_bm_purchase_order(v_staff, jsonb_build_object('id', v_po, 'confirm', true, 'lines', '[]'::jsonb));
  if v_again ->> 'po_number' <> v_number or (v_again ->> 'already')::boolean is not true then raise exception 'L0-24 confirming twice must return the same number'; end if;

  -- A second order gets the next number; a string "true" never attaches a signature.
  v_result := public.save_bm_purchase_order(v_staff2, jsonb_build_object('client_key', gen_random_uuid(), 'confirm', true,
    'use_saved_signature', 'true', 'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item2, 'order_quantity', 2))));
  v_po2 := (v_result ->> 'id')::uuid;
  if v_result ->> 'po_number' = v_number then raise exception 'L0-24 numbers must be unique'; end if;
  if (select signature_png_snapshot from public.bm_purchase_orders where id = v_po2) is not null then
    raise exception 'L0-24 signature must require JSON true'; end if;

  -- Snapshots are immutable even for the service role.
  v_failed := false;
  begin update public.bm_purchase_orders set po_number = 'PO-2500-0001' where id = v_po;
  exception when others then v_failed := sqlerrm like '%BM_PO_SNAPSHOT_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-24 PO number must be immutable'; end if;
  v_failed := false;
  begin update public.bm_purchase_order_lines set order_quantity = 99 where purchase_order_id = v_po;
  exception when others then v_failed := sqlerrm like '%BM_PO_SNAPSHOT_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-24 confirmed lines must be immutable outside a revision'; end if;
  v_failed := false;
  begin update public.bm_purchase_orders set signature_png_snapshot = null where id = v_po;
  exception when others then v_failed := sqlerrm like '%BM_PO_SNAPSHOT_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-24 signature snapshot must be immutable'; end if;

  -- Revision before acknowledgement: other Staff refused, Admin allowed, stale revision refused.
  v_failed := false;
  begin perform public.revise_bm_purchase_order(v_staff2, jsonb_build_object('id', v_po, 'expected_revision', 0,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 6))));
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-24 another Staff must not revise'; end if;
  v_result := public.revise_bm_purchase_order(v_admin, jsonb_build_object('id', v_po, 'expected_revision', 0,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 6))));
  if (v_result ->> 'order_revision')::integer <> 1 or v_result ->> 'po_number' <> v_number then raise exception 'L0-24 revision keeps the number'; end if;
  if (select confirmed_by from public.bm_purchase_orders where id = v_po) <> v_admin
    or (select signature_png_snapshot from public.bm_purchase_orders where id = v_po) is not null then
    raise exception 'L0-24 the reviser re-signs explicitly'; end if;
  if (select order_quantity from public.bm_purchase_order_lines where purchase_order_id = v_po) <> 6 then raise exception 'L0-24 revision lines'; end if;
  v_failed := false;
  begin perform public.revise_bm_purchase_order(v_staff, jsonb_build_object('id', v_po, 'expected_revision', 0,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 7))));
  exception when others then v_failed := sqlerrm like '%BM_PO_REVISION_CHANGED%'; end;
  if not v_failed then raise exception 'L0-24 stale revision must be refused'; end if;

  -- Seller acknowledgement: SalesRep only, stale revision refused, first writer wins.
  v_failed := false;
  begin perform public.confirm_bm_purchase_order_as_seller(v_staff, v_po, true, 1);
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-24 Staff must not acknowledge as seller'; end if;
  v_failed := false;
  begin perform public.confirm_bm_purchase_order_as_seller(v_rep, v_po, true, 0);
  exception when others then v_failed := sqlerrm like '%BM_PO_REVISION_CHANGED%'; end;
  if not v_failed then raise exception 'L0-24 seller must acknowledge the current revision'; end if;
  v_result := public.confirm_bm_purchase_order_as_seller(v_rep, v_po, true, 1);
  if (v_result ->> 'acknowledged_by')::uuid <> v_rep or (v_result ->> 'signed')::boolean is not true then raise exception 'L0-24 seller acknowledgement'; end if;
  v_again := public.confirm_bm_purchase_order_as_seller(v_rep, v_po, false, 99);
  if v_again ->> 'acknowledged_at' <> v_result ->> 'acknowledged_at' then raise exception 'L0-24 retry must keep the first acknowledgement'; end if;
  if (select acknowledged_signature_png_snapshot from public.bm_purchase_orders where id = v_po) is distinct from v_rep_png then
    raise exception 'L0-24 seller signature snapshot'; end if;
  v_failed := false;
  begin perform public.revise_bm_purchase_order(v_staff, jsonb_build_object('id', v_po, 'expected_revision', 1,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 8))));
  exception when others then v_failed := sqlerrm like '%BM_PO_NOT_EDITABLE%'; end;
  if not v_failed then raise exception 'L0-24 no revision after acknowledgement'; end if;
  v_failed := false;
  begin update public.bm_purchase_orders set acknowledged_signature_png_snapshot = null where id = v_po;
  exception when others then v_failed := sqlerrm like '%BM_PO_SELLER_SNAPSHOT_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-24 seller snapshot must be immutable'; end if;
  v_failed := false;
  begin update public.bm_purchase_orders set acknowledged_at = now(), acknowledged_by = v_rep, acknowledged_by_name = 'x' where id = v_po2;
  exception when others then v_failed := sqlerrm like '%BM_PO_SELLER_SNAPSHOT_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-24 acknowledgement only through the seller function'; end if;

  -- Cancel: other Staff refused; creator allowed; cancelled orders cannot be acknowledged.
  v_failed := false;
  begin perform public.cancel_bm_purchase_order(v_staff, v_po2);
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-24 only creator or Admin cancels'; end if;
  perform public.cancel_bm_purchase_order(v_staff2, v_po2);
  perform public.cancel_bm_purchase_order(v_staff2, v_po2); -- idempotent
  v_failed := false;
  begin perform public.confirm_bm_purchase_order_as_seller(v_rep, v_po2, true, 0);
  exception when others then v_failed := sqlerrm like '%BM_PO_SELLER_NOT_ORDERED%'; end;
  if not v_failed then raise exception 'L0-24 cancelled order cannot be acknowledged'; end if;
  v_failed := false;
  begin delete from public.bm_purchase_orders where id = v_po2;
  exception when others then v_failed := sqlerrm like '%BM_PO_NOT_EDITABLE%'; end;
  if not v_failed then raise exception 'L0-24 confirmed orders cannot be deleted'; end if;

  -- Templates and draft deletion.
  v_template := public.save_bm_purchase_order_template(v_staff, jsonb_build_object('name', 'L0-24 Weekly', 'stock_item_ids', jsonb_build_array(v_item2, v_item1)));
  if (select array_agg(stock_item_id order by display_order) from public.bm_purchase_order_template_lines where template_id = v_template) <> array[v_item2, v_item1] then
    raise exception 'L0-24 template order'; end if;
  v_failed := false;
  begin perform public.save_bm_purchase_order_template(v_staff2, jsonb_build_object('name', ' l0-24 weekly ', 'stock_item_ids', '[]'::jsonb));
  exception when others then v_failed := sqlerrm like '%BM_PO_TEMPLATE_NAME_EXISTS%'; end;
  if not v_failed then raise exception 'L0-24 template names are unique ignoring case'; end if;
  v_failed := false;
  begin perform public.delete_bm_purchase_order_template(v_staff2, v_template);
  exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
  if not v_failed then raise exception 'L0-24 only creator or Admin deletes a template'; end if;
  v_result := public.save_bm_purchase_order(v_staff2, jsonb_build_object('client_key', gen_random_uuid(), 'template_id', v_template,
    'lines', jsonb_build_array(jsonb_build_object('stock_item_id', v_item1, 'order_quantity', 1))));
  perform public.delete_bm_purchase_order_template(v_admin, v_template);
  if (select template_id from public.bm_purchase_orders where id = (v_result ->> 'id')::uuid) is not null then raise exception 'L0-24 draft loses deleted template link'; end if;
  perform public.delete_bm_purchase_order_draft(v_staff2, (v_result ->> 'id')::uuid);
  if exists (select 1 from public.bm_purchase_orders where id = (v_result ->> 'id')::uuid) then raise exception 'L0-24 draft delete'; end if;

  -- Audit trail.
  if (select count(*) from public.bm_audit_logs where entity_type = 'stock-purchase-order' and entity_id = v_po
      and action in ('purchase-order.confirm', 'purchase-order.revise', 'purchase-order.seller-confirm')) <> 3 then
    raise exception 'L0-24 audit trail incomplete'; end if;

  -- SalesRep has no RLS role, like Signer.
  perform set_config('request.jwt.claim.sub', v_rep::text, true);
  if public.current_bm_role() is not null then raise exception 'L0-24 SalesRep must have no RLS role'; end if;
  perform set_config('request.jwt.claim.sub', v_staff::text, true);
  if public.current_bm_role() <> 'Staff' then raise exception 'L0-24 Staff RLS role'; end if;
  perform set_config('request.jwt.claim.sub', '', true);

  raise notice 'L0-24 PURCHASE ORDER PASS: usage, roles, drafts, confirm, numbers, signatures, immutability, revisions, seller acknowledgement, cancel, templates, audit.';
end $$;
