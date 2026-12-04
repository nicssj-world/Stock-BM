-- Disabled-by-default Report Center endpoint uses these service-role-only RPCs.
-- No authenticated/anonymous client can write a run or read its receipt here.
create table public.report_center_iqc_receipts(
 external_key text primary key check(external_key ~ '^[a-f0-9]{64}$'),
 payload_hash text not null check(payload_hash ~ '^[a-f0-9]{64}$'),
 receipt uuid not null unique default gen_random_uuid(),
 run_id uuid not null references public.iqc_runs(id),
 payload jsonb not null,event_instrument uuid not null,event_control uuid not null,event_assay text not null,event_at timestamptz not null,
 created_at timestamptz not null default now(),unique(event_instrument,event_control,event_assay,event_at)
);
alter table public.report_center_iqc_receipts enable row level security;
revoke all on public.report_center_iqc_receipts from public,anon,authenticated,service_role;

create function public.report_center_iqc_snapshot(p_instrument uuid,p_control uuid,p_analytes uuid[],p_actor uuid,p_trucount uuid)
returns jsonb language sql security definer set search_path=public,pg_temp as $$
select jsonb_build_object(
 'instrument',(select jsonb_build_object('id',id,'is_active',is_active) from public.iqc_instruments where id=p_instrument),
 'equipment',(select jsonb_build_object('id',r.portal_equipment_id,'status',r.status) from public.bm_portal_equipment_links l join public.bm_portal_equipment_refs r on r.portal_equipment_id=l.portal_equipment_id where l.module='iqc' and l.entity_id=p_instrument limit 1),
 'actor',(select jsonb_build_object('id',u.id,'is_active',u.is_active,'access_active',a.is_active,'role',a.role) from public.nipt_users u join public.bm_user_access a on a.user_id=u.id where u.id=p_actor),
 'lot',(select jsonb_build_object('id',l.id,'lot_number',l.lot_number,'is_active',l.is_active,'expiry_date',l.expiry_date,'level',m.level) from public.iqc_control_lots l join public.iqc_control_materials m on m.id=l.control_material_id where l.id=p_control),
 'trucount',(select jsonb_build_object('id',id,'lot_number',lot_number) from public.bm_stock_lots where id=p_trucount),
 'analytes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'code',code,'data_type',data_type,'scale',scale,'is_active',is_active) order by id) from public.iqc_analytes where id=any(p_analytes)),'[]'::jsonb),
 'specs',coalesce((select jsonb_agg(jsonb_build_object('analyte_id',analyte_id,'assigned_mean',assigned_mean,'assigned_sd',assigned_sd,'lab_mean',lab_mean,'lab_sd',lab_sd,'lab_locked_at',lab_locked_at,'active_limit',active_limit) order by analyte_id) from public.iqc_control_specs where control_lot_id=p_control and analyte_id=any(p_analytes)),'[]'::jsonb),
 'plans',coalesce((select jsonb_agg(jsonb_build_object('id',id,'analyte_id',analyte_id,'instrument_id',instrument_id,'frequency',frequency,'required_levels',required_levels,'westgard_rules',westgard_rules) order by id) from public.iqc_control_plans where is_active and analyte_id=any(p_analytes)),'[]'::jsonb),
 'points',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'analyte_id',v.analyte_id,'stat_value',v.stat_value,'status',v.status,'is_voided',v.is_voided,'qualitative_value',v.qualitative_value,'when',to_char(r.run_datetime at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')||'Z','instrument_id',r.instrument_id) order by v.id) from public.iqc_result_values v join public.iqc_runs r on r.id=v.run_id where v.control_lot_id=p_control and v.analyte_id=any(p_analytes)),'[]'::jsonb)
);
$$;
revoke all on function public.report_center_iqc_snapshot(uuid,uuid,uuid[],uuid,uuid) from public,anon,authenticated;
grant execute on function public.report_center_iqc_snapshot(uuid,uuid,uuid[],uuid,uuid) to service_role;

create function public.report_center_iqc_receipt(p_key text) returns jsonb
language sql security definer set search_path=public,pg_temp as $$
 select jsonb_build_object('contract','lrc-stock-iqc-v1','externalKey',external_key,'payloadHash',payload_hash,'receipt',receipt,'runId',run_id) from public.report_center_iqc_receipts where external_key=p_key;
$$;
revoke all on function public.report_center_iqc_receipt(text) from public,anon,authenticated;
grant execute on function public.report_center_iqc_receipt(text) to service_role;

create function public.report_center_iqc_commit(p_key text,p_hash text,p_payload jsonb,p_actor uuid,p_expected jsonb,p_run uuid,p_rows jsonb,p_updates jsonb)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare old_receipt public.report_center_iqc_receipts%rowtype;current_state jsonb;ids uuid[];control_id uuid;instrument uuid;trucount uuid;item jsonb;changed integer;
begin
 if p_key is null or p_hash is null or jsonb_typeof(p_payload) is distinct from 'object' or jsonb_typeof(p_rows) is distinct from 'array' or jsonb_typeof(p_updates) is distinct from 'array' or p_key !~ '^[a-f0-9]{64}$' or p_hash !~ '^[a-f0-9]{64}$' or p_payload->>'contract' is distinct from 'lrc-stock-iqc-v1' then raise exception 'INVALID_INPUT' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_key,0));
 select * into old_receipt from public.report_center_iqc_receipts where external_key=p_key;
 if found then if old_receipt.payload_hash<>p_hash then raise exception 'IDEMPOTENCY_CONFLICT' using errcode='23505';end if;return public.report_center_iqc_receipt(p_key);end if;
 -- Short commit barrier also covers existing manual DML; evaluation is computed
 -- outside SQL and must still match all native facts/history under this barrier.
 lock table public.iqc_runs,public.iqc_result_values,public.iqc_run_consumables,public.iqc_analytes,public.iqc_control_specs,public.iqc_control_plans,public.iqc_control_lots,public.iqc_control_materials,public.iqc_instruments,public.bm_portal_equipment_links,public.bm_portal_equipment_refs,public.bm_stock_lots,public.nipt_users,public.bm_user_access in share row exclusive mode;
 instrument:=(p_payload->>'instrumentId')::uuid;control_id:=(p_payload->'control'->>'controlLotId')::uuid;trucount:=(p_payload->'trucount'->>'stockLotId')::uuid;
 select array_agg((value->>'analyteId')::uuid order by key) into ids from jsonb_each(p_payload->'results');
 if cardinality(ids) is distinct from 4 or (select count(distinct x) from unnest(ids) x)<>4 or jsonb_array_length(p_rows)<>4 then raise exception 'INVALID_RESULTS' using errcode='22023';end if;
 current_state:=public.report_center_iqc_snapshot(instrument,control_id,ids,p_actor,trucount);
 if current_state is distinct from p_expected then raise exception 'STALE_SNAPSHOT' using errcode='40001';end if;
 if current_state->'actor'->>'is_active' is distinct from 'true' or current_state->'actor'->>'access_active' is distinct from 'true' or current_state->'actor'->>'role' not in ('Admin','Staff') or current_state->'instrument'->>'is_active' is distinct from 'true' or current_state->'lot'->>'is_active' is distinct from 'true' or (current_state->'lot'->>'expiry_date')::date < (clock_timestamp() at time zone 'Asia/Bangkok')::date then raise exception 'REFERENCE_UNAVAILABLE' using errcode='42501';end if;
 if exists(select 1 from public.iqc_runs r join public.iqc_result_values v on v.run_id=r.id where r.instrument_id=instrument and r.run_datetime=(p_payload->>'acquiredAt')::timestamptz and v.control_lot_id=control_id and v.analyte_id=any(ids)) then raise exception 'EXISTING_NATIVE_RUN_REVIEW' using errcode='23505';end if;
 insert into public.iqc_runs(id,instrument_id,run_datetime,entered_by,note) values(p_run,instrument,(p_payload->>'acquiredAt')::timestamptz,p_actor,'Report Center IQC');
 insert into public.iqc_run_consumables(run_id,kind,lot_number,stock_lot_id,applies_scope,bead_count_per_tube) values(p_run,'trucount-tube',p_payload->'trucount'->>'lotNumber',trucount,'absolute-only',(p_payload->'trucount'->>'beadsPerPellet')::numeric);
 for item in select value from jsonb_array_elements(p_rows) loop
  if (item->>'analyteId')::uuid<>all(ids) then raise exception 'INVALID_ANALYTE' using errcode='22023';end if;
  if (select value->>'rawValue' from jsonb_each(p_payload->'results') where value->>'analyteId'=item->>'analyteId') is distinct from item->>'rawValue' then raise exception 'RAW_VALUE_MISMATCH' using errcode='22023';end if;
  insert into public.iqc_result_values(id,run_id,control_lot_id,analyte_id,numeric_value,stat_value,z_score,violated_rules,status,evaluation_baseline_id,evaluation_policy_profile,evaluated_at)
   values((item->>'id')::uuid,p_run,control_id,(item->>'analyteId')::uuid,(item->>'rawValue')::numeric,(item->>'statValue')::numeric,(item->>'z')::numeric,array(select jsonb_array_elements_text(item->'violated')),item->>'status',null,null,null);
 end loop;
 for item in select value from jsonb_array_elements(p_updates) loop
  update public.iqc_result_values set z_score=(item->>'z')::numeric,violated_rules=array(select jsonb_array_elements_text(item->'violated')),status=item->>'status' where id=(item->>'id')::uuid and control_lot_id=control_id and analyte_id=any(ids) and not is_voided;
  get diagnostics changed=row_count;if changed<>1 then raise exception 'STALE_HISTORY' using errcode='40001';end if;
 end loop;
 insert into public.bm_audit_logs(actor_id,action,entity_type,entity_id,detail) values(p_actor,'iqc.run.create','iqc-run',p_run,jsonb_build_object('source','report-center','externalKey',p_key,'payloadHash',p_hash));
 insert into public.report_center_iqc_receipts(external_key,payload_hash,run_id,payload,event_instrument,event_control,event_assay,event_at) values(p_key,p_hash,p_run,p_payload,instrument,control_id,p_payload->>'assay',(p_payload->>'acquiredAt')::timestamptz);
 return public.report_center_iqc_receipt(p_key);
end;
$$;
revoke all on function public.report_center_iqc_commit(text,text,jsonb,uuid,jsonb,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.report_center_iqc_commit(text,text,jsonb,uuid,jsonb,uuid,jsonb,jsonb) to service_role;
