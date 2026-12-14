-- No existing stock ledger rows are mutated.
-- Read-only traceability query, one consistent SQL statement.
create or replace function public.bm_stock_history_page(
  p_item_ids uuid[] default null,p_location_id uuid default null,p_q text default null,p_type text default null,
  p_from date default null,p_to date default null,p_offset integer default 0,p_limit integer default 20
) returns jsonb language sql stable security invoker set search_path=public as $$
with scoped_lines as materialized (
  select m.id,m.transaction_id,m.quantity,m.lot_id,l.lot_number,i.id as item_id,
    i.item_code,i.name as item_name,i.unit,loc.id as location_id,loc.code as location_code,loc.name as location_name
  from public.bm_stock_movement_lines m join public.bm_stock_lots l on l.id=m.lot_id
  join public.bm_stock_items i on i.id=l.item_id join public.bm_stock_locations loc on loc.id=m.location_id
  where (p_item_ids is null or i.id=any(p_item_ids)) and (p_location_id is null or loc.id=p_location_id)
), deltas as (
  select transaction_id,sum(quantity) as delta from scoped_lines where cardinality(p_item_ids)=1 group by transaction_id
), running as (
  select d.transaction_id,sum(d.delta) over(order by t.created_at,t.id rows unbounded preceding) as balance_after
  from deltas d join public.bm_stock_transactions t on t.id=d.transaction_id
), matched as materialized (
  select t.* from public.bm_stock_transactions t
  where (p_type is null or t.transaction_type::text=p_type)
    and (p_from is null or t.created_at >= (p_from::timestamp at time zone 'Asia/Bangkok'))
    and (p_to is null or t.created_at < ((p_to+1)::timestamp at time zone 'Asia/Bangkok'))
    and exists(select 1 from scoped_lines sl where sl.transaction_id=t.id
      and (nullif(trim(p_q),'') is null or strpos(lower(concat_ws(' ',sl.item_code,sl.item_name,sl.lot_number,t.purpose_text,t.reference_text,t.note)),lower(trim(p_q)))>0))
), page as (
  select * from matched order by created_at desc,id desc offset greatest(coalesce(p_offset,0),0)
  limit case when p_limit is null then null else least(greatest(p_limit,1),200) end
), packed as (
  select p.created_at,p.id,jsonb_build_object(
    'id',p.id,'transactionType',p.transaction_type,'reference',p.reference_text,'purpose',p.purpose_text,'note',p.note,
    'overrideReason',p.override_reason,'sourceTransactionId',p.source_transaction_id,'reversedByTransactionId',rv.id,
    'createdBy',p.created_by,'createdByName',u.display_name,'createdAt',p.created_at,
    'canReverse',rv.id is null and p.source_transaction_id is null and p.transaction_type::text<>'reversal'
      and not exists(select 1 from public.bm_receipts br where br.stock_transaction_id=p.id and br.status='confirmed')
      and not exists(select 1 from public.bm_hpv_kit_distributions hd where hd.stock_transaction_id=p.id)
      and (select count(*) from scoped_lines s where s.transaction_id=p.id)=(select count(*) from public.bm_stock_movement_lines m where m.transaction_id=p.id),
    'totalLineCount',(select count(*) from public.bm_stock_movement_lines m where m.transaction_id=p.id),
    'balanceAfter',r.balance_after,'lines',coalesce((select jsonb_agg(jsonb_build_object(
      'lotId',sl.lot_id,'lotNumber',sl.lot_number,'itemId',sl.item_id,'itemCode',sl.item_code,'itemName',sl.item_name,
      'unit',sl.unit,'locationId',sl.location_id,'locationCode',sl.location_code,'locationName',sl.location_name,'quantity',sl.quantity)
      order by sl.item_code,sl.lot_number,sl.location_code,sl.id) from scoped_lines sl where sl.transaction_id=p.id),'[]'::jsonb)
  ) obj from page p left join public.nipt_users u on u.id=p.created_by
  left join public.bm_stock_transactions rv on rv.source_transaction_id=p.id left join running r on r.transaction_id=p.id
)
select jsonb_build_object('total',(select count(*) from matched),'transactions',
  coalesce((select jsonb_agg(obj order by created_at desc,id desc) from packed),'[]'::jsonb));
$$;
revoke all on function public.bm_stock_history_page(uuid[],uuid,text,text,date,date,integer,integer) from public,anon,authenticated;
grant execute on function public.bm_stock_history_page(uuid[],uuid,text,text,date,date,integer,integer) to service_role;

create or replace function public.reverse_bm_stock_transaction(
  p_transaction uuid,
  p_reason text,
  p_actor uuid
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_role text;
  v_source public.bm_stock_transactions;
  v_line record;
  v_transaction uuid;
begin
  v_role := public.assert_bm_stock_actor(p_actor);
  if v_role <> 'Admin' then raise exception 'Admin permission required for stock reversal'; end if;
  if nullif(trim(coalesce(p_reason, '')), '') is null then raise exception 'Reversal reason is required'; end if;

  -- Serialize HPV distribution cancellation with returns against the same distribution.
  perform 1 from public.bm_hpv_kit_distributions d where d.stock_transaction_id=p_transaction order by d.id for update;
  if exists(
    select 1 from public.bm_hpv_kit_distributions d
    join public.bm_hpv_kit_return_lines rl on rl.distribution_id=d.id
    join public.bm_hpv_kit_returns kr on kr.id=rl.return_id
    where d.stock_transaction_id=p_transaction
      and not exists(select 1 from public.bm_stock_transactions rv where rv.source_transaction_id=kr.stock_transaction_id)
  ) then raise exception 'Cannot reverse HPV distribution with active kit returns'; end if;
  select * into v_source from public.bm_stock_transactions where id = p_transaction for update;
  if not found then raise exception 'BM stock transaction not found'; end if;
  if v_source.transaction_type = 'reversal' then raise exception 'Reversal transactions cannot be reversed'; end if;
  if exists (select 1 from public.bm_stock_transactions where source_transaction_id = v_source.id) then
    raise exception 'BM stock transaction is already reversed';
  end if;

  -- Lock lots in a deterministic order before re-checking balances.
  perform 1
  from public.bm_stock_lots
  where id in (select distinct lot_id from public.bm_stock_movement_lines where transaction_id = v_source.id)
  order by id
  for update;

  for v_line in select lot_id,location_id,sum(quantity) as quantity from public.bm_stock_movement_lines where transaction_id=v_source.id group by lot_id,location_id loop
    if public.bm_lot_location_balance(v_line.lot_id, v_line.location_id) - v_line.quantity < 0 then
      raise exception 'Stock balance cannot be negative after reversal';
    end if;
  end loop;

  insert into public.bm_stock_transactions(transaction_type, note, source_transaction_id, created_by)
  values ('reversal', trim(p_reason), v_source.id, p_actor)
  returning id into v_transaction;

  insert into public.bm_stock_movement_lines(transaction_id, lot_id, location_id, quantity)
  select v_transaction, lot_id, location_id, -quantity
  from public.bm_stock_movement_lines
  where transaction_id = v_source.id;

  return v_transaction;
end;
$$;
revoke all on function public.reverse_bm_stock_transaction(uuid,text,uuid) from public,anon,authenticated;
grant execute on function public.reverse_bm_stock_transaction(uuid,text,uuid) to service_role;
create or replace function public.return_hpv_kit_bundle(
  p_site_id uuid,
  p_returned_on date,
  p_lines jsonb,
  p_reference_text text,
  p_note text,
  p_actor uuid
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_return uuid;
  v_transaction uuid;
  v_line record;
begin
  perform public.assert_bm_stock_actor(p_actor);

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines)=0 then raise exception 'Return lines are required'; end if;
  perform 1 from public.bm_hpv_kit_distributions d
    where d.id in (select x.distribution_id from jsonb_to_recordset(p_lines) as x(distribution_id uuid))
    order by d.id for update;
  if exists (
    select 1 from jsonb_to_recordset(p_lines) as x(distribution_id uuid,distribution_line_id uuid,lot_id uuid,location_id uuid,quantity numeric)
    left join public.bm_hpv_kit_distributions d on d.id=x.distribution_id
    left join public.bm_hpv_kit_distribution_lines dl on dl.id=x.distribution_line_id and dl.distribution_id=d.id
    where d.id is null or d.site_id is distinct from p_site_id
      or (x.distribution_line_id is not null and (dl.id is null or dl.stock_lot_id is distinct from x.lot_id or dl.stock_location_id is distinct from x.location_id))
      or (x.distribution_line_id is null and (d.stock_lot_id is distinct from x.lot_id or d.stock_location_id is distinct from x.location_id
        or exists(select 1 from public.bm_hpv_kit_distribution_lines z where z.distribution_id=d.id)))
      or x.quantity is null or x.quantity<=0 or x.quantity<>trunc(x.quantity)
      or exists(select 1 from public.bm_stock_transactions rv where rv.source_transaction_id=d.stock_transaction_id)
      or x.quantity > coalesce(dl.quantity,d.quantity) - coalesce((
        select sum(rl.quantity) from public.bm_hpv_kit_return_lines rl join public.bm_hpv_kit_returns kr on kr.id=rl.return_id
        where rl.distribution_id=d.id and rl.distribution_line_id is not distinct from x.distribution_line_id
          and not exists(select 1 from public.bm_stock_transactions rv where rv.source_transaction_id=kr.stock_transaction_id)
      ),0)
  ) then raise exception 'Return exceeds remaining active issued stock or references a reversed distribution'; end if;
  if exists(select 1 from jsonb_to_recordset(p_lines) as x(distribution_id uuid,distribution_line_id uuid) group by x.distribution_id,x.distribution_line_id having count(*)>1)
    then raise exception 'Return each issued line only once per save'; end if;

  v_transaction := public.receive_bm_stock_bundle(
    p_lines,
    p_reference_text,
    p_note,
    p_actor
  );

  insert into public.bm_hpv_kit_returns(site_id, returned_on, stock_transaction_id, note, created_by)
  values (p_site_id, coalesce(p_returned_on, (now() at time zone 'Asia/Bangkok')::date), v_transaction, nullif(trim(coalesce(p_note, '')), ''), p_actor)
  returning id into v_return;

  for v_line in
    select * from jsonb_to_recordset(p_lines) as x(
      distribution_id uuid,
      distribution_line_id uuid,
      lot_id uuid,
      location_id uuid,
      quantity numeric
    )
  loop
    insert into public.bm_hpv_kit_return_lines(
      return_id, distribution_id, distribution_line_id, stock_lot_id, stock_location_id, quantity
    )
    values (
      v_return,
      v_line.distribution_id,
      v_line.distribution_line_id,
      v_line.lot_id,
      v_line.location_id,
      v_line.quantity::integer
    );
  end loop;

  return v_return;
end;
$$;
revoke all on function public.return_hpv_kit_bundle(uuid,date,jsonb,text,text,uuid) from public,anon,authenticated;
grant execute on function public.return_hpv_kit_bundle(uuid,date,jsonb,text,text,uuid) to service_role;
