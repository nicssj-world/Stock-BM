-- SalesRep: a supplier's sales representative (CHEM-IMMUNO: can_confirm_purchase_orders on a viewer account).
-- Restricted like Signer: the app allows only purchase-order pages and the person's own signature
-- (lib/server/auth.ts). All reads and writes go through the server's service-role client, so the role
-- gets no RLS read role here.

alter table public.bm_user_access drop constraint if exists bm_user_access_role_check;
alter table public.bm_user_access
  add constraint bm_user_access_role_check
  check (role in ('Admin', 'Staff', 'Assistant', 'Signer', 'SalesRep'));

create or replace function public.current_bm_role()
returns text language sql stable security definer set search_path = public as $$
  select access.role
  from public.bm_user_access access
  join public.nipt_users users on users.id = access.user_id
  where access.user_id = auth.uid()
    and access.is_active
    and users.is_active
    and access.role not in ('Signer', 'SalesRep');
$$;

notify pgrst, 'reload schema';
