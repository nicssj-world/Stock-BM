# Purchase orders (CHEM-IMMUNO port): release notes and runbook

This runbook is prepared only. **Nothing here has been run against Production.** Production migration, deployment and creating sales-representative accounts each need explicit owner approval.

## Commits (branch `feat/purchase-orders-chem-port`, from `main` `840bb22`)

| Commit | Change |
|---|---|
| `038a8f9` | PO schema and the restricted SalesRep role |
| `56423f8` | PO pages, Excel export, sales-rep confirmation |
| `165fcd2` | Delivery notes linked to receiving |
| `e617499` | Delivery notifications |

## Migrations (apply in this order, nothing else)

```text
202612040000_bm_sales_rep_role.sql
202612040001_bm_purchase_orders.sql
202612040002_bm_po_delivery_receiving.sql
202612040003_bm_delivery_notifications.sql
```

- None of them changes the stock ledger or `receive_bm_stock*`, and none seeds data or turns on a feature flag.
- `202612040002` adds triggers on the existing tables `bm_attachments` and `bm_receipts`. They act only on delivery-note rows and on receipts linked to a delivery note.

## Evidence

| Check | Result |
|---|---|
| `npx vitest run` | PASS: 886 passed, 1 skipped (repo default) |
| `npx tsc --noEmit` | PASS |
| `npm run lint` | PASS: 0 errors; 30 warnings, all pre-existing |
| `npm run build` | PASS |
| SQL tests on real PostgreSQL 17 | PASS: all 17 files in `supabase/tests/` (14 existing plus new `l0-24`, `l0-25`, `l0-26`), on a disposable local cluster with all 114 migrations applied |
| `npm run test:db` (Supabase local in Docker) | NOT RUN: Docker is not installed on this machine |
| Browser E2E (staff → SalesRep → receiving) | NOT RUN: needs local Supabase Auth (Docker) |
| Concurrent confirmation creating unique PO numbers | NOT RUN as a concurrency test. Same design as CHEM: a row-locked counter plus an advisory lock per client key. Sequential uniqueness and repeated confirmation are covered by `l0-24`. |

About the plain-PostgreSQL harness: it stubs `auth.uid()`, `storage.buckets/objects` and the `anon`, `authenticated` and `service_role` roles. It runs each migration in one transaction and loads the seed before `202608270002`, the same way `scripts/db-test.mjs` does.

## Owner steps after approval

1. Follow the backup, dry-run and snapshot steps in `2026-09-18-stock1-production-safe-release.md`. Check that the dry-run lists exactly the four files above.
2. Deploy the app.
3. Create sales-representative accounts in Admin → Users with Stock role **SalesRep (ผู้แทนขาย · ใบสั่งซื้อเท่านั้น)**. They are `nipt_users` accounts with Genomic role `CBH-Staff`; you accepted this risk as for Signer.
4. Receiving from a delivery note needs the existing receiving flag (`bm_receiving_policies.is_enabled`). This release does not turn it on. Ordering, rep confirmation, delivery upload and notifications work without it.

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
