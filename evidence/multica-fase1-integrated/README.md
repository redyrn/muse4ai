# Bukti Integrasi Multica Fase 1 (clean-room)

Basis: branch `feat/multica-fase1-work-inbox-steer`, frontend `ec99fa0`,
evidence frontend `8bf26b0`. Integrasi Juno di atasnya: backend owner work item,
inbox keputusan persisten dedup, steer antre FIFO/tepat-sekali, migrasi v13,
IPC kanonis `group.setWorkItemOwner` / `group.resolveDecision` / `group.steerTask`.

Verifikasi Juno (VM, 2026-12-20):
- Evidence frontend `8bf26b0`: harness/log/screenshot ter-fetch dari remote;
  SHA-256 harness, log, dan ketiga PNG hasil decode `.png.b64` cocok persis
  dengan README evidence; log menunjukkan typecheck EXIT:0, test 33/33,
  build:renderer EXIT:0; dimensi PNG 1440x900, 1100x800, 760x900.
- `npm run typecheck` EXIT:0.
- `npx vitest run test/groups.test.ts test/group-decisions-steer.test.ts
  test/groups-ui.test.ts test/swarm.test.ts` — 44/44 lulus.
- `npx vitest run test/member-inbox.test.ts test/migration-v10.test.ts
  test/durability.test.ts test/employee-tasks.test.ts` — 69/69 lulus.
- `npm run build:main` dan `npm run build:renderer` EXIT:0.

Screenshot terintegrasi di folder ini adalah harness terseed dari renderer
terbangun hasil integrasi (mock `window.muse` bentuk kanonis backend), bukan
aplikasi live di PC Redy. PNG disimpan base64 karena jalur push connector
hanya menerima UTF-8; decode dengan `base64 -d <file>.png.b64 > <file>.png`,
lalu verifikasi SHA-256:
- integrated-1440x900-tab-pekerjaan.png:
  ca46eb9c3fb541ae2619beb8d230894e9ffe4c151c81c7f94b13c7bded85406e
- integrated-1100x800-drawer-tab-keputusan.png:
  1dcbdc1f2fd0cdc12c5acfb56ba47e55375bed79bd945505cf2ae5a9a1ccde55
- integrated-760x900-drawer-tugas-steer.png:
  685c8c897d3f689f07f872161bf731f2901f5da1fe9413d702058856f0d52a3e

Belum terbukti: vonis review Merlin, build/release/install di PC Redy, dan
field proof steer/keputusan dengan employee nyata. Status bukan DONE sampai
gerbang patch+test+review+field lengkap.
