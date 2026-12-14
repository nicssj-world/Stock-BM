# Report Center IQC receiver candidate

Branch แยกสำหรับ Review เท่านั้น ไม่ Merge/Deploy หรือเปิดใช้งาน Production

Receiver `/api/integrations/report-center/iqc/[key]` รับ PUT/GET แบบ Machine-to-machine ผ่าน HTTPS และ Scoped Bearer เท่านั้น ปิดเป็นค่าเริ่มต้น ไม่มีการเปิดใช้จาก Migration ต้องได้รับอนุมัติแยกก่อนตั้ง `LRC_IQC_RECEIVER_ENABLED=1`, `LRC_IQC_RECEIVER_TOKEN` และ Host-private `LRC_IQC_QUALIFICATION` ให้ตรง Schema ใน `report-center-iqc-contract.ts` ห้าม Commit ค่าจริง

รับเฉพาะ COE/Low, Instrument/Control/Trucount/Analyte UUID ที่ยืนยันแล้ว และค่าปกติ %CD3/AbsCD3/%CD4/AbsCD4 พร้อม Raw Decimal Text ไม่รับ Patient/Sample Identity ไม่เดา Responsible Actor หรือจับคู่ระดับ Control ตรวจ Native Account/Role/Equipment/Active Lot/Expiry และใช้ CD4 Evaluation เดิมผ่าน Pure Helper

Migration `20261204114905_report_center_iqc_atomic_receiver.sql` เพิ่ม Service-role RPC/Private Receipt Ledger การบันทึก Run, Consumable, 4 Values, History Evaluation, Audit และ Receipt อยู่ใน Transaction เดียว มี Key/Hash Replay, Physical Event Guard และ Snapshot Conflict ตรวจ GET หลังคำตอบหายก่อน Retry ไม่ใช้ API Acceptance แทน Clinical Delivery

Development verification วันที่ 4 ธันวาคม 2026:

- Full Vitest: PASS 914, FAIL 0, SKIPPED 1
- `npx tsc --noEmit`, Production Build และ Scoped ESLint: PASS
- Native PostgreSQL Receiver Test จาก LAB Report Center: PASS 1 (Synthetic Compatibility Schema; Atomic Rollback/Concurrency/Replay/Privileges ไม่ใช่ Full Supabase Qualification)
- Dependency Audit: FAIL เดิม 16 รายการ (Critical 1 / High 4 / Moderate 11); ไม่มีการแก้ Package/Lockfile นอกขอบเขต Integration
- Actual Supabase/Portal/HTTPS Proxy, Approved Mapping/Actor, Hospital UAT และ Claude Independent Full Audit: NOT RUN

ยังห้ามเปิด Receiver: ต้องแก้/Review Security Advisories และทดสอบกับ Supabase Schema/Portal/TLS จริงก่อน การเขียน IQC ของ Human Workflow เดิมเป็นหลาย Request; แม้ RPC นี้ Atomic และตรวจ Snapshot ก่อน Commit ก็ยังไม่ถือว่าผ่าน Concurrent Human Recalculation Qualification โดยเฉพาะการลงผลย้อนหลัง ไม่ Rewrite Workflow เดิมใน PR นี้
