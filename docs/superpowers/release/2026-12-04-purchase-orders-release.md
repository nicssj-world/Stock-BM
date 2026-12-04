# Purchase orders (CHEM-IMMUNO port): release notes and runbook

This runbook is prepared only. **Nothing here has been run against Production.** Production migration, deployment and creating sales-representative accounts each need explicit owner approval.

## Commits (branch `feat/purchase-orders-chem-port`, from `main` `840bb22`)

| Commit | Change |
|---|---|
| `038a8f9` | PO schema and the restricted SalesRep role |
| `56423f8` | PO pages, Excel export, sales-rep confirmation |
| `165fcd2` | Delivery notes linked to receiving |
| `e617499` | Delivery notifications |
| `2c630e5` | Item Master import from supplier Bills |

## Migrations (apply in this order, nothing else)

```text
202612040000_bm_sales_rep_role.sql
202612040001_bm_purchase_orders.sql
202612040002_bm_po_delivery_receiving.sql
202612040003_bm_delivery_notifications.sql
202612040004_bm_item_import.sql
```

- None of them changes the stock ledger or `receive_bm_stock*`, and none seeds data or turns on a feature flag.
- `202612040002` adds triggers on the existing tables `bm_attachments` and `bm_receipts`. They act only on delivery-note rows and on receipts linked to a delivery note.

## Evidence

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

## Owner steps after approval

1. Follow the backup, dry-run and snapshot steps in `2026-09-18-stock1-production-safe-release.md`. Check that the dry-run lists exactly the five files above.
2. Deploy the app.
3. Create sales-representative accounts in Admin → Users with Stock role **SalesRep (ผู้แทนขาย · ใบสั่งซื้อเท่านั้น)**. They are `nipt_users` accounts with Genomic role `CBH-Staff`; you accepted this risk as for Signer.
4. Receiving from a delivery note needs the receiving flag `bm_receiving_policies.is_enabled`. Do step 5 after the deploy. Ordering, rep confirmation, delivery upload and notifications work without the flag.
5. **Receiving flag (owner decision 2026-12-04: on).**
   - **What was found on 2026-12-04.** A read-only check of the Supabase project configured in `.env.local` (the only environment) showed:
     - the newest policy is version 1, with `is_enabled = true` and `expiry_exception_enabled = false`;
     - `is_approved = false`: the flag was switched on without an approval record.

     Nothing was written. If the flag is still on at release time, skip the "Turn on" step below and run only the check.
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
