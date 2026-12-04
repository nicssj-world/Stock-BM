# Purchase orders: port from CHEM-IMMUNO-QMS

Status: implemented on branch `feat/purchase-orders-chem-port`. **Not deployed.** Production migration, deployment and creation of real sales-representative accounts need separate owner approval.

## Source and scope

- Owner request (2026-12-04): the whole purchase-order workflow, the same as CHEM-IMMUNO. Staff key the order, a sales representative confirms it, the representative attaches the delivery note, and the file is carried through to receiving.
- Source of truth: CHEM-IMMUNO-QMS `origin/main` at `2620830`. The local CHEM checkout was on an older branch without the delivery-note work, so it was not used.
- Ported CHEM migrations:
  - `20261126110000`: orders, templates, drafts, numbers, snapshots
  - `20261127095000`: seller confirmation
  - `20261201110000` and `20261201120000`: orderer and seller signatures
  - `20261202103200` and `20261202104500`: revisions before acknowledgement
  - `20261202125100` and `20261202144500`: delivery Excel, Admin upload
  - `20261202135500`: delivery receiving
  - `20261202183000`: notifications
- Not changed: Genomic-CBH, LABCBH-Stock, CHEM-IMMUNO, the LAB-Report-Center stock port, the live functions `receive_bm_stock*`, and the receiving feature flag.

## Owner decisions (2026-12-04)

| Topic | Decision |
|---|---|
| Behaviour | Same as CHEM-IMMUNO. The order is **not tied to a vendor**; the vendor is chosen at receiving. The delivery note is an Excel file. |
| Sales representative | Signs in with an account. New restricted role `SalesRep` that sees only purchase orders and their own signature, like `Signer` sees only EQA. |
| Account risk | Sales-rep accounts live in `nipt_users` (Genomic `CBH-Staff`), the same as Signer accounts. Accepted. Genomic-CBH is not changed. |
| Notifications | In-app bell that reloads when a page opens or the tab gets focus. No Supabase Realtime. |

## Adaptations to Stock-BM (proposals, for review)

1. **One stock instead of CHE/IMM warehouses.** Admin ≈ admin/supervisor, Staff ≈ staff. Assistant and Signer have no access.
   - Create a draft or confirm an order: Admin or Staff. Only the creator edits their own draft.
   - Revise before the seller acknowledges, or cancel: the creator or any Admin.
   - Templates: create as Admin or Staff; edit or delete as the creator or Admin.
2. **Reorder point is `bm_stock_items.minimum_stock`.**
   - The default order quantity is that number rounded up (CHEM's ROP rule).
   - Stock-BM treats 0 as a real minimum, so a 0 minimum gives a default of 0 and the user types the quantity.
   - The 30-day usage counts `issue` transactions and removes reversed issues by their source date, as CHEM does. The window includes its end instant.
3. **Database calls.** Functions take `p_actor` and run only through the service role, checked with `bm_require_role`. CHEM instead uses `auth.uid()` with RLS.
   - Because the service role bypasses RLS, visibility is enforced in `lib/server/purchase-orders.ts` (`canViewOrder`):
     - a draft is visible only to its creator;
     - a SalesRep sees only ordered or cancelled orders.
   - RLS read policies are added as well.
4. **Files.** Delivery notes go to the existing private bucket `bm-quality` and `bm_attachments`, with `module='stock'`, `entity_type='purchase-order-delivery'` and `kind='delivery-note'`.
   - The `bm_po_delivery_attachment_guard` trigger checks the order state and the uploader on insert: the acknowledging SalesRep or an Admin, after acknowledgement and before cancellation.
   - The same trigger blocks updates and deletes.
   - The generic attachment routes refuse to list, upload or delete delivery notes. Delete is refused before the stored file is touched.
5. **Receiving.** Stock-BM has no saved receive-wizard draft. Instead:
   - "นำไปรับเข้า" opens `/receiving?po=&delivery=`.
   - The server parses the stored file with the existing Bill importer. The Customer PO must match the order, and a consignment Bill is refused.
   - The wizard creates the normal `bm_receipts` draft, and `createReceiptDraft` links it through `link_bm_po_delivery_receipt`. The Bill number and date in that link come from a **server re-parse of the stored file**. If linking fails, the new draft is deleted.
   - One file has one Bill identity and **at most one receipt that is not cancelled**. Cancelling the draft frees the file.
   - The same Bill cannot be claimed for another order or file.
   - A linked receipt keeps its vendor and cannot be confirmed against a cancelled order (trigger on `bm_receipts`).
   - Stock is still written only by `confirm_bm_receipt`.
6. **Received progress.** Counts confirmed linked receipts for the order's items. A receipt whose stock transaction was reversed is not counted.
7. **Printing.** `/purchase-orders/[id]/report` is print-styled HTML with `window.print()`, following AGENTS.md. The Excel export keeps CHEM's 7-column layout. Packing size becomes Cat. No., and ROP becomes Minimum.
8. **Seller signature.** As in CHEM, the representative's saved signature (`bm_user_signers`) is used when one exists. The person's own signature is managed at `/my-signature`, which is open to SalesRep.

## Files

- Migrations:
  - `supabase/migrations/202612040000_bm_sales_rep_role.sql`
  - `202612040001_bm_purchase_orders.sql`
  - `202612040002_bm_po_delivery_receiving.sql`
  - `202612040003_bm_delivery_notifications.sql`
- Server: `lib/server/purchase-orders.ts`, `po-delivery.ts`, `notifications.ts`, `purchase-order-workbook.ts`, and the `auth.ts` helpers `requirePurchaseOrderActor`, `requireSignatureOwner` and the page variants.
- Pages: `app/(protected)/purchase-orders/**`. APIs: `app/api/purchase-orders/**` and `app/api/notifications`.
- UI: `components/purchase-orders/*`, `components/receiving/delivery-bill-import.tsx`, `po-delivery-queue.tsx`, `components/notification-bell.tsx`.

## Known differences and open points

- CHEM keeps one receive draft per file and continues an Invoice for partial deliveries. Stock-BM links one receipt per file. A later delivery should come as a new delivery note (a new Bill). The order page shows outstanding quantities.
- The vendor evaluation snapshot's `poNumber` stays `null`; it is not linked yet.
- No E2E browser run was possible: this machine has no Docker, so there is no local Supabase Auth.

## Item Master import from supplier Bills (added 2026-12-04)

**Source and decisions**
- Ported from CHEM-IMMUNO `createSupplierExcelProduct` and the incremental product import (`origin/main` `2620830`).
- Owner decisions:
  - Both a single-row create during receiving and a whole-file staged import.
  - The file is the same 9-column supplier Bill; the owner supplied a sample Bill.
  - Category, unit, minimum and Lot/Expiry tracking are entered on the review screen.
  - Admin and Staff may create items.

**Values**
- `item_code` and `catalog_no` = RDTH Code; `name` = Description. Both can be edited before creating.
- The RDTH and Material codes become approved supplier codes for the chosen vendor, plus a vendor link (`vendor_catalog_no` = RDTH).
- Material No. is **not** written to `manufacturer_barcode`, because that field holds the scannable GTIN.

**Duplicates fail closed.** Creation is refused when any of these is already in use:
- the item code;
- the same active name (ignoring case and spaces);
- RDTH or Material as a Catalog/REF (also without leading zeros), as an item code, or as a live supplier code of that vendor.

**Staged import**
- Dispositions: `New`, `Existing` (skipped), `Conflict`, `Duplicate in file`.
- CHEM's `Update` is left out because a Bill carries no master data to update.
- Only one review is open at a time.
- Apply is all-or-nothing and re-checks every row.
- Batches and rows are immutable once applied or cancelled.

**Not done:** existing items are never edited, and no lot, balance or stock is written.

**Files**
- `supabase/migrations/202612040004_bm_item_import.sql`
- `lib/stock/item-import.ts`, `lib/server/item-import.ts`
- `app/api/receiving/supplier-items`, `app/api/stock/item-import/**`
- `app/(protected)/item-import`
- `components/receiving/new-item-dialog.tsx`, `components/stock/*`

**Check against the owner's sample.** All 13 rows of the sample already match the live Item Master. Receiving that Bill needs no new items.
