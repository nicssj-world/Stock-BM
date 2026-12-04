# Purchase orders (CHEM-IMMUNO port): release notes and runbook

**Released to Production on 2026-12-04** on the owner's instruction: the five migrations below were applied and PR #8 was merged (`5ad33e1`). UAT has **not** been run, and creating sales-representative accounts is still an owner step.

## Release record (2026-12-04)

| Step | Result |
|---|---|
| Database backup | SKIPPED on the owner's instruction. There is no restore point taken for this release. |
| Read-only preflight: dependencies present, role constraint and `current_bm_role` matching the repository, none of the new tables existing | PASS |
| `supabase db push` | NOT USED (see "Applying migrations to this project") |
| Rehearsal: the five files and their history rows in one transaction with `lock_timeout = 10s`, then rollback | PASS: nothing changed |
| Apply: the same transaction, committed | PASS: versions `202612040000` to `202612040004` recorded in `supabase_migrations.schema_migrations` |
| Row counts and stock balance of existing tables, before against after | PASS: unchanged |
| New role allowed, new RPCs present, `anon` and `authenticated` unable to execute any new function, RLS enabled on every new table | PASS |
| Receiving flag after release | `is_enabled = true`, `expiry_exception_enabled = false` (not changed by this release) |
| CI on `main` for `5ad33e1` | PASS |
| Vercel Production deployment of `5ad33e1` | PASS |
| Unauthenticated smoke checks: `/login` loads, new pages redirect to login, the notifications API returns 401 | PASS |
| Signed-in use of the new features on Production, and the UAT checklist below | NOT RUN |

## Applying migrations to this project

Do not run `supabase db push`. The remote migration history of this shared Supabase project does not match the file versions in this repository, so a push would try to replay old migrations.

For a new migration:

1. Check read-only that its dependencies exist and its objects do not.
2. Put only the new files, and an insert of their versions into `supabase_migrations.schema_migrations`, in one transaction with a `lock_timeout`.
3. Rehearse it ending in `rollback`, then run it ending in `commit`, with `supabase db query --linked -f <file>`.
4. Migrate before merging: a merge to `main` deploys Production through Vercel.

## Commits (branch `feat/purchase-orders-chem-port`, from `main` `840bb22`)

| Commit | Change |
|---|---|
| `038a8f9` | PO schema and the restricted SalesRep role |
| `56423f8` | PO pages, Excel export, sales-rep confirmation |
| `165fcd2` | Delivery notes linked to receiving |
| `e617499` | Delivery notifications |
| `2c630e5` | Item Master import from supplier Bills |

## Migrations (applied in this order)

```text
202612040000_bm_sales_rep_role.sql
202612040001_bm_purchase_orders.sql
202612040002_bm_po_delivery_receiving.sql
202612040003_bm_delivery_notifications.sql
202612040004_bm_item_import.sql
```

- None of them changes the stock ledger or `receive_bm_stock*`, and none seeds data or turns on a feature flag.
- `202612040002` adds triggers on the existing tables `bm_attachments` and `bm_receipts`. They act only on delivery-note rows and on receipts linked to a delivery note.

## Evidence before release

| Check | Result |
|---|---|
| `npx vitest run` | PASS: 896 passed, 1 skipped (repo default) |
| `npx tsc --noEmit` | PASS |
| `npm run lint` | PASS: 0 errors; 30 warnings, all pre-existing |
| `npm run build` | PASS |
| SQL tests on real PostgreSQL 17 | PASS: all 18 files in `supabase/tests/` (14 existing plus new `l0-24` to `l0-27`), on a disposable local cluster with all 115 migrations applied |
| Owner's sample supplier Bill (read-only copy) against the live Item Master (read-only) | PASS: 13 rows parsed into 13 products, all `Existing`; nothing would be created |
| `npm run test:db` (Supabase local in Docker) | NOT RUN: Docker is not installed on this machine |
| Browser E2E (staff → SalesRep → receiving) | NOT RUN: needs local Supabase Auth (Docker) |
| Concurrent confirmation creating unique PO numbers | NOT RUN as a concurrency test. Same design as CHEM: a row-locked counter plus an advisory lock per client key. Sequential uniqueness and repeated confirmation are covered by `l0-24`. |

About the plain-PostgreSQL harness: it stubs `auth.uid()`, `storage.buckets/objects` and the `anon`, `authenticated` and `service_role` roles. It runs each migration in one transaction and loads the seed before `202608270002`, the same way `scripts/db-test.mjs` does.

## Remaining owner steps

1. Run the UAT checklist below.
2. After UAT, create sales-representative accounts in Admin → Users with Stock role **SalesRep (ผู้แทนขาย · ใบสั่งซื้อเท่านั้น)**. They are `nipt_users` accounts with Genomic role `CBH-Staff`; you accepted this risk as for Signer. UAT step 2 needs one test account of this role.
3. Receiving from a delivery note needs the receiving flag `bm_receiving_policies.is_enabled`. It was on at release. Ordering, rep confirmation, delivery upload and notifications work without the flag.
4. The newest flag version still has no approval record (`is_approved = false`). The reference below shows how the flag is checked, turned on and turned off.

## Receiving flag reference

**Owner decision 2026-12-04: on.**

- **What was found on 2026-12-04.** A read-only check of the Supabase project configured in `.env.local` (the only environment) showed:
  - the newest policy is version 1, with `is_enabled = true` and `expiry_exception_enabled = false`;
  - `is_approved = false`: the flag was switched on without an approval record.

  Nothing was written. It was still on after the release, so the "Turn on" step was not run.
- **Check (read-only).** Both the app (`loadPolicy`) and `confirm_bm_receipt` read only the newest version.

  ```sql
  select version, is_enabled, expiry_exception_enabled, is_approved, approved_by, approved_at
  from public.bm_receiving_policies order by version desc limit 1;
  ```

- **Turn on (only if the check shows `is_enabled = false`).**
  - Add a new version. Never edit an old row: the versions are the history.
  - Expiry exceptions stay off until P-01/P-02 are decided.
  - Replace `<owner E-Phis>` with your own account.

  ```sql
  insert into public.bm_receiving_policies(version, is_enabled, expiry_exception_enabled, expiry_exception_min_role,
    expiry_exception_requires_second_approval, is_approved, approved_by, approved_at, created_by)
  select coalesce(max(p.version), 0) + 1, true, false, null, null, true, u.id, now(), u.id
  from public.bm_receiving_policies p, public.nipt_users u
  where u.ephis_id = '<owner E-Phis>'
  group by u.id;
  ```

- **Expected result.** Run the check again; the newest version shows `is_enabled = true` and `expiry_exception_enabled = false`. Open `/receiving` as Staff: the queue "ใบส่งของจากผู้แทนขาย" is shown.
- **Turn off (rollback).** Insert another new version with `is_enabled = false`, using the same statement with `true` changed to `false` in the third column. Stock already received stays in the ledger. Only new receipts stop.
- **Effect on staff.** The "รับเข้า / Receiving" menu is shown, and the mobile Receive button opens `/receiving` instead of `/movements?mode=receive`. Tell staff before you switch it on.

## UAT checklist (synthetic data)

This runs on Production. A confirmed receipt adds real stock and a confirmed order uses a real order number, so stop before confirming a receipt, or reverse it afterwards.

1. As Staff, create a draft, confirm it with a saved signature, print it (`/purchase-orders/[id]/report`) and export Excel.
2. As SalesRep:
   - you see only "ใบสั่งซื้อ" and "ลายเซ็นของฉัน";
   - opening `/inventory`, `/receiving`, `/admin` or `/eqa` redirects you back to purchase orders;
   - confirm the order, then attach an `.xlsx` Bill whose Customer PO is the order number.
3. As Staff:
   - the bell shows the new delivery note;
   - "นำไปรับเข้า" → choose the vendor → "นำเข้าใบส่งของ" → receive part of it;
   - the order page shows partial progress;
   - trying to receive the same file again is refused.
4. Reverse the receipt's stock transaction. The order's received quantity goes back down.
5. Cancel an order whose delivery-note receipt is still a draft. Confirming that receipt is refused.
6. Item import:
   - At receiving, import a synthetic Bill with an unknown RDTH. Use "สร้างสินค้าใหม่", fill category and unit, and check the LOT matches the new item.
   - Repeating with the same name or code is refused.
   - At `/item-import`, stage a Bill with new and existing rows, set the batch defaults, then apply. Only the New rows are created.
   - Stage another Bill and cancel it. Nothing changes.
