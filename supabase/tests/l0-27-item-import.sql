-- L0-27: Item Master import from supplier Bill rows (CHEM-IMMUNO port). Reuses L0-24 users. Synthetic data only.
do $$
declare
  v_admin uuid := '00000000-0000-0000-0000-000000000001';
  v_staff uuid := '24000000-0000-0000-0000-000000000001';
  v_rep uuid := '24000000-0000-0000-0000-000000000003';
  v_assistant uuid := '24000000-0000-0000-0000-000000000004';
  v_category uuid := '10000000-0000-0000-0000-000000000001';
  v_vendor uuid; v_item uuid; v_batch uuid; v_new_row uuid; v_conflict_row uuid; v_failed boolean; v_ledger bigint; v_items bigint;
  v_fields jsonb := jsonb_build_object('category_id', '10000000-0000-0000-0000-000000000001', 'unit', 'kit', 'minimum_stock', 2,
    'expiry_warning_days', 90, 'track_lot', true, 'track_expiry', true);
begin
  if not exists (select 1 from public.bm_user_access where user_id = v_rep and role = 'SalesRep') then raise exception 'L0-27 requires L0-24'; end if;
  insert into public.bm_vendors(code, name, created_by) values ('L0-27-VENDOR', 'L0-27 item import vendor', v_admin)
    on conflict (code) do update set name = excluded.name returning id into v_vendor;
  select count(*) into v_ledger from public.bm_stock_movement_lines;

  -- A: create one item from an unmatched Bill row. Staff allowed; Assistant and SalesRep refused.
  foreach v_item in array array[v_assistant, v_rep] loop
    v_failed := false;
    begin perform public.create_bm_item_from_supplier(v_item, v_vendor, v_fields || jsonb_build_object('item_code', '0927000001', 'name', 'L0-27 Reagent A', 'rdth_code', '09270000001', 'material_no', '127000001'));
    exception when others then v_failed := sqlerrm like '%BM_ACCESS_DENIED%'; end;
    if not v_failed then raise exception 'L0-27 % must not create items', v_item; end if;
  end loop;
  v_item := public.create_bm_item_from_supplier(v_staff, v_vendor, v_fields || jsonb_build_object('item_code', '09270000001', 'name', 'L0-27 Reagent A',
    'rdth_code', '09270000001', 'material_no', '127000001', 'description', 'L0-27 REAGENT A KIT'));
  if (select catalog_no from public.bm_stock_items where id = v_item) <> '09270000001' then raise exception 'L0-27 catalog no'; end if;
  if (select count(*) from public.bm_supplier_item_codes where stock_item_id = v_item and vendor_id = v_vendor and status = 'approved') <> 2 then
    raise exception 'L0-27 both supplier codes must be approved'; end if;
  if not exists (select 1 from public.bm_stock_item_vendors where stock_item_id = v_item and vendor_id = v_vendor and vendor_catalog_no = '09270000001') then
    raise exception 'L0-27 vendor link'; end if;

  -- Duplicates fail closed: same code, same name, same RDTH/Material (also without leading zeros).
  v_failed := false;
  begin perform public.create_bm_item_from_supplier(v_staff, v_vendor, v_fields || jsonb_build_object('item_code', 'X-1', 'name', '  l0-27   reagent a ', 'rdth_code', 'R1', 'material_no', 'M1'));
  exception when others then v_failed := sqlerrm like '%BM_ITEM_NAME_TAKEN%'; end;
  if not v_failed then raise exception 'L0-27 same name must be refused'; end if;
  v_failed := false;
  begin perform public.create_bm_item_from_supplier(v_staff, v_vendor, v_fields || jsonb_build_object('item_code', 'X-2', 'name', 'Other', 'rdth_code', '9270000001', 'material_no', 'M2'));
  exception when others then v_failed := sqlerrm like '%BM_ITEM_SUPPLIER_CODE_TAKEN%'; end;
  if not v_failed then raise exception 'L0-27 same RDTH without leading zero must be refused'; end if;
  v_failed := false;
  begin perform public.create_bm_item_from_supplier(v_staff, v_vendor, v_fields || jsonb_build_object('item_code', '09270000001', 'name', 'Other 2', 'rdth_code', 'R3', 'material_no', 'M3'));
  exception when others then v_failed := sqlerrm like '%BM_ITEM_CODE_TAKEN%'; end;
  if not v_failed then raise exception 'L0-27 same item code must be refused'; end if;
  v_failed := false;
  begin perform public.create_bm_item_from_supplier(v_staff, v_vendor, v_fields || jsonb_build_object('item_code', 'X-4', 'name', 'Other 4', 'rdth_code', 'R4', 'material_no', 'M4', 'track_lot', false));
  exception when others then v_failed := sqlerrm like '%BM_ITEM_INPUT_INVALID%'; end;
  if not v_failed then raise exception 'L0-27 expiry tracking needs lot tracking'; end if;

  -- B: stage a Bill with one existing, one new, one conflicting and one duplicated product.
  v_batch := public.stage_bm_item_import(v_staff, v_vendor,
    jsonb_build_object('filename', 'l027.xlsx', 'sha256', repeat('a', 64), 'bill_number', 'L027-BILL', 'bill_date', '2026-12-04'),
    jsonb_build_array(
      jsonb_build_object('rdth_code', '09270000001', 'material_no', '127000001', 'description', 'L0-27 REAGENT A KIT', 'excel_rows', jsonb_build_array(2, 3), 'match_status', 'matched', 'stock_item_id', v_item),
      jsonb_build_object('rdth_code', '09270000002', 'material_no', '127000002', 'description', 'L0-27 Reagent B', 'excel_rows', jsonb_build_array(4), 'match_status', 'missing'),
      jsonb_build_object('rdth_code', '09270000003', 'material_no', '127000003', 'description', 'L0-27 reagent a', 'excel_rows', jsonb_build_array(5), 'match_status', 'missing'),
      jsonb_build_object('rdth_code', '09270000004', 'material_no', '127000004', 'description', 'L0-27 Reagent D', 'excel_rows', jsonb_build_array(6, 7), 'match_status', 'duplicate', 'details', 'RDTH ซ้ำกับ Material ต่างกัน')));
  if (select string_agg(disposition, ',' order by line_no) from public.bm_item_import_rows where batch_id = v_batch) <> 'Existing,New,Conflict,Duplicate in file' then
    raise exception 'L0-27 dispositions: %', (select string_agg(disposition, ',' order by line_no) from public.bm_item_import_rows where batch_id = v_batch); end if;
  select id into v_new_row from public.bm_item_import_rows where batch_id = v_batch and disposition = 'New';
  select id into v_conflict_row from public.bm_item_import_rows where batch_id = v_batch and disposition = 'Conflict';
  if (select details from public.bm_item_import_rows where id = v_conflict_row) <> 'BM_ITEM_NAME_TAKEN' then raise exception 'L0-27 conflict reason'; end if;

  -- Only one open review; rows are immutable outside apply.
  v_failed := false;
  begin perform public.stage_bm_item_import(v_admin, v_vendor, jsonb_build_object('filename', 'x.xlsx', 'sha256', repeat('b', 64), 'bill_number', 'X', 'bill_date', '2026-12-04'),
    jsonb_build_array(jsonb_build_object('rdth_code', 'R', 'material_no', 'M', 'description', 'D', 'excel_rows', jsonb_build_array(2), 'match_status', 'missing')));
  exception when others then v_failed := sqlerrm like '%BM_ITEM_IMPORT_PREVIEW_OPEN%'; end;
  if not v_failed then raise exception 'L0-27 one preview at a time'; end if;
  v_failed := false;
  begin update public.bm_item_import_rows set disposition = 'New' where id = v_conflict_row;
  exception when others then v_failed := sqlerrm like '%BM_ITEM_IMPORT_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-27 rows immutable'; end if;

  -- Apply needs an edit for every New row; creates only New rows.
  v_failed := false;
  begin perform public.apply_bm_item_import(v_staff, v_batch, '[]'::jsonb);
  exception when others then v_failed := sqlerrm like '%BM_ITEM_IMPORT_EDIT_MISSING%'; end;
  if not v_failed then raise exception 'L0-27 apply needs edits'; end if;
  select count(*) into v_items from public.bm_stock_items;
  if public.apply_bm_item_import(v_staff, v_batch, jsonb_build_array(v_fields || jsonb_build_object('row_id', v_new_row, 'item_code', '09270000002', 'name', 'L0-27 Reagent B'))) <> 1 then
    raise exception 'L0-27 one item created'; end if;
  if (select count(*) from public.bm_stock_items) <> v_items + 1 then raise exception 'L0-27 only New rows create items'; end if;
  if (select created_item_id from public.bm_item_import_rows where id = v_new_row) is null then raise exception 'L0-27 created item recorded'; end if;
  if (select status from public.bm_item_import_batches where id = v_batch) <> 'applied' then raise exception 'L0-27 applied'; end if;
  v_failed := false;
  begin perform public.cancel_bm_item_import(v_staff, v_batch);
  exception when others then v_failed := sqlerrm like '%BM_ITEM_IMPORT_STATE_INVALID%'; end;
  if not v_failed then raise exception 'L0-27 applied batch is final'; end if;
  v_failed := false;
  begin delete from public.bm_item_import_rows where batch_id = v_batch;
  exception when others then v_failed := sqlerrm like '%BM_ITEM_IMPORT_IMMUTABLE%'; end;
  if not v_failed then raise exception 'L0-27 applied rows immutable'; end if;

  -- A conflicting edit rolls back the whole apply.
  v_batch := public.stage_bm_item_import(v_staff, v_vendor,
    jsonb_build_object('filename', 'l027b.xlsx', 'sha256', repeat('c', 64), 'bill_number', 'L027-BILL-B', 'bill_date', '2026-12-04'),
    jsonb_build_array(
      jsonb_build_object('rdth_code', '09270000005', 'material_no', '127000005', 'description', 'L0-27 Reagent E', 'excel_rows', jsonb_build_array(2), 'match_status', 'missing'),
      jsonb_build_object('rdth_code', '09270000006', 'material_no', '127000006', 'description', 'L0-27 Reagent F', 'excel_rows', jsonb_build_array(3), 'match_status', 'missing')));
  select count(*) into v_items from public.bm_stock_items;
  v_failed := false;
  begin perform public.apply_bm_item_import(v_staff, v_batch, (select jsonb_agg(v_fields || jsonb_build_object('row_id', id, 'item_code', 'L027-SAME', 'name', description)) from public.bm_item_import_rows where batch_id = v_batch));
  exception when others then v_failed := sqlerrm like '%BM_ITEM_CODE_TAKEN%'; end;
  if not v_failed then raise exception 'L0-27 duplicate item code inside one apply must fail'; end if;
  if (select count(*) from public.bm_stock_items) <> v_items then raise exception 'L0-27 failed apply must create nothing'; end if;
  perform public.cancel_bm_item_import(v_staff, v_batch);
  if (select status from public.bm_item_import_batches where id = v_batch) <> 'cancelled' then raise exception 'L0-27 cancel'; end if;

  if (select count(*) from public.bm_stock_movement_lines) <> v_ledger then raise exception 'L0-27 item import must not write stock'; end if;
  raise notice 'L0-27 ITEM IMPORT PASS: roles, create from Bill row, duplicate refusal, staged dispositions, one preview, immutable evidence, all-or-nothing apply, no stock writes.';
end $$;
