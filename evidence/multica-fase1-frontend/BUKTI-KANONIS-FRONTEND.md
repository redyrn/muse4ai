# Bukti Frontend Kontrak Kanonis Multica Fase 1 — Baxter

- Basis: feat/grup-chat-ui-ux f262412 (beta.13); branch lokal: feat/multica-fase1-work-inbox-steer; belum di-push.
- File berubah (frontend saja): desktop/src/renderer/screens/Groups.tsx, desktop/test/groups-ui.test.ts (+851/-62).
- Patch: kanonis-frontend.patch (1049 baris, SHA-256 12b3448abb7d56fbaa53dc0e94e998839e239f907712d0f8541659e94cf9e088), git apply --check bersih di f262412.
- Kanonis: ownerEmployeeId/ownerName/openDecisionCount + detail terpilih + picker pemilik via group.setWorkItemOwner; tab Keputusan + badge open dari decisions[] (fallback turunan sebelum backend mendarat), resolusi hanya group.resolveDecision {decisionId, evidence}; steer hanya group.steerTask {groupTaskId, workItemId, text, clientRequestId stabil saat retry}, claim/working antre FIFO, blocked/review follow-up langsung, done/failed/cancelled/grup beku ditolak di UI, tanpa tugas duplikat; gate DONE keras patch+test+review+field + tanpa keputusan open.
- Tipe kanonis lokal-opsional di Groups.tsx sampai Pepper mendaratkan field di shared (backend/db.ts migrasi v13 milik Pepper, tidak disentuh Baxter).
- Verifikasi: npm run typecheck EXIT:0; npx vitest run test/groups-ui.test.ts test/groups.test.ts 33/33 lulus; npm run build:renderer EXIT:0.
- Screenshot tiga ukuran: BLOCKED di sesi ini — Chromium VM menolak start (Hatch WebGL domain policy is required for browser startup), harness seeded kanonis siap di workspace/multica-kanonis/harness. Screenshot fase sebelumnya tidak dipakai sebagai bukti kanonis.
- Status: MENUNGGU REVIEW Merlin + integrasi Juno/Pepper (payload IPC backend + screenshot), bukan DONE.
