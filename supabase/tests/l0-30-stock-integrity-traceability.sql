-- Synthetic fixture only; rolled back after checking actual PostgreSQL functions.
begin;
do $$
declare
  a uuid := '00000000-0000-0000-0000-000000000001';
  i1 uuid := '30000000-0000-0000-0000-000000000001';
  i2 uuid := '30000000-0000-0000-0000-000000000002';
  loc uuid := '20000000-0000-0000-0000-000000000001';
  l1 uuid; l2 uuid; bundle uuid; dup uuid; result jsonb; expected numeric; blocked boolean:=false;
begin
  perform public.receive_bm_stock(i1,'L030-A','2035-12-31',10,loc,null,'L030',null,null,a);
  perform public.receive_bm_stock(i2,'L030-B','2035-12-31',10,loc,null,'L030',null,null,a);
  select id into l1 from public.bm_stock_lots where item_id=i1 and lot_number='L030-A';
  select id into l2 from public.bm_stock_lots where item_id=i2 and lot_number='L030-B';
  bundle:=public.receive_bm_stock_bundle(jsonb_build_array(jsonb_build_object('lot_id',l1,'location_id',loc,'quantity',4),jsonb_build_object('lot_id',l2,'location_id',loc,'quantity',2)),'L030-mixed',null,a);
  result:=public.bm_stock_history_page(array[i1],null,'L030-mixed',null,null,null,0,15);
  if (result->>'total')::int<>1 or jsonb_array_length(result->'transactions'->0->'lines')<>1 or (result->'transactions'->0->>'canReverse')::boolean then raise exception 'Item projection or reverse scope failed: %',result;end if;
  if (result->'transactions'->0->'lines'->0->>'quantity')::numeric<>4 then raise exception 'Wrong item quantity';end if;
  result:=public.bm_stock_history_page(null,null,'L030-mixed',null,null,null,0,15);
  if jsonb_array_length(result->'transactions'->0->'lines')<>2 then raise exception 'Whole bundle not visible';end if;
  result:=public.bm_stock_history_page(array[i1],null,null,null,null,null,0,1);
  select sum(m.quantity) into expected from public.bm_stock_movement_lines m join public.bm_stock_lots l on l.id=m.lot_id where l.item_id=i1;
  if (result->'transactions'->0->>'balanceAfter')::numeric<>expected then raise exception 'Running balance incorrect';end if;
  -- Same lot/location received in two lines. A per-line precheck would incorrectly allow reversal.
  dup:=public.receive_bm_stock_bundle(jsonb_build_array(jsonb_build_object('lot_id',l1,'location_id',loc,'quantity',5),jsonb_build_object('lot_id',l1,'location_id',loc,'quantity',5)),'L030-duplicate',null,a);
  -- Direct synthetic issue to isolate reversal validation from FEFO fixtures.
  insert into public.bm_stock_transactions(transaction_type,created_by) values('issue',a) returning id into bundle;
  insert into public.bm_stock_movement_lines(transaction_id,lot_id,location_id,quantity) values(bundle,l1,loc,-17);
  begin perform public.reverse_bm_stock_transaction(dup,'L030 aggregate guard',a);
  exception when others then blocked:=sqlerrm like '%cannot be negative%';end;
  if not blocked then raise exception 'Aggregate reversal guard failed';end if;
  if has_function_privilege('authenticated','public.bm_stock_history_page(uuid[],uuid,text,text,date,date,integer,integer)','EXECUTE') then raise exception 'History RPC exposed to browser role';end if;
  raise notice 'L0-30 PASS: item scope, full bundle, running balance, aggregate reversal, grants';
end $$;
rollback;
