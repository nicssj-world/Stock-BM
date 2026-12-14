# Calendar group digest implementation

Approved design: one teal/white Flex bubble per resolved LINE destination and send day. Show the date once, calendar headings separated by a rule, existing colored rows, and a full-width button for each nonempty calendar. Preserve holiday, first-announcement, private-note and LINE opt-in rules.

- [x] Add failing tests for merged rendering, destination grouping, immutable retries and duplicate/concurrent delivery.
- [x] Reuse the existing row renderer for the approved merged bubble and text fallback. Handle LINE size limits without truncating entries.
- [x] Add a service-only group outbox and atomic claim function. Persist payload, member calendars, destination and stable retry keys; preserve existing sent/skipped calendar ledger rows during rollout.
- [x] Integrate grouped delivery with the cron; preserve independent group failures and calendar-level results.
- [x] Run focused tests, typecheck, lint and build. Validate the migration in a disposable database if available. Document rollout order and actual verification limits; do not fire a production cron for testing.

Deployment requires applying the additive migration before releasing the new cron code. Vercel access was unavailable during the preceding live audit; exact deployed SHA is unverified.

## Verification and rollout notes

- Focused calendar tests, changed-file ESLint, TypeScript and production build checked locally. Full-suite run found an existing assertion failure in `components/inventory-metric-filter.test.ts` (the checked HEAD source has no `filterByStatus('low')`); unrelated inventory files were not changed.
- `scripts/test-calendar-digest-outbox.mjs` exercises 10 disposable PostgreSQL/PGlite scenarios: first claim, duplicate claim, immutable payload/retry keys, fencing, calendar completion, rollout skips, lease recovery, expiry, destination changes, service-only privileges. Docker was unavailable for a full native disposable replay. After the approved Production migration, a service-role empty-payload no-op RPC was verified on native PostgreSQL inside a rolled-back transaction; no message records were created.
- `node scripts/preview-calendar-digest.mjs` writes `out/calendar-digest/preview.html` and `flex.json` from the real builder with the approved sample. Local HTML preview checked at 320px and 390px without horizontal overflow; this is not a LINE-client rendering test.
- Retries preserve the entire payload including sender, choose and persist text fallback before sending it, and stop at 23 hours before LINE's retry-key retention expires. Empty calendars retain the existing skipped behavior. A frozen batch is not expanded by edits made later that day.
- Apply `20261214161143_calendar_group_digest.sql` before deploying the cron code. The new table/RPCs are additive and service-only; the existing calendar ledger is retained. Old sent/skipped rows are excluded during rollout; uncertain legacy sending/failed rows require reconciliation rather than automatic replay.
- Do not roll back to the old sender during an uncertain new batch; it does not know the persisted retry keys. Confirm LINE acceptance first. Rolling back after a completed batch retains the per-calendar sent rows, so the old code skips them.
- Production migration applied on explicit deployment request: ledger version `20261214161143`, name `calendar_group_digest`. RLS and service-only RPC/table access verified; existing daily sent/skipped rows unchanged, new outbox empty. Local migration filename aligned to the server-assigned version without changing applied SQL. Direct Vercel access is unavailable; GitHub confirms the existing Vercel integration succeeds on main. Release proceeds through that existing integration. No LINE send triggered for testing.
